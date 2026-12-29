import assert from 'node:assert/strict'
import test from 'node:test'
import {
  annotationRefs,
  continuationChain,
  continuationId,
  displayParts,
  functionPartMessage,
  hostAnnotationContinuation,
  partText,
  previewLine,
  orderAnnotationRefs,
  refsForPart,
  splitParagraphs,
  visibleOnScreenMessages,
  wholeMessageRefs,
  withoutAnnotation
} from './annotations.js'

test('fenced code and display math keep internal blank lines', () => {
  const fenced = splitParagraphs('Intro\n\n```python\ndef f():\n\n    return 1\n```\n\nAfter')
  assert.deepEqual(fenced.map((part) => part.representations[0].content), [
    'Intro',
    '```python\ndef f():\n\n    return 1\n```',
    'After'
  ])

  const math = splitParagraphs('Before\n\n$$\na\n\nb\n$$\n\nAfter')
  assert.deepEqual(math.map((part) => part.representations[0].content), [
    'Before',
    '$$\na\n\nb\n$$',
    'After'
  ])

  const brackets = splitParagraphs('Before\n\n\\[\na\n\nb\n\\]\n\nAfter')
  assert.deepEqual(brackets.map((part) => part.representations[0].content), [
    'Before',
    '\\[\na\n\nb\n\\]',
    'After'
  ])
})

test('blank lines split paragraphs and a single break stays inside', () => {
  const parts = splitParagraphs('One paragraph.\nstill one\n\nTwo.')
  assert.equal(parts.length, 2)
  assert.equal(parts[0].representations[0].content, 'One paragraph.\nstill one')
  assert.equal(parts[1].representations[0].content, 'Two.')
})

test('empty paragraphs are not parts', () => {
  assert.deepEqual(splitParagraphs('  \n\n  '), [])
  assert.equal(splitParagraphs('Only').length, 1)
})

test('stored parts are shown and a missing array stays one block', () => {
  const stored = [{ representations: [{ type: 'text', content: 'kept' }] }]
  assert.equal(displayParts({ type: 'message', content: 'a\n\nb', parts: stored }), stored)
  assert.equal(displayParts({ type: 'message', content: 'a\n\nb' }), null)
  assert.equal(displayParts({ type: 'file', content: 'a\n\nb', parts: stored }), null)
  assert.equal(displayParts({ type: 'message', content: 'hello', parts: [] }), null)
})

test('annotation refs keep a part index and drop a missing one', () => {
  const refs = annotationRefs({
    annotations: [
      { id: 'a', part: 1 },
      { id: 'b' },
      { id: '', part: 0 },
      { id: 'c', part: true }
    ]
  })
  assert.deepEqual(refs, [{ id: 'a', part: 1 }, { id: 'b' }, { id: 'c' }])
  assert.deepEqual(refsForPart(refs, 1), [{ id: 'a', part: 1 }])
  assert.deepEqual(wholeMessageRefs(refs).map((ref) => ref.id), ['b', 'c'])
})

test('annotations on one parent or part are earliest first', () => {
  const refs = [
    { id: 'later', part: 0 },
    { id: 'earlier', part: 0 },
    { id: 'whole-later' },
    { id: 'whole-earlier' }
  ]
  const created = {
    later: '2026-02-02T00:00:00Z',
    earlier: '2026-01-01T00:00:00Z',
    'whole-later': '2026-03-02T00:00:00Z',
    'whole-earlier': '2026-03-01T00:00:00Z'
  }
  const ordered = orderAnnotationRefs(refs, (ref) => created[ref.id])
  assert.deepEqual(refsForPart(ordered, 0).map((ref) => ref.id), ['earlier', 'later'])
  assert.deepEqual(wholeMessageRefs(ordered).map((ref) => ref.id), ['whole-earlier', 'whole-later'])
  assert.deepEqual(
    orderAnnotationRefs(refs, () => null).map((ref) => ref.id),
    refs.map((ref) => ref.id)
  )
})

test('part text prefers text representations', () => {
  assert.equal(partText({
    representations: [
      { type: 'text', content: 'See the file.' },
      { type: 'file', content: { filename: 'notes.txt' } }
    ]
  }), 'See the file.')
  assert.equal(partText({
    representations: [{ type: 'file', content: { filename: 'notes.txt' } }]
  }), 'notes.txt')
})

test('a function part stays a function, and text on that part stays text', () => {
  assert.deepEqual(functionPartMessage({
    representations: [{ type: 'function_invocation', content: { name: 'lookup', parameters: [] } }]
  }), { type: 'function_invocation', content: { name: 'lookup', parameters: [] } })
  assert.equal(functionPartMessage({
    representations: [
      { type: 'text', content: 'See the call.' },
      { type: 'function_invocation', content: { name: 'lookup', parameters: [] } }
    ]
  }), null)
  assert.equal(functionPartMessage({
    representations: [{ type: 'file', content: { filename: 'notes.txt' } }]
  }), null)
})

test('preview collapses whitespace', () => {
  assert.equal(previewLine('wording\n\nis ambiguous', 80), 'wording is ambiguous')
})

test('withoutAnnotation drops one ref and leaves the rest', () => {
  const annotations = [{ id: 'a', part: 0 }, { id: 'b' }]
  assert.deepEqual(withoutAnnotation(annotations, 'a'), [{ id: 'b' }])
  assert.equal(withoutAnnotation(null, 'a'), null)
})

test('continuation prefers default_outgoing over a later reply, including a stitch', () => {
  assert.equal(continuationId({
    default_outgoing: 'stitch-1',
    child_ids: ['reply-old', 'reply-new'],
    stitch_child_ids: ['stitch-1']
  }), 'stitch-1')
  assert.equal(continuationId({
    default_outgoing: 'missing',
    child_ids: ['reply-old', 'reply-new']
  }), 'reply-new')
})

test('continuation falls back to the last ordered reply, then the latest reply, and ignores non-default stitches', () => {
  assert.equal(continuationId({
    child_ids: ['older', 'newer'],
    reply_order: ['older']
  }), 'older')
  assert.equal(continuationId({
    child_ids: ['older', 'newer']
  }), 'newer')
  assert.equal(continuationId({
    stitch_child_ids: ['s1', 's2'],
    reply_order: ['s1']
  }), null)
  assert.equal(continuationId({ stitch_child_ids: ['s1', 's2'] }), null)
  assert.equal(continuationId({ child_ids: [] }), null)
})

test('continuation chain walks reply to reply and stops on a cycle or a gap', () => {
  const messages = {
    a: { id: 'a', default_outgoing: 'b', child_ids: ['b', 'other'] },
    b: { id: 'b', child_ids: ['c'] },
    c: { id: 'c', default_outgoing: 'a', child_ids: ['a'] }
  }
  const chain = continuationChain(messages.a, (id) => messages[id]).map((message) => message.id)
  assert.deepEqual(chain, ['b', 'c'])
  assert.deepEqual(continuationChain(messages.a, () => null), [])
})

test('visibleOnScreenMessages includes open annotations, their continuation chains, and nested open annotations', () => {
  const messages = {
    host1: {
      id: 'host1',
      annotations: [{ id: 'ann-open', part: 0 }, { id: 'ann-closed', part: 1 }]
    },
    host2: { id: 'host2' },
    'ann-open': {
      id: 'ann-open',
      default_outgoing: 'r1',
      child_ids: ['r1', 'r-off-path']
    },
    r1: {
      id: 'r1',
      child_ids: ['r2'],
      annotations: [{ id: 'ann-nested' }]
    },
    r2: { id: 'r2' },
    'r-off-path': { id: 'r-off-path' },
    'ann-nested': { id: 'ann-nested', child_ids: ['nr1'] },
    nr1: { id: 'nr1' },
    'ann-closed': { id: 'ann-closed', child_ids: ['cr1'] },
    cr1: { id: 'cr1' }
  }
  const open = new Set(['ann-open', 'ann-nested'])
  const ids = visibleOnScreenMessages([messages.host1, messages.host2], {
    getMessage: (id) => messages[id] || null,
    isOpen: (id) => open.has(id)
  }).map((m) => m.id)

  assert.deepEqual(ids, ['host1', 'ann-open', 'r1', 'ann-nested', 'nr1', 'r2', 'host2'])
})

test('visibleOnScreenMessages handles missing annotations and cycles safely', () => {
  const messages = {
    host: { id: 'host', annotations: [{ id: 'missing' }, { id: 'ann' }] },
    ann: { id: 'ann', annotations: [{ id: 'host' }], child_ids: ['ann'] }
  }
  const ids = visibleOnScreenMessages([messages.host], {
    getMessage: (id) => messages[id] || null,
    isOpen: () => true
  }).map((m) => m.id)

  assert.deepEqual(ids, ['host', 'ann'])
})

test('hostAnnotationContinuation returns part bound for part annotation and null part for whole-message annotation', () => {
  const host = {
    id: 'h1',
    annotations: [
      { id: 'a0', part: 0 },
      { id: 'a1', part: 1 },
      { id: 'aw' }
    ]
  }
  const partAnn = { id: 'a1', annotation_id: 'a1', host_id: 'h1' }
  const wholeAnn = { id: 'aw', annotation_id: 'aw', host_id: 'h1' }
  const replyToAnn = { id: 'r1', annotation_id: 'a1', host_id: 'h1', parent_id: 'a1' }
  const normalReply = { id: 'm2', parent_id: 'h1' }

  assert.deepEqual(hostAnnotationContinuation(host, partAnn), {
    annotationId: 'a1',
    maxPartIndex: 1
  })
  assert.deepEqual(hostAnnotationContinuation(host, wholeAnn), {
    annotationId: 'aw',
    maxPartIndex: null
  })
  assert.equal(hostAnnotationContinuation(host, replyToAnn), null)
  assert.equal(hostAnnotationContinuation(host, normalReply), null)
  assert.equal(hostAnnotationContinuation(host, null), null)
})
