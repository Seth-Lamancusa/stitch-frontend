import apiClient from './apiClient'

export default {
  // Own webhook endpoint helpers
  async getMyEndpoint() {
    const resp = await apiClient.get('/users/me/endpoint')
    return resp.data
  },

  async updateMyEndpoint(payload) {
    const resp = await apiClient.patch('/users/me/endpoint', payload)
    return resp.data
  },

  async testMyEndpoint() {
    const resp = await apiClient.post('/users/me/endpoint/test')
    return resp.data
  },

  async listMyDeliveries(limit = 30) {
    const resp = await apiClient.get('/users/me/endpoint/deliveries', { params: { limit } })
    return resp.data?.deliveries || []
  },

  // Manager-scoped bot administration (no session switch required)
  async listManagedUsers() {
    const resp = await apiClient.get('/managed/users')
    return resp.data?.users || []
  },

  async createManagedBot({
    display_name,
    user_tag,
    endpoint_url = '',
    private_account = true,
    is_bot = true,
    generate_signing_secret = true,
  }) {
    const endpoints = endpoint_url && endpoint_url.trim() ? [endpoint_url.trim()] : []
    const resp = await apiClient.post('/managed/users', {
      display_name: display_name.trim(),
      user_tag: user_tag.trim().replace(/^@+/, ''),
      endpoints,
      scopes: 'messages.read messages.write realtime.connect',
      private: !!private_account,
      is_bot: !!is_bot,
      generate_signing_secret: endpoints.length > 0 ? !!generate_signing_secret : false,
    })
    return resp.data
  },

  async deleteManagedBot(uid) {
    const resp = await apiClient.delete(`/managed/users/${encodeURIComponent(uid)}`)
    return !!resp.data?.deleted
  },

  async getManagedEndpoint(uid) {
    const resp = await apiClient.get(`/managed/users/${encodeURIComponent(uid)}/endpoint`)
    return resp.data
  },

  async updateManagedEndpoint(uid, payload) {
    const resp = await apiClient.patch(`/managed/users/${encodeURIComponent(uid)}/endpoint`, payload)
    return resp.data
  },

  async verifyManagedEndpoint(uid) {
    const resp = await apiClient.post(`/managed/users/${encodeURIComponent(uid)}/endpoint/verify`, {})
    return resp.data
  },

  async testManagedEndpoint(uid) {
    const resp = await apiClient.post(`/managed/users/${encodeURIComponent(uid)}/endpoint/test`)
    return resp.data
  },

  async listManagedDeliveries(uid, limit = 30) {
    const resp = await apiClient.get(`/managed/users/${encodeURIComponent(uid)}/endpoint/deliveries`, {
      params: { limit },
    })
    return resp.data?.deliveries || []
  },

  async listManagedKeys(uid) {
    const resp = await apiClient.get(`/managed/users/${encodeURIComponent(uid)}/keys`)
    return resp.data?.keys || []
  },

  async createManagedKey(uid, { label = '', scopes_cap, expires_at } = {}) {
    const body = { label }
    if (scopes_cap) body.scopes_cap = scopes_cap
    if (expires_at) body.expires_at = expires_at
    const resp = await apiClient.post(`/managed/users/${encodeURIComponent(uid)}/keys`, body)
    return resp.data
  },

  async revokeManagedKey(uid, keyId) {
    const resp = await apiClient.delete(
      `/managed/users/${encodeURIComponent(uid)}/keys/${encodeURIComponent(keyId)}`
    )
    return !!resp.data?.revoked
  },

  async listManagedConnections(uid) {
    const resp = await apiClient.get(`/managed/users/${encodeURIComponent(uid)}/connections`)
    return resp.data || { accepted: [], incoming: [], outgoing: [] }
  },

  async requestManagedConnection(uid, targetUid) {
    const resp = await apiClient.post(
      `/managed/users/${encodeURIComponent(uid)}/connections/request`,
      { target_uid: targetUid.trim() }
    )
    return resp.data
  },

  async acceptManagedConnection(uid, otherUid) {
    const resp = await apiClient.post(
      `/managed/users/${encodeURIComponent(uid)}/connections/${encodeURIComponent(otherUid)}/accept`
    )
    return resp.data
  },

  async removeManagedConnection(uid, otherUid) {
    const resp = await apiClient.delete(
      `/managed/users/${encodeURIComponent(uid)}/connections/${encodeURIComponent(otherUid)}`
    )
    return resp.data
  },

  // Two-way connections
  async listConnections() {
    const resp = await apiClient.get('/connections')
    return resp.data || { accepted: [], incoming: [], outgoing: [] }
  },

  async requestConnection(targetUid) {
    const resp = await apiClient.post('/connections/request', { target_uid: targetUid.trim() })
    return resp.data
  },

  async acceptConnection(otherUid) {
    const resp = await apiClient.post(`/connections/${encodeURIComponent(otherUid)}/accept`)
    return resp.data
  },

  async removeConnection(otherUid) {
    const resp = await apiClient.delete(`/connections/${encodeURIComponent(otherUid)}`)
    return resp.data
  },
}
