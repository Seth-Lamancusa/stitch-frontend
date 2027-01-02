import assert from 'node:assert/strict'
import { reportError, dismissPersistentError } from './userErrors.js'
import { normalizeError, isRecipientNotAllowedError, recipientNotAllowedToast } from './error.js'

function fakeStore() {
  const commits = []
  return {
    commits,
    commit(type, payload, options) {
      commits.push({ type, payload, options })
    },
  }
}

const toast = fakeStore()
reportError(toast, new Error('nope'), { message: 'Could not save' })
assert.equal(toast.commits.length, 1)
assert.equal(toast.commits[0].type, 'ui/SET_ERROR')
assert.equal(toast.commits[0].payload.message, 'Could not save')

const bar = fakeStore()
reportError(bar, 'offline', { persistent: true, code: 'thread_load_failed' })
assert.equal(bar.commits[0].type, 'ui/SET_PERSISTENT_ERROR')
assert.equal(bar.commits[0].payload.message, 'offline')
assert.equal(bar.commits[0].payload.code, 'thread_load_failed')

const clear = fakeStore()
dismissPersistentError(clear)
assert.equal(clear.commits[0].type, 'ui/CLEAR_PERSISTENT_ERROR')

const rooted = fakeStore()
reportError(rooted, 'offline', { persistent: true, root: true, message: 'Failed to load inbox messages' })
assert.deepEqual(rooted.commits[0].options, { root: true })
assert.equal(rooted.commits[0].payload.message, 'Failed to load inbox messages')

const axios403 = Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, data: { detail: 'recipient_not_allowed' } },
})
assert.equal(isRecipientNotAllowedError(axios403), true)
assert.equal(isRecipientNotAllowedError(new Error('recipient_not_allowed')), true)
assert.equal(isRecipientNotAllowedError(new Error('other_error')), false)
assert.match(normalizeError(axios403).message, /private account/i)
assert.equal(recipientNotAllowedToast('send').title, 'Private recipient')
assert.equal(recipientNotAllowedToast('add').title, 'Private recipient')
