import assert from 'node:assert/strict';
import { summarizeBatchPublicityResult } from './batchPublicity.js';

// Full success
{
  const res = summarizeBatchPublicityResult(
    { success: true, updated_count: 4, failed_count: 0, errors: [] },
    false,
    4
  );
  assert.equal(res.status, 'ok');
  assert.equal(res.updated, 4);
  assert.equal(res.failed, 0);
  assert.equal(res.message, 'Updated 4 messages to private.');
  assert.equal(res.detail, '');
}

// Partial success making private with permission denials (the exact leak scenario)
{
  const res = summarizeBatchPublicityResult(
    {
      success: true,
      updated_count: 1,
      failed_count: 9,
      errors: Array.from({ length: 9 }, (_, i) => ({
        message_id: `m${i}`,
        error: 'Permission denied',
      })),
    },
    false,
    10
  );
  assert.equal(res.status, 'partial');
  assert.equal(res.title, 'Visibility Partially Updated');
  assert.equal(res.updated, 1);
  assert.equal(res.failed, 9);
  assert.equal(res.permissionDenied, 9);
  assert.match(res.message, /Updated 1 of 10 messages to private/);
  assert.match(res.message, /9 messages could not be changed/);
  assert.match(res.detail, /may still be public/);
}

// Partial success making public does not say "may still be public"
{
  const res = summarizeBatchPublicityResult(
    {
      success: true,
      updated_count: 2,
      failed_count: 1,
      errors: [{ message_id: 'm1', error: 'Permission denied' }],
    },
    true,
    3
  );
  assert.equal(res.status, 'partial');
  assert.match(res.message, /Updated 2 of 3 messages to public/);
  assert.match(res.message, /1 message could not be changed/);
  assert.doesNotMatch(res.detail, /may still be public/);
}

// Zero updated with permission denials
{
  const res = summarizeBatchPublicityResult(
    {
      success: true,
      updated_count: 0,
      failed_count: 3,
      errors: [
        { message_id: 'm1', error: 'Permission denied' },
        { message_id: 'm2', error: 'Permission denied' },
        { message_id: 'm3', error: 'Permission denied' },
      ],
    },
    false,
    3
  );
  assert.equal(res.status, 'none');
  assert.equal(res.title, 'No Messages Updated');
  assert.match(res.message, /any of the 3 messages/);
  assert.match(res.detail, /may still be public/);
}
