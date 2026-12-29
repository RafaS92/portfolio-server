import { randomUUID } from 'node:crypto';
import { claimTranslation, finishTranslation, getReview } from './database.mjs';
import { translateReview } from './translate-review.mjs';

export async function ensureTranslation(item, translate = translateReview) {
  if (item.translation.status === 'ready') return 'ready';
  const attempt = randomUUID();
  if (!await claimTranslation(item.reviewId, attempt)) {
    return (await getReview(item.reviewId)).translation.status;
  }
  let result;
  try {
    result = await translate(item);
  } catch (error) {
    console.error('Review translation failed:', item.reviewId, error.name, error.status ?? '');
  }
  await finishTranslation(item.reviewId, attempt, result);
  return result ? 'ready' : 'failed';
}
