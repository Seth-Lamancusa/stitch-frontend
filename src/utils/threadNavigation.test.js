import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureThreadSnapshot,
  cloneContextView,
  normalizeOpenAnnotationIds,
  popThreadBackEntry,
  pushThreadBackEntry,
  syncStackOnPopstate,
} from './threadNavigation.js';

test('cloneContextView clones valid context views and rejects empty ones', () => {
  const original = { anchorId: 'a1', ids: ['m1', 'a1', 'r1'] };
  const cloned = cloneContextView(original);
  assert.deepEqual(cloned, original);
  assert.notEqual(cloned, original);
  assert.notEqual(cloned.ids, original.ids);

  assert.equal(cloneContextView(null), null);
  assert.equal(cloneContextView({ anchorId: 'a1', ids: [] }), null);
  assert.equal(cloneContextView({ anchorId: null, ids: ['m1'] }), null);
});

test('normalizeOpenAnnotationIds handles arrays and store maps', () => {
  assert.deepEqual(normalizeOpenAnnotationIds({ a1: true, a2: false, a3: true }), ['a1', 'a3']);
  assert.deepEqual(normalizeOpenAnnotationIds(['a1', 'a2', 'a1', '', null]), ['a1', 'a2']);
  assert.deepEqual(normalizeOpenAnnotationIds(null), []);
});

test('captureThreadSnapshot preserves path, cloned contextView, open annotations, and historyPosition', () => {
  const contextView = { anchorId: 'a1', ids: ['m1', 'a1'] };
  const snap = captureThreadSnapshot({
    path: '/messages/m1',
    contextView,
    openAnnotationIds: { a1: true, a2: false },
    extraOpenAnnotationId: 'a3',
    historyPosition: 5,
  });

  assert.deepEqual(snap, {
    path: '/messages/m1',
    contextView: { anchorId: 'a1', ids: ['m1', 'a1'] },
    openAnnotationIds: ['a1', 'a3'],
    historyPosition: 5,
  });
  assert.notEqual(snap.contextView, contextView);
  assert.equal(captureThreadSnapshot({ path: '' }), null);
});

test('pushThreadBackEntry and popThreadBackEntry track going in and out of annotations', () => {
  let stack = [];
  const host = captureThreadSnapshot({
    path: '/messages/m1',
    contextView: null,
    openAnnotationIds: ['a1'],
    historyPosition: 2,
  });
  const ann1 = captureThreadSnapshot({
    path: '/messages/a1',
    contextView: { anchorId: 'a1', ids: ['m1', 'a1'] },
    openAnnotationIds: ['a2'],
    historyPosition: 3,
  });

  // Enter a1 from m1
  stack = pushThreadBackEntry(stack, host);
  // Enter nested a2 from a1
  stack = pushThreadBackEntry(stack, ann1);
  assert.equal(stack.length, 2);

  // Back from a2 -> a1
  let popped = popThreadBackEntry(stack);
  assert.equal(popped.entry.path, '/messages/a1');
  assert.deepEqual(popped.entry.contextView, { anchorId: 'a1', ids: ['m1', 'a1'] });
  stack = popped.stack;

  // Back from a1 -> m1
  popped = popThreadBackEntry(stack);
  assert.equal(popped.entry.path, '/messages/m1');
  assert.equal(popped.entry.contextView, null);
  assert.deepEqual(popped.entry.openAnnotationIds, ['a1']);
  stack = popped.stack;

  // Back from m1 -> empty (caller falls back to previousRoute)
  popped = popThreadBackEntry(stack);
  assert.equal(popped.entry, null);
  assert.deepEqual(popped.stack, []);
});

test('syncStackOnPopstate trims entries at or after the target history position', () => {
  const stack = [
    captureThreadSnapshot({ path: '/messages/m1', historyPosition: 2 }),
    captureThreadSnapshot({ path: '/messages/a1', historyPosition: 3 }),
    captureThreadSnapshot({ path: '/messages/a2', historyPosition: 4 }),
  ];

  assert.deepEqual(
    syncStackOnPopstate(stack, 3).map((e) => e.path),
    ['/messages/m1']
  );
  assert.deepEqual(syncStackOnPopstate(stack, 2), []);
  assert.deepEqual(
    syncStackOnPopstate(stack, 5).map((e) => e.path),
    ['/messages/m1', '/messages/a1', '/messages/a2']
  );
});
