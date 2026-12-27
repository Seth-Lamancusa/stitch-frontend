import apiClient from './apiClient'

const apiBaseUrl = '/v1'

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch (e) {
    return 'UTC'
  }
}

function appendDateRange(params, from, to) {
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (from || to) params.set('tz', browserTimeZone())
}

// Default messages to fetch above/below a target when resolving a thread.
export const LOAD_RADIUS = 20

// Cookie session — apiClient sends credentials; no Bearer header.
const getAuthHeaders = () => ({})

export default {
  // Send a message or reply (supports optional tags)
  // recipients can be:
  //   - String: "alice" or "@alice" or "uid:abc123" (defaults to notify=true, public=false on the API)
  //   - Object: {user_tag: "alice", public: true, notify: false} for per-recipient control
  async sendReply(parentId, content, isPrivate = false, recipients = [], content_author = null, tags = null, files = null, subject = null, channel_ids = null, context = null, extras = null) {
    const headers = getAuthHeaders()

    const messageData = { content, public: !isPrivate, recipients }
    if (subject) messageData.subject = subject
    if (parentId) messageData.parent_id = parentId
    if (content_author) messageData.content_author = content_author
    if (Array.isArray(tags)) messageData.tags = tags
    if (Array.isArray(files)) messageData.files = files
    if (Array.isArray(channel_ids)) messageData.channel_ids = channel_ids
    if (Array.isArray(context)) messageData.context = context
    if (extras) messageData.extras = extras
    try {
      // Debug logging for outgoing payload
      // Note: avoid logging full content to keep logs concise
      console.log('[MessageService] sendReply payload', {
        parent_id: messageData.parent_id || null,
        subject: subject || null,
        content_length: content ? content.length : 0,
        recipients_count: Array.isArray(recipients) ? recipients.length : 0,
        content_author: content_author || null,
        is_private: !!isPrivate,
        tags_count: Array.isArray(tags) ? tags.length : 0,
      })

      const response = await apiClient.post(`/messages`, [messageData], { headers })
      const results = Array.isArray(response.data) ? response.data : []
      const first = results[0] || null

      console.log('[MessageService] sendReply response', {
        status: response?.status,
        success: first?.success ?? null,
        created_id: first?.message?.id ?? null,
        created_parent_id: first?.message?.parent_id ?? null,
        error: first?.error || null,
      })

      if (!first || !first.success || !first.message) {
        const err = first?.error || 'Unknown error creating message'
        throw new Error(err)
      }
      return { data: first.message, status: response.status }
    } catch (e) {
      console.error('[MessageService] sendReply error', e)
      throw e
    }
  },

  async getMessage(id) {
    const response = await apiClient.get(`/messages/${id}`, { headers: getAuthHeaders() })
    return response.data
  },

  // Depth-0 traversal read for many ids. The server accepts 200 per request.
  async getMessagesByIds(ids) {
    const unique = []
    const seen = new Set()
    for (const id of ids || []) {
      if (id == null || id === '') continue
      const key = String(id)
      if (seen.has(key)) continue
      seen.add(key)
      unique.push(key)
    }
    if (!unique.length) return []

    const headers = getAuthHeaders()
    const loaded = []
    let lastError = null
    const limit = 200
    for (let start = 0; start < unique.length; start += limit) {
      const chunk = unique.slice(start, start + limit)
      try {
        const response = await apiClient.get('/messages/by-ids', {
          headers,
          params: { ids: chunk.join(',') },
        })
        const rows = Array.isArray(response.data) ? response.data : []
        loaded.push(...rows)
      } catch (error) {
        lastError = error
        console.error('[MessageService] getMessagesByIds failed', { count: chunk.length, error })
      }
    }
    if (!loaded.length && lastError) throw lastError
    return loaded
  },

  async sendAnnotation({ targetId, content, part = null, recipients, context = null }) {
    // The server copies the host's public flag, recipients, and channels
    // when those fields are omitted. Copied recipients are not notified.
    // target_id and part choose the annotation edge.
    // context is the visible branch, the same id list a reply would send.
    const messageData = {
      type: 'message',
      content,
      target_id: targetId
    }
    if (Number.isInteger(part)) messageData.part = part
    if (Array.isArray(recipients)) messageData.recipients = recipients
    if (Array.isArray(context) && context.length > 0) messageData.context = context

    const response = await apiClient.post(`/messages`, [messageData], { headers: getAuthHeaders() })
    const results = Array.isArray(response.data) ? response.data : []
    const first = results[0] || null
    if (!first || !first.success || !first.message) {
      throw new Error(first?.error || 'Could not save annotation')
    }
    return { data: first.message, status: response.status }
  },

  // Update message tags (full replace)
  async updateTags(id, tags) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/${id}/tags`, { tags: Array.isArray(tags) ? tags : [] }, { headers })
  },

  // Add subject to message (only if it doesn't have one)
  async addSubject(id, subject) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/${id}/subject`, { subject }, { headers })
  },

  // Update message reply_order (custom ordering of replies)
  async updateReplyOrder(id, replyOrder) {
    const headers = getAuthHeaders()
    // replyOrder can be null to clear ordering, or an array of reply IDs
    return apiClient.patch(`/messages/${id}/reply_order`, { reply_order: replyOrder }, { headers })
  },

  // Set or clear the default outgoing child. null clears it.
  async updateDefaultOutgoing(id, defaultOutgoing) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/${id}/default_outgoing`, { default_outgoing: defaultOutgoing }, { headers })
  },

  // Set or clear the default incoming parent. null clears it.
  async updateDefaultIncoming(id, defaultIncoming) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/${id}/default_incoming`, { default_incoming: defaultIncoming }, { headers })
  },

  // Unified search: content (q) and tags
  async search({ q = null, tags = [], match = 'any', skip = 0, limit = 15, from = null, to = null } = {}) {
    const headers = getAuthHeaders()
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (Array.isArray(tags) && tags.length > 0) params.set('tags', tags.join(','))
    if (match) params.set('match', match)
    appendDateRange(params, from, to)
    params.set('skip', String(skip))
    params.set('limit', String(limit))
    const url = `/messages/search?${params.toString()}`
    return apiClient.get(url, { headers })
  },

  // Add recipients to the named messages. Related messages are not discovered.
  // recipients can be:
  //   - String: "alice" or "@alice" or "uid:abc123" (defaults to notify=true, public=false on the API)
  //   - Object: {user_tag: "alice", public: true, notify: false} for per-recipient control
  async addRecipientsToMessage(messageIdOrIds, recipients) {
    const headers = getAuthHeaders()
    const body = Array.isArray(messageIdOrIds)
      ? { message_ids: messageIdOrIds, recipients }
      : { message_id: messageIdOrIds, recipients }
    return apiClient.post(`/recipients/add`, body, { headers })
  },

  // Remove a recipient from a message (or multiple messages)
  async removeRecipientFromMessage(messageIdOrIds, recipientUid, propagateToDescendants = false) {
    const headers = getAuthHeaders()
    const body = Array.isArray(messageIdOrIds)
      ? { message_ids: messageIdOrIds, recipient_uid: recipientUid, propagate_to_descendants: propagateToDescendants }
      : { message_id: messageIdOrIds, recipient_uid: recipientUid, propagate_to_descendants: propagateToDescendants }
    return apiClient.delete(`/recipients/remove`, { headers, data: body })
  },

  // Delete a message and optionally its descendants
  async deleteMessage(id, deleteDescendants = false) {
    console.log(`[MessageService.deleteMessage] id=${id}, deleteDescendants=${deleteDescendants}, type=${typeof deleteDescendants}`)
    const headers = getAuthHeaders()
    const params = { delete_descendants: deleteDescendants }
    console.log(`[MessageService.deleteMessage] params=`, params)
    return apiClient.delete(`/messages/${id}`, { headers, params })
  },

  // Set message public flag
  async setPublic(id, isPublic) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/${id}/public`, { public: !!isPublic }, { headers })
  },

  // Load messages via unified traversal endpoint
  async traverseFrom(messageId, { up_depth = 2, down_depth = 2, get_replies = true, get_children = false, edge_type = 'replies', default_path_only = false, fallback_latest = false } = {}) {
    const headers = getAuthHeaders()
    const url = `/messages/traverse-from/${messageId}?up_depth=${up_depth}&down_depth=${down_depth}&get_replies=${get_replies}&get_children=${get_children}&edge_type=${edge_type}&default_path_only=${default_path_only}&fallback_latest=${fallback_latest}`
    const response = await apiClient.get(url, { headers })
    return response
  },

  // Load parent branch with specified depth (via unified traversal)
  async loadBranchUp(messageId, depth = 2, get_replies = true, get_children = true) {
    const headers = getAuthHeaders()
    const response = await this.traverseFrom(messageId, { up_depth: depth, down_depth: 0, get_replies, get_children })
    const data = response.data || {}
    const combined = []
    if (data.origin) combined.push(data.origin)
    if (Array.isArray(data.messages)) combined.push(...data.messages)
    return { data: combined, status: response.status }
  },

  // Load child branch with specified depth (via unified traversal)
  async loadBranchDown(messageId, depth = 2, get_replies = true, get_children = true) {
    const headers = getAuthHeaders()
    const response = await this.traverseFrom(messageId, { up_depth: 0, down_depth: depth, get_replies, get_children })
    const data = response.data || {}
    const combined = []
    if (data.origin) combined.push(data.origin)
    if (Array.isArray(data.messages)) combined.push(...data.messages)
    return { data: combined, status: response.status }
  },

  // Load messages within a radius of a target message
  async loadMessageRadius(messageId, radius = LOAD_RADIUS, get_replies = true, get_children = true) {
    const headers = getAuthHeaders()
    const response = await this.traverseFrom(messageId, { up_depth: radius, down_depth: radius, get_replies, get_children })
    const data = response.data || {}
    const combined = []
    if (data.origin) combined.push(data.origin)
    if (Array.isArray(data.messages)) combined.push(...data.messages)
    return { data: combined, status: response.status }
  },

  // Mark a message as read
  async markMessageAsRead(id) {
    const headers = await getAuthHeaders()
    return apiClient.post(`/users/messages/mark-read`, { message_id: id }, { headers })
  },

  // Mark all messages as read
  async markAllMessagesAsRead() {
    const headers = await getAuthHeaders()
    return apiClient.post(`/users/messages/mark-all-read`, {}, { headers })
  },

  // Mark a message as unread
  async markMessageAsUnread(id) {
    const headers = await getAuthHeaders()
    return apiClient.post(`/users/messages/${id}/mark-unread`, {}, { headers })
  },

  // Get public messages with pagination
  async getPublicMessages(skip = 0, limit = 15) {
    const headers = await getAuthHeaders()
    return apiClient.get(`/messages/public?skip=${skip}&limit=${limit}`, { headers })
  },

  // Get user history root messages (auth required). Optional channel_id filters to that channel.
  async getUserHistory(skip = 0, limit = 15, channelId = null) {
    const headers = await getAuthHeaders()
    const params = new URLSearchParams({ skip: String(skip), limit: String(limit) })
    if (channelId) params.set('channel_id', channelId)
    return apiClient.get(`/messages/history?${params.toString()}`, { headers })
  },

  // Get all tags for the current user
  async getAllTags() {
    const headers = getAuthHeaders()
    return apiClient.get(`/messages/tags`, { headers })
  },

  // Get timeline messages (chronological order) for the current user. Optional channel_id filters to that channel.
  async getTimeline(skip = 0, limit = 15, channelId = null) {
    const headers = getAuthHeaders()
    const params = new URLSearchParams({ skip: String(skip), limit: String(limit) })
    if (channelId) params.set('channel_id', channelId)
    return apiClient.get(`/messages/timeline?${params.toString()}`, { headers })
  },

  // Get tree message IDs
  async getTreeIds(messageId) {
    const headers = getAuthHeaders()
    return apiClient.get(`/messages/${messageId}/tree-ids`, { headers })
  },

  // Rank messages by BM25 overlap with messageId. tags may mix #tags and @users.
  async getSimilarMessages(messageId, { tags = [], match = 'any', skip = 0, limit = 15, from = null, to = null, rank = 'text' } = {}) {
    const headers = getAuthHeaders()
    const params = new URLSearchParams()
    if (Array.isArray(tags) && tags.length > 0) params.set('tags', tags.join(','))
    if (match) params.set('match', match)
    if (rank === 'vector') params.set('rank', 'vector')
    appendDateRange(params, from, to)
    params.set('skip', String(skip))
    params.set('limit', String(limit))
    return apiClient.get(`/messages/similar/${messageId}?${params.toString()}`, { headers })
  },

  // Batch set public flag
  async setMessagesPublic(messageIds, isPublic) {
    const headers = getAuthHeaders()
    return apiClient.patch(`/messages/public/batch`, { message_ids: messageIds, public: !!isPublic }, { headers })
  },

  // Ephemeral typing cue for a reply. Not stored.
  async postTypingCue(targetMessageId, typing) {
    const headers = getAuthHeaders()
    return apiClient.post('/cues', {
      target_message_id: targetMessageId,
      typing: !!typing,
    }, { headers })
  },

  // Ping recipients of a message
  async pingMessage(id, recipients, context = null) {
    const headers = getAuthHeaders()
    const payload = { recipients }
    if (Array.isArray(context)) payload.context = context
    return apiClient.post(`/messages/${id}/ping`, payload, { headers })
  },

  // Submit a moderation report for a message (works signed-in or anonymous for public messages)
  async reportMessage(id, { reason, details = null, contactEmail = null }) {
    const headers = getAuthHeaders()
    const payload = { reason }
    if (details && details.trim()) payload.details = details.trim()
    if (contactEmail && contactEmail.trim()) payload.contact_email = contactEmail.trim()
    const response = await apiClient.post(`/messages/${id}/report`, payload, { headers })
    return response.data
  },
}
