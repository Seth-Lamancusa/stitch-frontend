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

function diagramWorld(openIds = []) {
  return world([
    { id: 'prev', parent_id: null },
    {
      id: 'H',
      parent_id: 'prev',
      parts: [{}, {}, {}],
      part_ids: ['P0', 'P1', 'P2'],
      annotations: [
        { id: 'A0', part: 0 },
        { id: 'A1', part: 1 },
        { id: 'A2', part: 2 },
        { id: 'Aw' },
      ],
    },
    {
      id: 'A0',
      parent_id: null,
      child_ids: ['A0_r1'],
      annotations: [{ id: 'N0' }],
      timestamp: '2026-01-01T00:00:00Z',
    },
    { id: 'A0_r1', parent_id: 'A0', timestamp: '2026-01-01T00:01:00Z' },
    { id: 'N0', parent_id: null, child_ids: ['N0_r1'], timestamp: '2026-01-01T00:00:30Z' },
    { id: 'N0_r1', parent_id: 'N0', timestamp: '2026-01-01T00:00:45Z' },
    { id: 'A1', parent_id: null, child_ids: ['A1_r1'], timestamp: '2026-01-02T00:00:00Z' },
    { id: 'A1_r1', parent_id: 'A1', timestamp: '2026-01-02T00:01:00Z' },
    { id: 'A2', parent_id: null, child_ids: ['A2_r1'], timestamp: '2026-01-03T00:00:00Z' },
    { id: 'A2_r1', parent_id: 'A2', timestamp: '2026-01-03T00:01:00Z' },
    { id: 'Aw', parent_id: null, child_ids: ['Aw_r1'], timestamp: '2026-01-04T00:00:00Z' },
    { id: 'Aw_r1', parent_id: 'Aw', timestamp: '2026-01-04T00:01:00Z' },
    { id: 'R', parent_id: 'H', timestamp: '2026-01-05T00:00:00Z' },
  ], openIds)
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

test('Case 1: reply to / ping A1 on P1 stops at P1 and includes closed A0 root only', () => {
  const deps = diagramWorld([])
  assert.deepEqual(
    notificationLine('A1', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'P1', 'A1'],
  )
  assert.deepEqual(
    notificationLine('A1_r1', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'P1', 'A1', 'A1_r1'],
  )
})

test('Case 1b: reply to A1 with A0 open expands A0 reply chain and closed nested N0 root', () => {
  const deps = diagramWorld(['A0'])
  assert.deepEqual(
    notificationLine('A1', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'N0', 'A0_r1', 'P1', 'A1'],
  )
})

test('Case 1c: recursively open nested annotation N0 includes its replies too', () => {
  const deps = diagramWorld(['A0', 'N0'])
  assert.deepEqual(
    notificationLine('A1', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'N0', 'N0_r1', 'A0_r1', 'P1', 'A1'],
  )
})

test('Case 2: reply to H / ping R includes all parts through last part and all annotations', () => {
  // All closed: root of each annotation, no replies, all parts P0..P2 included
  assert.deepEqual(
    notificationLine('R', { ...diagramWorld([]), includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'P1', 'A1', 'P2', 'A2', 'Aw', 'R'],
  )
  // A0 open, others closed: A0 expands (with closed N0 + A0_r1), others root-only
  assert.deepEqual(
    notificationLine('R', { ...diagramWorld(['A0']), includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'N0', 'A0_r1', 'P1', 'A1', 'P2', 'A2', 'Aw', 'R'],
  )
})

test('Case 2 (24f8f5cb regression): reply to 2-part host with annotation on part 0 keeps part 1', () => {
  const deps = world([
    {
      id: '24f8f5cb',
      parent_id: null,
      parts: [{}, {}],
      part_ids: ['part-0', 'part-1'],
      annotations: [{ id: 'd5d040ed', part: 0 }],
    },
    { id: 'd5d040ed', parent_id: null, child_ids: ['ann-reply'] },
    { id: 'ann-reply', parent_id: 'd5d040ed' },
    { id: '4f9b355c', parent_id: '24f8f5cb' },
  ], [])
  // Closed annotation: [part-0, d5d040ed, part-1] before 4f9b355c
  assert.deepEqual(notificationLine('4f9b355c', deps).map((entry) => entry.id), [
    'part-0',
    'd5d040ed',
    'part-1',
  ])
  // Open annotation: [part-0, d5d040ed, ann-reply, part-1] before 4f9b355c
  assert.deepEqual(
    notificationLine('4f9b355c', { ...deps, isOpen: (id) => id === 'd5d040ed' }).map((entry) => entry.id),
    ['part-0', 'd5d040ed', 'ann-reply', 'part-1'],
  )
})

test('unminted trailing parts fall back to host id so later paragraphs are never dropped', () => {
  const deps = world([
    {
      id: '24f8f5cb',
      parent_id: null,
      parts: [{}, {}],
      part_ids: ['196b3e67'], // only part 0 minted, part 1 missing
      annotations: [{ id: 'd5d040ed', part: 0 }],
    },
    { id: 'd5d040ed', parent_id: null },
    { id: '4f9b355c', parent_id: '24f8f5cb' },
  ], ['d5d040ed'])
  assert.deepEqual(notificationLine('4f9b355c', deps).map((entry) => entry.id), [
    '24f8f5cb',
    'd5d040ed',
  ])
})

test('Case 3: reply to / ping whole-message annotation Aw includes all parts and their annotations', () => {
  const deps = diagramWorld([])
  assert.deepEqual(
    notificationLine('Aw', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'P1', 'A1', 'P2', 'A2', 'Aw'],
  )
})

test('whole-message annotation on a host with no part annotations keeps host as one id', () => {
  const deps = world([
    {
      id: 'host',
      annotations: [{ id: 'whole' }],
    },
    { id: 'whole', parent_id: null },
  ])
  assert.deepEqual(notificationLine('whole', deps).map((entry) => entry.id), ['host'])
  assert.deepEqual(notificationLine('host', deps).map((entry) => entry.id), ['host', 'whole'])
})

test('Case 4: reply to / ping nested annotation N0 on A0 stops at A0 under P0', () => {
  const deps = diagramWorld([])
  assert.deepEqual(
    notificationLine('N0', { ...deps, includeMessage: true }).map((entry) => entry.id),
    ['prev', 'P0', 'A0', 'N0'],
  )
})

test('pinging host H itself includes all parts through the last part', () => {
  const deps = world([
    {
      id: 'host',
      parent_id: null,
      parts: [{}, {}],
      part_ids: ['part-0', 'part-1'],
      annotations: [{ id: 'ann', part: 0 }],
    },
    { id: 'ann', parent_id: null, child_ids: ['ann-reply'] },
    { id: 'ann-reply', parent_id: 'ann' },
  ], ['ann'])

  assert.deepEqual(notificationLine('host', deps).map((entry) => entry.id), [
    'part-0',
    'ann',
    'ann-reply',
    'part-1',
  ])
  assert.deepEqual(notificationLine('host', { ...deps, isOpen: () => false }).map((entry) => entry.id), [
    'part-0',
    'ann',
    'part-1',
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

test('a new part annotation sends the branch through that part including closed earlier annotations', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    {
      id: 'host',
      parent_id: 'p',
      parts: [{}, {}, {}],
      part_ids: ['part-0', 'part-1', 'part-2'],
      annotations: [
        { id: 'early', part: 0 },
        { id: 'closed', part: 1 },
      ],
    },
    { id: 'early', parent_id: null, child_ids: ['early-r1'], timestamp: '2026-01-01T00:00:00Z' },
    { id: 'early-r1', parent_id: 'early', timestamp: '2026-01-01T00:01:00Z' },
    { id: 'closed', parent_id: null, child_ids: ['closed-r1'], timestamp: '2026-01-02T00:00:00Z' },
    { id: 'closed-r1', parent_id: 'closed', timestamp: '2026-01-02T00:01:00Z' },
  ], ['early'])

  assert.deepEqual(annotationContextLine('host', 2, deps).map((entry) => entry.id), [
    'p',
    'part-0',
    'early',
    'early-r1',
    'part-1',
    'closed',
    'part-2',
  ])
})

test('a new annotation names the host until its parts exist', () => {
  const deps = world([
    { id: 'p', parent_id: null },
    { id: 'host', parent_id: 'p', annotations: [{ id: 'closed', part: 0 }] },
    { id: 'closed', parent_id: null },
  ])
  assert.deepEqual(annotationContextLine('host', 2, deps).map((entry) => entry.id), ['p', 'host', 'closed'])
  assert.deepEqual(annotationContextLine('host', null, deps).map((entry) => entry.id), ['p', 'host', 'closed'])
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
