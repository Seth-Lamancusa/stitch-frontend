import test from 'node:test'
import assert from 'node:assert/strict'
import { isRecipientPublic, normalizeRecipient, normalizeRecipients } from './messageCompat.js'

test('isRecipientPublic reads public, is_public, and legacy visible flags', () => {
  assert.equal(isRecipientPublic({ public: true }), true)
  assert.equal(isRecipientPublic({ public: false }), false)
  assert.equal(isRecipientPublic({ is_public: true }), true)
  assert.equal(isRecipientPublic({ is_public: false }), false)
  assert.equal(isRecipientPublic({ visible: true }), true)
  assert.equal(isRecipientPublic({ visible: false }), false)
  assert.equal(isRecipientPublic({ public: false, is_public: true }), false)
  assert.equal(isRecipientPublic({ public: true, is_public: false }), true)
})

test('isRecipientPublic respects defaultValue when visibility flag is absent', () => {
  assert.equal(isRecipientPublic({ uid: 'u1' }), false)
  assert.equal(isRecipientPublic({ uid: 'u1' }, true), true)
  assert.equal(isRecipientPublic({ uid: 'u1', is_public: false }, true), false)
  assert.equal(isRecipientPublic({ uid: 'u1', is_public: true }, false), true)
  assert.equal(isRecipientPublic(null), false)
  assert.equal(isRecipientPublic(null, true), true)
})

test('normalizeRecipient and normalizeRecipients populate public from RecipientInfo is_public', () => {
  const fromCreate = [
    { uid: 'u1', user_tag: 'alice', is_public: true },
    { uid: 'u2', user_tag: 'bob', is_public: false },
    { uid: 'u3', user_tag: 'carol', public: true },
  ]
  const normalized = normalizeRecipients(fromCreate)
  assert.equal(normalized[0].public, true)
  assert.equal(normalized[1].public, false)
  assert.equal(normalized[2].public, true)
  assert.equal(normalizeRecipient('raw-tag'), 'raw-tag')
  assert.equal(normalizeRecipients('restricted'), 'restricted')
})
