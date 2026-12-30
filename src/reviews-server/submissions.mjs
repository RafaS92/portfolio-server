import { randomUUID } from 'node:crypto';
import { saveOriginal } from './database.mjs';
import { ensureTranslation } from './translation-job.mjs';
import rules from './recommendationRules.json' with { type: 'json' };

const oneWord = new RegExp('^(?:' + rules.oneWordPattern + ')$', 'u');

export async function receiveSubmission(req, res, invitationId) {
  if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return res.writeHead(415).end();
  }

  const reviewId = req.headers['idempotency-key'] ?? randomUUID();
  if (!/^[a-zA-Z0-9-]{16,64}$/.test(reviewId)) return res.writeHead(400).end();
  let review;
  const chunks = [];
  let bytes = 0;
  try {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 512 * 1024) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    review = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!['en', 'es'].includes(review?.formLanguage)) return res.writeHead(422).end();

    for (const [field, rule] of Object.entries(rules.fields)) {
      const text = review[field];
      if (typeof text !== 'string' || (rule.required && !text.trim()) || [...text].length > rule.limit) {
        return res.writeHead(422).end();
      }
    }
    if (!oneWord.test(review.oneWord)) return res.writeHead(422).end();

    const avatar = review.avatar;
    if (!avatar) return res.writeHead(422).end();
    const gallery = avatar.kind === 'gallery' && /^(women|men)-(0[1-9]|10)$/.test(avatar.id);
    const photo = avatar.kind === 'photo' && typeof avatar.thumbnail === 'string'
      && avatar.thumbnail.length <= 256 * 1024 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(avatar.thumbnail);
    if (!gallery && !photo) return res.writeHead(422).end();
    review.avatar = gallery ? { kind: 'gallery', id: avatar.id } : { kind: 'photo', thumbnail: avatar.thumbnail };
  } catch {
    return res.writeHead(400).end();
  }

  try {
    const { status, item } = await saveOriginal(reviewId, review, invitationId);
    if (!item) return res.writeHead(status).end();
    const translationStatus = await ensureTranslation(item);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ received: true, reviewId, translationStatus, formLanguage: item.formLanguage, createdAt: item.createdAt }));
  } catch (error) {
    console.error('Review storage failed:', error.name);
    res.writeHead(503).end();
  }
}
