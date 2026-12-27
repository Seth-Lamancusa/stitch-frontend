import assert from 'node:assert/strict'
import test from 'node:test'

import authClient, { anonymousState } from './client.js'
import authStore from './store.js'
import { P } from './constants.js'

const AUTHED_SESSION = {
  status: 'authenticated',
  sessionId: 'sess-1',
  expiresAt: '2026-12-31T00:00:00Z',
  actor: { id: 'u1', displayName: 'Seth', userTag: 'seth' },
  subject: { id: 'u1', displayName: 'Seth', userTag: 'seth' },
  permissions: [P.MESSAGES_READ, P.MESSAGES_WRITE, P.REALTIME_CONNECT],
  delegated: false,
}

test('restoreSession preserves authenticated state on transient network/5xx errors', async () => {
  authStore.applySession(AUTHED_SESSION)
  const original = authClient.restoreSession
  authClient.restoreSession = async () => {
    throw new Error('502 Bad Gateway')
  }
  try {
    await assert.rejects(() => authStore.restoreSession(), /502 Bad Gateway/)
    assert.equal(authStore._state.status, 'authenticated')
    assert.equal(authStore.can(P.REALTIME_CONNECT), true)
    assert.equal(authStore._state.sessionId, 'sess-1')
  } finally {
    authClient.restoreSession = original
  }
})

test('restoreSession clears auth when server returns anonymous (401/403)', async () => {
  authStore.applySession(AUTHED_SESSION)
  const original = authClient.restoreSession
  authClient.restoreSession = async () => anonymousState()
  try {
    const ok = await authStore.restoreSession()
    assert.equal(ok, false)
    assert.equal(authStore._state.status, 'anonymous')
    assert.equal(authStore.can(P.REALTIME_CONNECT), false)
  } finally {
    authClient.restoreSession = original
  }
})

test('restoreSession falls back to anonymous on error when not yet authenticated', async () => {
  authStore.clearLocal()
  const original = authClient.restoreSession
  authClient.restoreSession = async () => {
    throw new Error('Network Error')
  }
  try {
    await assert.rejects(() => authStore.restoreSession(), /Network Error/)
    assert.equal(authStore._state.status, 'anonymous')
  } finally {
    authClient.restoreSession = original
  }
})

test('refresh restores authenticated status on transient error instead of sticking in refreshing', async () => {
  authStore.applySession(AUTHED_SESSION)
  const original = authClient.refresh
  authClient.refresh = async () => {
    throw new Error('503 Service Unavailable')
  }
  try {
    await assert.rejects(() => authStore.refresh(), /503 Service Unavailable/)
    assert.equal(authStore._state.status, 'authenticated')
    assert.equal(authStore.can(P.REALTIME_CONNECT), true)
  } finally {
    authClient.refresh = original
  }
})
