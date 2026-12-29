import { createServer } from 'node:http';
import { createReviewsHandler } from './handler.mjs';

const origins = (process.env.REVIEWS_ALLOWED_ORIGINS || 'http://127.0.0.1:3000,http://localhost:3000')
  .split(',').map(origin => origin.trim()).filter(Boolean);
const host = process.env.REVIEWS_HOST || '127.0.0.1';
const port = Number(process.env.REVIEWS_PORT || 3002);
const handleReviews = createReviewsHandler(origins, process.env.NODE_ENV);

createServer((req, res) => handleReviews(req, res, () => res.writeHead(404).end()))
  .listen(port, host, () => {
    console.log(`Reviews service listening on http://${host}:${port}`);
  });
