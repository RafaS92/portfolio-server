import { getReview } from './database.mjs';
import { ensureTranslation } from './translation-job.mjs';

const reviewId = process.argv[2];
if (!reviewId) throw new Error('Pass the reviewId from the submission receipt.');
const item = await getReview(reviewId);
if (!item) throw new Error('Review not found.');
const status = await ensureTranslation(item);
console.log('Translation status:', status);
if (status === 'failed') process.exitCode = 1;
