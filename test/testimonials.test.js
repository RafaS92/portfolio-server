import assert from 'node:assert/strict';
import test from 'node:test';
import { listTestimonials } from '../src/reviews-server/database.mjs';

test('selects ten across pages and priority groups, localizes copy, and exposes only display fields', async () => {
  const original = { title: '', relationship: 'Colleague', oneWord: 'Patient', recommendation: 'Original' };
  const record = (id, order) => ({
    reviewId: id, order, displayName: 'A colleague', original, invitationId: 'private',
    createdAt: '2026-01-01', translation: { status: 'ready' },
  });
  const continuation = { reviewId: 'next' };
  const pages = [
    { Items: [], LastEvaluatedKey: continuation },
    { Items: Array.from({ length: 12 }, (_, n) => record('last-' + n, 3)), LastEvaluatedKey: { reviewId: 'final' } },
    { Items: [
      record('middle', undefined),
      { ...record('first', 1), content: { es: { ...original, recommendation: 'En español' } } },
      { ...record('earlier', 1), createdAt: '2025-12-31' },
    ] },
  ];
  let cursor;
  const client = { async send({ input }) {
    assert.deepEqual(input.ExclusiveStartKey, cursor);
    assert.equal(input.ExpressionAttributeValues[':approved'], 'approved');
    assert.match(input.FilterExpression, /#status = :approved/);
    assert.match(input.FilterExpression, /#type <> :invite/);
    const page = pages.shift();
    cursor = page.LastEvaluatedKey;
    return page;
  } };
  const result = await listTestimonials('es', client);
  assert.equal(result.length, 10);
  assert.deepEqual(result.slice(0, 3).map(item => item.id), ['earlier', 'first', 'middle']);
  assert.deepEqual(result[1], {
    id: 'first', name: 'A colleague', title: 'Colleague', organization: '',
    oneWord: 'Patient', quote: 'En español', avatar: null,
  });
  assert.equal(result[0].quote, 'Original');
});

test('returns an empty array for an empty approved feed', async () => {
  assert.deepEqual(await listTestimonials('en', { send: async () => ({ Items: [] }) }), []);
});
