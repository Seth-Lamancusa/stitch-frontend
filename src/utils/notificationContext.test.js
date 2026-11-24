import assert from 'node:assert/strict'
import test from 'node:test'
import { notificationLine, replyOnAnnotation } from './notificationContext.js'

function world(records, openIds = []) {
  const messages = Object.fromEntries(records.map((message) => [message.id, message]))
  const open = new Set(openIds)
  return {
    getMessage: (id) => messages[id] || null,
    listMessages: () => Object.values(messages),
    isOpen: (id) => open.has(id),
  }
}

test('a reply context is the loaded branch through the parent', () => {
  const deps = world([
    { id: 'a', parent_id: null },
    { id: 'b', parent_id: 'a' },
    { id: 'c', parent_id: 'b' },
  ])
  assert.deepEqual(notificationLine('c', deps).map((entry) => entry.id), ['a', 'b'])
  assert.deepEqual(
    notificationLine('c', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['a', 'b', 'c'],
  )
})

test('an annotation context slices the host and interleaves open cards', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      annotations: [
        { id: 'early', part: 0 },
        { id: 'closed', part: 1 },
        { id: 'target', part: 2 },
      ],
    },
    { id: 'early', parent_id: null, timestamp: '2026-01-01T00:00:00Z' },
    { id: 'closed', parent_id: null, timestamp: '2026-01-02T00:00:00Z' },
    { id: 'target', parent_id: null, timestamp: '2026-01-03T00:00:00Z' },
  ], ['early'])

  assert.deepEqual(notificationLine('target', deps), [
    { id: 'p' },
    { id: 'host', part_end: 0, meta: { role: 'host', part: 0 } },
    { id: 'early', meta: { role: 'annotation', host_id: 'host', part: 0 } },
    { id: 'host', part_end: 2, meta: { role: 'host', part: 2 } },
  ])
})

test('a closed card stays inside the slice and a whole-message annotation is unsliced', () => {
  const deps = world([
    {
      id: 'host',
      annotations: [
        { id: 'closed', part: 0 },
        { id: 'whole' },
      ],
    },
    { id: 'closed', parent_id: null },
    { id: 'whole', parent_id: null },
  ])
  assert.deepEqual(notificationLine('whole', deps), [
    { id: 'host', meta: { role: 'host' } },
  ])
})

test('a reply under an annotation includes the annotation after the sliced host', () => {
  const deps = world([
    {
      id: 'host',
      annotations: [{ id: 'ann', part: 1 }],
    },
    { id: 'ann', parent_id: null },
    { id: 'reply', parent_id: 'ann' },
  ])
  assert.deepEqual(notificationLine('reply', { ...deps, includeMessage: true }), [
    { id: 'host', part_end: 1, meta: { role: 'host', part: 1 } },
    { id: 'ann' },
    { id: 'reply' },
  ])
})

test('a ping of the host splits it around an open annotation', () => {
  const deps = world([
    {
      id: 'host',
      parent_id: null,
      parts: [{}, {}],
      annotations: [{ id: 'ann', part: 0 }],
    },
    { id: 'ann', parent_id: null },
  ], ['ann'])

  assert.deepEqual(notificationLine('host', deps), [
    { id: 'host', part_end: 0, meta: { role: 'host', part: 0 } },
    { id: 'ann', meta: { role: 'annotation', host_id: 'host', part: 0 } },
    { id: 'host', part_start: 1, meta: { role: 'host', part: 1 } },
  ])
  assert.deepEqual(notificationLine('host', { ...deps, isOpen: () => false }), [])
})

test('a later message puts an open annotation thread between the host parts', () => {
  const deps = world([
    {
      id: 'host',
      parent_id: null,
      parts: [{}, {}],
      annotations: [
        { id: 'ann', part: 0 },
        { id: 'closed', part: 0 },
      ],
    },
    { id: 'ann', parent_id: null, child_ids: ['kimi'] },
    { id: 'kimi', parent_id: 'ann' },
    { id: 'closed', parent_id: null },
    { id: 'later', parent_id: 'host' },
  ], ['ann'])

  assert.deepEqual(notificationLine('later', deps), [
    { id: 'host', part_end: 0, meta: { role: 'host', part: 0 } },
    { id: 'ann', meta: { role: 'annotation', host_id: 'host', part: 0 } },
    { id: 'kimi', meta: { role: 'annotation_reply', host_id: 'host', part: 0 } },
    { id: 'host', part_start: 1, meta: { role: 'host', part: 1 } },
  ])
  assert.deepEqual(notificationLine('later', { ...deps, isOpen: () => false }), [
    { id: 'host' },
  ])
})

test('nested annotations cut the outer host first', () => {
  const deps = world([
    {
      id: 'outer',
      annotations: [{ id: 'inner-host', part: 2 }],
    },
    {
      id: 'inner-host',
      parent_id: null,
      annotations: [{ id: 'inner', part: 0 }],
    },
    { id: 'inner', parent_id: null },
  ], ['inner'])
  assert.deepEqual(notificationLine('inner', deps), [
    { id: 'outer', part_end: 2, meta: { role: 'host', part: 2 } },
    { id: 'inner-host', part_end: 0, meta: { role: 'host', part: 0 } },
  ])
})

test('reply_on_annotation covers the annotation and replies under it', () => {
  const deps = world([
    { id: 'host', annotations: [{ id: 'ann', part: 0 }] },
    { id: 'ann', parent_id: null },
    { id: 'reply', parent_id: 'ann' },
    { id: 'main', parent_id: 'host' },
  ])
  assert.equal(replyOnAnnotation('ann', deps), true)
  assert.equal(replyOnAnnotation('reply', deps), true)
  assert.equal(replyOnAnnotation('main', deps), false)
  assert.equal(replyOnAnnotation('host', deps), false)
})
