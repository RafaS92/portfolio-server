import { avatarEndpoint } from './avatar.mjs';

import { getReview, invitationKey } from './database.mjs';
import { receiveSubmission } from './submissions.mjs';

export function createReviewsHandler(allowedOrigins, environment) {
  const origins = new Set(allowedOrigins);
  const generateAvatar = avatarEndpoint(process.env);

  return async (req, res, next) => {
    const invite = /^\/api\/invitations\/([A-Za-z0-9_-]{43})$/.exec(req.url);
    if (req.url !== '/api/avatar' && !(req.url === '/api/submissions' && environment !== 'production') && !invite) {
      return next();
    }
    if (!origins.has(req.headers.origin)) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key',
      }).end();
      return;
    }
    if (invite) {
      res.setHeader('Cache-Control', 'no-store');
      const key = invitationKey(invite[1]);
      if (req.method === 'POST') return receiveSubmission(req, res, key);
      if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET, POST' }).end();
      try {
        const invitation = await getReview(key);
        if (invitation?.type !== 'invitation') return res.writeHead(404).end();
        return res.writeHead(invitation.status === 'unused' ? 204 : 410).end();
      } catch (error) {
        console.error('Invitation lookup failed:', error.name);
        return res.writeHead(503).end();
      }
    }
    if (req.url === '/api/submissions') return receiveSubmission(req, res);
    return generateAvatar(req, res);
  };
}
