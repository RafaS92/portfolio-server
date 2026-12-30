import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const tableName = 'Reviews';
const defaultOrder = 2;
const validOrders = new Set([1, 2, 3]);
const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }));

export function invitationKey(token) {
  return 'INVITE#' + createHash('sha256').update(token).digest('hex');
}

export async function saveInvitation(token) {
  await db.send(new PutCommand({
    TableName: tableName,
    Item: {
      reviewId: invitationKey(token),
      type: 'invitation',
      status: 'unused',
      createdAt: new Date().toISOString(),
    },
    ConditionExpression: 'attribute_not_exists(reviewId)',
  }));
}

export async function saveOriginal(reviewId, input, invitationId) {
  const { displayName, organization, formLanguage, avatar, relationship, title, oneWord, recommendation } = input;
  const original = { relationship, title, oneWord, recommendation };
  const fields = { displayName, organization, formLanguage, avatar: avatar ?? null, original };
  if (invitationId) fields.invitationId = invitationId;
  const item = {
    reviewId, ...fields, createdAt: new Date().toISOString(),
    status: 'pending', order: defaultOrder, translation: { status: 'queued' },
  };
  const put = { TableName: tableName, Item: item, ConditionExpression: 'attribute_not_exists(reviewId)' };
  try {
    if (invitationId) {
      await db.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: tableName, Key: { reviewId: invitationId },
          ConditionExpression: '#type = :invite AND #status = :unused',
          UpdateExpression: 'SET #status = :used, consumedAt = :now, submittedReviewId = :review',
          ExpressionAttributeNames: { '#type': 'type', '#status': 'status' },
          ExpressionAttributeValues: {
            ':invite': 'invitation', ':unused': 'unused', ':used': 'used',
            ':now': item.createdAt, ':review': reviewId,
          },
        } },
        { Put: put },
      ] }));
    } else {
      await db.send(new PutCommand(put));
    }
    return { status: 201, item };
  } catch (error) {
    if (invitationId) {
      if (error.name !== 'TransactionCanceledException') throw error;
      const invitation = await getReview(invitationId);
      if (invitation?.type !== 'invitation') return { status: 404 };
      if (invitation.status !== 'unused' && invitation.submittedReviewId !== reviewId) return { status: 410 };
      if (invitation.status === 'unused' && !error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) throw error;
    } else if (error.name !== 'ConditionalCheckFailedException') throw error;
    const previous = await getReview(reviewId);
    if (!previous || previous.invitationId !== invitationId || !Object.entries(fields).every(([key, value]) => isDeepStrictEqual(previous[key], value))) {
      return { status: 409 };
    }
    return { status: 200, item: previous };
  }
}

export async function getReview(reviewId) {
  const { Item } = await db.send(new GetCommand({
    TableName: tableName, Key: { reviewId }, ConsistentRead: true,
  }));
  if (Item && Item.type !== 'invitation' && !validOrders.has(Item.order)) {
    return { ...Item, order: defaultOrder };
  }
  return Item;
}

// Reviews has a reviewId partition key and no priority index. A scan page
// can contain zero matches even when later pages contain approved reviews.
export async function listTestimonials(language, client = db) {
  let cursor;
  let selected = [];
  do {
    const page = await client.send(new ScanCommand({
      TableName: tableName,
      FilterExpression: '#status = :approved AND (attribute_not_exists(#type) OR #type <> :invite)',
      ProjectionExpression: 'reviewId, createdAt, #order, displayName, organization, avatar, #original, #content',
      ExpressionAttributeNames: {
        '#status': 'status', '#type': 'type', '#order': 'order', '#original': 'original', '#content': 'content',
      },
      ExpressionAttributeValues: { ':approved': 'approved', ':invite': 'invitation' },
      ExclusiveStartKey: cursor,
    }));
    for (const item of page.Items || []) {
      const copy = item.content?.[language] || item.original;
      if (!copy?.recommendation || !item.displayName) continue;
      selected.push({
        priority: validOrders.has(item.order) ? item.order : defaultOrder,
        createdAt: item.createdAt || '',
        testimonial: {
          id: item.reviewId, name: item.displayName, title: copy.title || copy.relationship || '',
          organization: item.organization || '', oneWord: copy.oneWord || '', quote: copy.recommendation,
          avatar: item.avatar?.kind === 'gallery' ? { kind: 'gallery', id: item.avatar.id }
            : item.avatar?.kind === 'photo' ? { kind: 'photo', thumbnail: item.avatar.thumbnail } : null,
        },
      });
    }
    selected.sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt)
      || a.testimonial.id.localeCompare(b.testimonial.id));
    selected = selected.slice(0, 10);
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return selected.map(entry => entry.testimonial);
}

export async function claimTranslation(reviewId, attempt) {
  const now = Date.now();
  try {
    await db.send(new UpdateCommand({
      TableName: tableName, Key: { reviewId },
      ConditionExpression: '#tr.#s IN (:queued, :failed) OR (#tr.#s = :processing AND #tr.expiresAt < :now)',
      UpdateExpression: 'SET #tr = :job',
      ExpressionAttributeNames: { '#tr': 'translation', '#s': 'status' },
      ExpressionAttributeValues: {
        ':queued': 'queued', ':failed': 'failed', ':processing': 'processing', ':now': now,
        ':job': { status: 'processing', attempt, expiresAt: now + 60_000 },
      },
    }));
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

export async function finishTranslation(reviewId, attempt, result) {
  const update = {
    TableName: tableName, Key: { reviewId },
    ConditionExpression: '#tr.#attempt = :attempt',
    ExpressionAttributeNames: { '#tr': 'translation', '#attempt': 'attempt' },
    UpdateExpression: 'SET #tr = :job',
    ExpressionAttributeValues: { ':attempt': attempt, ':job': { status: result ? 'ready' : 'failed' } },
  };
  if (result) {
    update.UpdateExpression += ', #content = :content, sourceLanguage = :source';
    update.ExpressionAttributeNames['#content'] = 'content';
    update.ExpressionAttributeValues[':content'] = result.content;
    update.ExpressionAttributeValues[':source'] = result.sourceLanguage;
  }
  await db.send(new UpdateCommand(update));
}
