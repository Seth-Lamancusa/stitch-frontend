import assert from 'node:assert/strict'
import test from 'node:test'
import { annotationContextFromScreen, annotationContextLine, annotationThreadIds, notificationLine } from './notificationContext.js'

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

test('an open annotation on the second part is the prior message, two part ids, then the annotation', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      part_ids: ['part-0', 'part-1', 'part-2'],
      annotations: [
        { id: 'early', part: 0 },
        { id: 'closed', part: 1 },
        { id: 'target', part: 1 },
      ],
    },
    { id: 'early', parent_id: null, timestamp: '2026-01-01T00:00:00Z' },
    { id: 'closed', parent_id: null, timestamp: '2026-01-02T00:00:00Z' },
    { id: 'target', parent_id: null, timestamp: '2026-01-03T00:00:00Z' },
  ], ['early'])

  assert.deepEqual(notificationLine('target', { ...deps, includeMessage: true }).map((entry) => entry.id), [
    'p',
    'part-0',
    'early',
    'part-1',
    'target',
  ])
})

test('a closed card stays out and a whole-message annotation leaves the host whole', () => {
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
  assert.deepEqual(notificationLine('whole', deps).map((entry) => entry.id), ['host'])
  assert.deepEqual(notificationLine('host', deps).map((entry) => entry.id), [])
})

test('a reply under an annotation follows the part ids and the annotation', () => {
  const deps = world([
    {
      id: 'host',
      part_ids: ['part-0', 'part-1'],
      annotations: [{ id: 'ann', part: 1 }],
    },
    { id: 'ann', parent_id: null },
    { id: 'reply', parent_id: 'ann' },
  ])
  assert.deepEqual(notificationLine('reply', { ...deps, includeMessage: true }).map((entry) => entry.id), [
    'part-0',
    'part-1',
    'ann',
    'reply',
  ])
})

test('a ping of the host stops at the open annotation and leaves later parts out', () => {
  const deps = world([
    {
      id: 'host',
      parent_id: null,
      parts: [{}, {}],
      part_ids: ['part-0', 'part-1'],
      annotations: [{ id: 'ann', part: 0 }],
    },
    { id: 'ann', parent_id: null },
  ], ['ann'])

  assert.deepEqual(notificationLine('host', deps).map((entry) => entry.id), [
    'part-0',
    'ann',
  ])
  assert.deepEqual(notificationLine('host', { ...deps, isOpen: () => false }), [])
})

test('until part ids exist, an open annotation still names the host', () => {
  const deps = world([
    {
      id: 'host',
      parent_id: null,
      annotations: [{ id: 'ann', part: 0 }],
    },
    { id: 'ann', parent_id: null, child_ids: ['kimi'] },
    { id: 'kimi', parent_id: 'ann' },
    { id: 'later', parent_id: 'host' },
  ], ['ann'])

  assert.deepEqual(notificationLine('later', deps).map((entry) => entry.id), [
    'host',
    'ann',
    'kimi',
  ])
})

test('opening an annotation is the part line plus the replies under it', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      part_ids: ['part-0', 'part-1'],
      annotations: [{ id: 'ann', part: 1 }],
    },
    { id: 'ann', parent_id: null, host_id: 'host', annotation_id: 'ann', child_ids: ['reply'] },
    { id: 'reply', parent_id: 'ann', host_id: 'host', annotation_id: 'ann' },
  ])
  assert.deepEqual(annotationThreadIds('ann', deps), ['p', 'part-0', 'part-1', 'ann', 'reply'])
  assert.deepEqual(annotationThreadIds('reply', deps), ['p', 'part-0', 'part-1', 'ann', 'reply'])
})

test('a new part annotation sends the branch through that part', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      part_ids: ['part-0', 'part-1', 'part-2'],
      annotations: [
        { id: 'early', part: 0 },
        { id: 'closed', part: 1 },
      ],
    },
    { id: 'early', parent_id: null, timestamp: '2026-01-01T00:00:00Z' },
    { id: 'closed', parent_id: null },
  ], ['early'])

  assert.deepEqual(annotationContextLine('host', 2, deps).map((entry) => entry.id), [
    'p',
    'part-0',
    'early',
    'part-1',
    'part-2',
  ])
})

test('a new annotation names the host until its parts exist', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    { id: 'host', parent_id: 'p', annotations: [{ id: 'closed', part: 0 }] },
    { id: 'closed', parent_id: null },
  ])
  assert.deepEqual(annotationContextLine('host', 2, deps).map((entry) => entry.id), ['p', 'host'])
  assert.deepEqual(annotationContextLine('host', null, deps).map((entry) => entry.id), ['p', 'host'])
})

test('screen rows before the host keep the part expansion', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    { id: 'extra', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      part_ids: ['part-0', 'part-1'],
      annotations: [],
    },
  ])
  assert.deepEqual(
    annotationContextFromScreen('host', 1, ['extra', 'p', 'host', 'later'], deps).map((entry) => entry.id),
    ['extra', 'p', 'part-0', 'part-1'],
  )
})

test('an annotation stores the rows on screen ahead of the host', () => {
  const deps = world([
    { id: 'a', parent_id: null },
    { id: 'b', parent_id: null },
    { id: 'ann', parent_id: null, annotation_id: 'ann' },
  ])
  assert.deepEqual(
    annotationContextFromScreen('ann', null, ['a', 'b', 'ann', 'later'], deps).map((entry) => entry.id),
    ['a', 'b', 'ann'],
  )
  assert.deepEqual(
    annotationContextFromScreen('ann', null, ['other'], deps).map((entry) => entry.id),
    ['ann'],
  )
})

test('nested annotations name the outer host until its parts are minted', () => {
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
  assert.deepEqual(notificationLine('inner', deps).map((entry) => entry.id), [
    'outer',
    'inner-host',
  ])
})
