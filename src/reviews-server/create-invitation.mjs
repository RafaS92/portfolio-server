import { randomBytes } from 'node:crypto';
import { saveInvitation } from './database.mjs';

try {
  const token = randomBytes(32).toString('base64url');
  const link = new URL('/reviews/invite/' + token, process.env.INVITE_BASE_URL || 'http://127.0.0.1:3000');
  if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) {
    throw new Error('INVITE_BASE_URL must be an HTTP or HTTPS origin without credentials.');
  }
  await saveInvitation(token);
  console.log(link.href);
} catch (error) {
  console.error('Could not create invitation:', error.message);
  process.exitCode = 1;
}
