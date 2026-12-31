import { getAuthorDisplayName, getAuthorUid, getAuthorUserTag, isAuthorBot, isCurrentUserAuthor, isRecipientPublic, testerFlags } from '../../utils/messageCompat.js';
import {
  normalizeOpenAnnotationIds,
  popThreadBackEntry,
  pushThreadBackEntry,
  syncStackOnPopstate,
} from '../../utils/threadNavigation.js';

const MAX_THREAD_HISTORY_SNAPSHOTS = 50;

const TAG_PATTERN = /^[A-Za-z0-9-]{1,32}$/;
const MAX_DRAFT_TAGS = 20;

function normalizeTagValue(tag) {
  if (typeof tag !== 'string') return null;
  const trimmed = tag.trim().toLowerCase();
  if (!trimmed || trimmed.length > 32) return null;
  if (!TAG_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function normalizeTagList(tags) {
  if (!Array.isArray(tags)) return [];
  const normalized = [];
  const seen = new Set();
  for (const tag of tags) {
    const normalizedTag = normalizeTagValue(typeof tag === 'string' ? tag : tag?.name);
    if (!normalizedTag) continue;
    if (seen.has(normalizedTag)) continue;
    normalized.push(normalizedTag);
    seen.add(normalizedTag);
    if (normalized.length >= MAX_DRAFT_TAGS) break;
  }
  return normalized;
}

function listMessageChannelIds(message) {
  const ids = new Set();
  if (Array.isArray(message?.channel_ids)) {
    message.channel_ids.forEach(id => { if (id) ids.add(String(id)); });
  }
  if (Array.isArray(message?.channels)) {
    message.channels.forEach(channel => {
      if (!channel) return;
      if (typeof channel === 'string') ids.add(channel);
      else if (channel.id) ids.add(String(channel.id));
    });
  }
  return ids;
}

function listCacheMode(tab) {
  if (!tab) return '';
  const splitAt = tab.lastIndexOf(':');
  return splitAt === -1 ? tab : tab.slice(splitAt + 1);
}

export default {
  namespaced: true,
  
  state: {
    replyingToMessageId: null,
    isLoadingReplyMessage: false,
    isReplying: false,
    previousRoute: '/history', // Default to history as fallback
    threadBackStack: [], // Stack of thread snapshots for navigating in/out of annotations
    threadHistorySnapshots: {}, // Map of history.state.position -> thread snapshot for browser back/forward
    pendingOpenAnnotationIds: [], // Annotation IDs to expand after ThreadView reloads
    activeTab: 'history', // Track which navigation tab is active
    // List scroll position per tab (for restoring when navigating back)
    listScrollPositions: {}, // { 'inbox': 150, 'public': 0, ... }
    // Cached list state per tab (messages, pagination) for preserving across navigation
    listCache: {}, // { 'public': { messages: [...], currentSkip: 30, isAllLoaded: false }, ... }
    // Search tab form + result pages, keyed by principal uid ('anon' when logged out)
    searchSessions: {},
    replySettings: {
      isPublic: false,
      recipients: [],  // Recipients for new message drafts
      addToContextualMessages: true, // Default: also add staged recipients to the messages sent with the notification
      tags: [], // Draft tags staged for the pending reply
      channel_ids: [], // Channel IDs inherited from parent message (matching bot service logic)
    },
    // Separate state for add mode recipients
    addModeRecipients: [], // Recipients being staged for adding to existing message
    // Global state for mobile floating action bars
    activeActionBarMessageId: null, // Only one action bar can be open at a time
    // Selection mode state
    selectionMode: false,
    selectedMessageIds: [],
    // Add recipients mode state
    addRecipientsMode: false,
    addRecipientsMessageId: null,
    addRecipientsExisting: [],
    // Global recipients modal state
    recipientsModal: {
      isVisible: false,
      isPublic: false,
      isAddMode: false,
      existingRecipients: [],
      messageId: null
    },
    recipientsModalConfig: null, // Holds { isPublic, isAddMode, existingRecipients, messageId }
    linksModalVisible: false,
    messageForLinks: null,
    // Global Speed Dial modal state
    speedDialModalVisible: false,
    speedDialTargetMessageId: null,
    // Similarity search state
    similarMessagesSourceId: null,
    // Refresh trigger for message lists
    refreshTrigger: 0, // Timestamp that increments when refresh is requested
    // Selected channel ID for channels tab
    selectedChannelId: null, // Channel ID selected in channels view
    // Inbox list limited to threads that still have unread messages
    inboxUnreadOnly: false,
    // Bumped when a live notification should reload the unread inbox
    inboxLiveRefresh: 0,
    // When set, message list should remove this id from local list/cache (used after delete + redirect)
    lastDeletedMessageId: null,

    // viewport distance from top for origin-switching stabilization
    lastAnchorOffset: null,
 
    // Used to trigger sibling-navigation animations in MessageNode.

    // Shape: { targetId, direction, timestamp }
    lastSiblingNavigation: null
  },
  
  mutations: {
    SET_REPLYING_TO_MESSAGE(state, id) {
      state.replyingToMessageId = id;
      // When setting a message to reply to, automatically set isReplying to true
      // when id is valid, or false when id is null
      state.isReplying = !!id;
    },
    
    SET_REPLY_MESSAGE_LOADING(state, loading) {
      state.isLoadingReplyMessage = loading;
    },
    
    SET_REPLYING(state, isReplying) {
      state.isReplying = isReplying;
    },
    
    SET_PREVIOUS_ROUTE(state, route) {
      state.previousRoute = route;
    },

    PUSH_THREAD_BACK_ENTRY(state, entry) {
      state.threadBackStack = pushThreadBackEntry(state.threadBackStack, entry);
      if (Number.isInteger(entry?.historyPosition)) {
        const next = { ...state.threadHistorySnapshots, [entry.historyPosition]: entry };
        const keys = Object.keys(next);
        if (keys.length > MAX_THREAD_HISTORY_SNAPSHOTS) {
          delete next[keys[0]];
        }
        state.threadHistorySnapshots = next;
      }
    },

    SET_THREAD_BACK_STACK(state, stack) {
      state.threadBackStack = Array.isArray(stack) ? stack : [];
    },

    CLEAR_THREAD_BACK_STACK(state) {
      state.threadBackStack = [];
    },

    SYNC_THREAD_BACK_STACK_TO_POSITION(state, position) {
      state.threadBackStack = syncStackOnPopstate(state.threadBackStack, position);
    },

    SET_THREAD_HISTORY_SNAPSHOT(state, { position, snapshot }) {
      if (!Number.isInteger(position) || !snapshot) return;
      const next = { ...state.threadHistorySnapshots, [position]: snapshot };
      const keys = Object.keys(next);
      if (keys.length > MAX_THREAD_HISTORY_SNAPSHOTS) {
        delete next[keys[0]];
      }
      state.threadHistorySnapshots = next;
    },

    CLEAR_THREAD_HISTORY_SNAPSHOTS(state) {
      state.threadHistorySnapshots = {};
    },

    SET_PENDING_OPEN_ANNOTATION_IDS(state, ids) {
      state.pendingOpenAnnotationIds = normalizeOpenAnnotationIds(ids);
    },

    CLEAR_PENDING_OPEN_ANNOTATION_IDS(state) {
      state.pendingOpenAnnotationIds = [];
    },
    
    SET_ACTIVE_TAB(state, tab) {
      state.activeTab = tab;
    },
    
    SET_LIST_SCROLL_POSITION(state, { tab, position }) {
      state.listScrollPositions[tab] = position;
    },
    
    CLEAR_LIST_SCROLL_POSITION(state, tab) {
      if (tab) {
        delete state.listScrollPositions[tab];
      } else {
        state.listScrollPositions = {};
      }
    },
    
    SET_LIST_CACHE(state, { tab, messages, currentSkip, isAllLoaded }) {
      state.listCache[tab] = { messages, currentSkip, isAllLoaded };
    },
    
    CLEAR_LIST_CACHE(state, tab) {
      if (tab) {
        delete state.listCache[tab];
      } else {
        state.listCache = {};
      }
    },

    SET_SEARCH_SESSION(state, { key, session }) {
      state.searchSessions[key] = session;
    },

    CLEAR_SEARCH_SESSIONS(state) {
      state.searchSessions = {};
    },

    SET_LAST_DELETED_MESSAGE_ID(state, messageId) {
      state.lastDeletedMessageId = messageId;
    },

    SET_REPLY_PUBLIC(state, isPublic) {
      state.replySettings.isPublic = isPublic;
    },

    SET_REPLY_ADD_TO_CONTEXTUAL_MESSAGES(state, value) {
      state.replySettings.addToContextualMessages = !!value;
    },
    
    SET_REPLY_RECIPIENTS(state, recipients) {
      state.replySettings.recipients = recipients;
    },
    
    SET_REPLY_TAGS(state, tags) {
      state.replySettings.tags = normalizeTagList(tags);
    },
    
    ADD_REPLY_TAG(state, tag) {
      const normalized = normalizeTagValue(tag);
      if (!normalized) return;
      if (state.replySettings.tags.includes(normalized)) return;
      if (state.replySettings.tags.length >= MAX_DRAFT_TAGS) return;
      state.replySettings.tags = [...state.replySettings.tags, normalized];
    },
    
    REMOVE_REPLY_TAG(state, tag) {
      if (!tag) return;
      const normalized = tag.toLowerCase();
      state.replySettings.tags = state.replySettings.tags.filter(t => t !== normalized);
    },
    
    CLEAR_REPLY_TAGS(state) {
      state.replySettings.tags = [];
    },
    
    SET_REPLY_CHANNEL_IDS(state, channelIds) {
      state.replySettings.channel_ids = Array.isArray(channelIds) ? channelIds : [];
    },
    
    CLEAR_REPLY_CHANNEL_IDS(state) {
      state.replySettings.channel_ids = [];
    },
    
    ADD_REPLY_RECIPIENT(state, recipient) {
      // Check if recipient already exists by UID
      const exists = state.replySettings.recipients.some(r => r.uid === recipient.uid);
      if (!exists) {
        // Mark as new/staged recipient with default notify=true
        state.replySettings.recipients.push({ 
          ...recipient, 
          isNew: true, 
          isExisting: false,
          public: isRecipientPublic(recipient, true),
          notify: recipient.notify !== undefined ? recipient.notify : true
        });
      }
    },
    
    REMOVE_REPLY_RECIPIENT(state, index) {
      state.replySettings.recipients.splice(index, 1);
    },
    
    TOGGLE_REPLY_RECIPIENT_VISIBILITY(state, index) {
      if (state.replySettings.recipients[index]) {
        const recipient = state.replySettings.recipients[index];
        const next = recipient.public === true ? false : true;
        recipient.public = next;
      }
    },
    
    TOGGLE_REPLY_RECIPIENT_NOTIFY(state, index) {
      if (state.replySettings.recipients[index]) {
        const recipient = state.replySettings.recipients[index];
        // Toggle notify flag (default to true if not set)
        recipient.notify = recipient.notify !== undefined ? !recipient.notify : false;
      }
    },
    
    SET_REPLY_RECIPIENT_BOT_VERSION(state, { uid, versionId }) {
      const recipient = state.replySettings.recipients.find(r => r.uid === uid);
      if (recipient) {
        recipient.bot_version_id = versionId;
      }
    },
    
    CLEAR_REPLY_RECIPIENTS(state) {
      state.replySettings.recipients = [];
    },
    
    // Add mode recipient mutations
    SET_ADD_MODE_RECIPIENTS(state, recipients) {
      state.addModeRecipients = recipients;
    },
    
    ADD_ADD_MODE_RECIPIENT(state, recipient) {
      // Check if recipient already exists by UID
      const exists = state.addModeRecipients.some(r => r.uid === recipient.uid);
      if (!exists) {
        // Mark as new/staged recipient with default notify=true
        state.addModeRecipients.push({ 
          ...recipient, 
          isNew: true, 
          isExisting: false,
          public: isRecipientPublic(recipient, true),
          notify: recipient.notify !== undefined ? recipient.notify : true
        });
      }
    },
    
    REMOVE_ADD_MODE_RECIPIENT(state, index) {
      state.addModeRecipients.splice(index, 1);
    },
    
    TOGGLE_ADD_MODE_RECIPIENT_VISIBILITY(state, index) {
      if (state.addModeRecipients[index]) {
        const recipient = state.addModeRecipients[index];
        const next = recipient.public === true ? false : true;
        recipient.public = next;
      }
    },
    
    TOGGLE_ADD_MODE_RECIPIENT_NOTIFY(state, index) {
      if (state.addModeRecipients[index]) {
        const recipient = state.addModeRecipients[index];
        recipient.notify = !recipient.notify;
      }
    },
    
    SET_ADD_MODE_RECIPIENT_BOT_VERSION(state, { uid, versionId }) {
      const recipient = state.addModeRecipients.find(r => r.uid === uid);
      if (recipient) {
        recipient.bot_version_id = versionId;
      }
    },
    
    CLEAR_ADD_MODE_RECIPIENTS(state) {
      state.addModeRecipients = [];
    },
    
    SET_ACTIVE_ACTION_BAR(state, messageId) {
      state.activeActionBarMessageId = messageId;
    },
    
    CLEAR_ACTIVE_ACTION_BAR(state) {
      state.activeActionBarMessageId = null;
    },
    
    // Selection mode mutations
    SET_SELECTION_MODE(state, enabled) {
      state.selectionMode = enabled;
      // Clear selected messages when exiting selection mode
      if (!enabled) {
        state.selectedMessageIds = [];
      }
    },
    
    ADD_SELECTED_MESSAGE(state, messageId) {
      if (!state.selectedMessageIds.includes(messageId)) {
        state.selectedMessageIds.push(messageId);
      }
    },
    
    REMOVE_SELECTED_MESSAGE(state, messageId) {
      const index = state.selectedMessageIds.indexOf(messageId);
      if (index !== -1) {
        state.selectedMessageIds.splice(index, 1);
      }
    },
    
    CLEAR_SELECTED_MESSAGES(state) {
      state.selectedMessageIds = [];
    },
    
    // Add recipients mode mutations
    SET_ADD_RECIPIENTS_MODE(state, { messageId, existingRecipients }) {
      state.addRecipientsMode = true;
      state.addRecipientsMessageId = messageId;
      state.addRecipientsExisting = existingRecipients;
    },
    
    CLEAR_ADD_RECIPIENTS_MODE(state) {
      state.addRecipientsMode = false;
      state.addRecipientsMessageId = null;
      state.addRecipientsExisting = [];
    },
    
    // Global recipients modal mutations
    SHOW_RECIPIENTS_MODAL(state, { isPublic, isAddMode, existingRecipients, messageId }) {
      state.recipientsModal.isVisible = true;
      state.recipientsModal.isPublic = isPublic;
      state.recipientsModal.isAddMode = isAddMode;
      state.recipientsModal.existingRecipients = existingRecipients;
      state.recipientsModal.messageId = messageId;
    },
    
    HIDE_RECIPIENTS_MODAL(state) {
      state.recipientsModal.isVisible = false;
      state.recipientsModal.isPublic = false;
      state.recipientsModal.isAddMode = false;
      state.recipientsModal.existingRecipients = [];
      state.recipientsModal.messageId = null;
    },
    SET_LINKS_MODAL_VISIBLE(state, visible) {
      state.linksModalVisible = visible;
    },
    SET_MESSAGE_FOR_LINKS(state, message) {
      state.messageForLinks = message;
    },
    // Global Speed Dial modal mutations
    SHOW_SPEED_DIAL_MODAL(state, { messageId }) {
      state.speedDialModalVisible = true;
      state.speedDialTargetMessageId = messageId;
    },
    HIDE_SPEED_DIAL_MODAL(state) {
      state.speedDialModalVisible = false;
      state.speedDialTargetMessageId = null;
    },
    
    SET_REFRESH_TRIGGER(state) {
      state.refreshTrigger = Date.now();
    },
    
    SET_SELECTED_CHANNEL_ID(state, channelId) {
      state.selectedChannelId = channelId;
    },

    SET_INBOX_UNREAD_ONLY(state, unreadOnly) {
      state.inboxUnreadOnly = unreadOnly === true;
    },

    BUMP_INBOX_LIVE_REFRESH(state) {
      state.inboxLiveRefresh += 1;
    },
    
    SET_LAST_DELETED_MESSAGE_ID(state, id) {
      state.lastDeletedMessageId = id;
    },
 
    SET_LAST_ANCHOR_OFFSET(state, offset) {
      state.lastAnchorOffset = offset;
    },

    SET_LAST_SIBLING_NAVIGATION(state, { targetId, direction }) {

      const timestamp = Date.now();
      state.lastSiblingNavigation = { targetId, direction, timestamp };
    },
    
    SET_SIMILAR_MESSAGES_SOURCE_ID(state, id) {
      state.similarMessagesSourceId = id;
    },
    
    TRIGGER_REFRESH(state) {
      state.refreshTrigger = Date.now();
    }
  },
  
  getters: {
    isAddRecipientsMode: (state) => state.addRecipientsMode,
    addRecipientsMessageId: (state) => state.addRecipientsMessageId,
    addRecipientsExisting: (state) => state.addRecipientsExisting,
    
    replyingToMessageId: state => state.replyingToMessageId,
    isReplying: state => state.isReplying,
    replyIsPublic: state => state.replySettings.isPublic,
    replyRecipients: state => state.replySettings.recipients,
    replyTags: state => state.replySettings.tags,
    replyChannelIds: state => state.replySettings.channel_ids || [],
    replyAddToContextualMessages: state => state.replySettings.addToContextualMessages,
    
    // Add mode recipients getters
    addModeRecipients: state => state.addModeRecipients,
    
    replyTargetId: state => state.replyingToMessageId,
    
    isReplyMessageLoading: state => state.isLoadingReplyMessage,
    
    previousRoute: state => {
      return state.previousRoute;
    },

    threadBackStack: state => state.threadBackStack,
    getThreadHistorySnapshot: state => position => (
      Number.isInteger(position) ? state.threadHistorySnapshots[position] || null : null
    ),
    pendingOpenAnnotationIds: state => state.pendingOpenAnnotationIds,
    
    activeTab: state => state.activeTab,
    
    // List scroll position getter
    getListScrollPosition: state => tab => state.listScrollPositions[tab] || 0,
    
    // List cache getter
    getListCache: state => tab => state.listCache[tab] || null,

    getSearchSession: state => key => state.searchSessions[key] || null,
    
    // Global action bar getters
    activeActionBarMessageId: state => state.activeActionBarMessageId,
    isActionBarOpen: state => messageId => state.activeActionBarMessageId === messageId,
    
    // Channel selection getter
    selectedChannelId: state => state.selectedChannelId,
    inboxUnreadOnly: state => state.inboxUnreadOnly === true,
    inboxLiveRefresh: state => state.inboxLiveRefresh,
    
    // Selection mode getters
    isSelectionMode: state => state.selectionMode,
    selectedMessageIds: state => state.selectedMessageIds,
    selectedMessageCount: state => state.selectedMessageIds.length,
    isMessageSelected: state => messageId => state.selectedMessageIds.includes(messageId),
    
    // Global recipients modal getters
    recipientsModalVisible: state => state.recipientsModal.isVisible,
    recipientsModalIsPublic: state => state.recipientsModal.isPublic,
    recipientsModalIsAddMode: state => state.recipientsModal.isAddMode,
    recipientsModalExistingRecipients: (state, getters, rootState, rootGetters) => {
      // Make this getter dynamic - always return current recipients from the message data
      const messageId = state.recipientsModal.messageId;
      
      if (!messageId) {
        return state.recipientsModal.existingRecipients;
      }
      
      const message = rootGetters['messages/getMessage'](messageId);
      const recipients = message && message.recipients ? message.recipients : state.recipientsModal.existingRecipients;
      return recipients;
    },
    recipientsModalMessageId: state => state.recipientsModal.messageId,
    linksModalVisible: (state) => state.linksModalVisible,
    messageForLinks: (state) => state.messageForLinks,
    // Speed Dial modal getters
    speedDialModalVisible: (state) => state.speedDialModalVisible,
    speedDialTargetMessageId: (state) => state.speedDialTargetMessageId,
    // Refresh trigger getter
    refreshTrigger: (state) => state.refreshTrigger,
    lastDeletedMessageId: (state) => state.lastDeletedMessageId,
    lastSiblingNavigation: (state) => state.lastSiblingNavigation,
  },
  
  actions: {
    setReplyingTo({ commit, dispatch }, messageId) {
      if (!messageId) {
        commit('SET_REPLYING_TO_MESSAGE', null);
        return;
      }
      
      commit('SET_REPLYING_TO_MESSAGE', messageId);
      
      dispatch('syncReplySettings', messageId);
    },
    
    resetReplySettings({ dispatch }, messageId) {
      dispatch('syncReplySettings', messageId);
    },
    
    toggleReply({ commit, state }, isReplying) {
      commit('SET_REPLYING', isReplying);
      
      // If toggling off replying, also clear the replying to message
      if (!isReplying && state.replyingToMessageId) {
        commit('SET_REPLYING_TO_MESSAGE', null);
      }
    },
    
    // Clear reply when scrolled too far or branch changed
    clearReplyingTo({ commit }) {
      commit('SET_REPLYING_TO_MESSAGE', null);
    },
    
    updateReplyVisibility({ commit }, isPublic) {
      commit('SET_REPLY_PUBLIC', isPublic);
    },

    updateReplyAddToContextualMessages({ commit }, value) {
      commit('SET_REPLY_ADD_TO_CONTEXTUAL_MESSAGES', value);
    },
    
    // New unified action to update both visibility and recipients together
    setVisibilitySettings({ commit }, { isPublic, recipients }) {
      if (isPublic !== undefined) {
        commit('SET_REPLY_PUBLIC', isPublic);
      }
      if (recipients !== undefined) {
        commit('SET_REPLY_RECIPIENTS', recipients);
      }
    },
    
    // Reply recipient actions (for new messages)
    addRecipient({ commit, state }, recipient) {      
      // Check if we're in add mode or new message mode
      const isAddMode = state.recipientsModal.isAddMode;
      
      if (isAddMode) {
        commit('ADD_ADD_MODE_RECIPIENT', recipient);
      } else {
        commit('ADD_REPLY_RECIPIENT', recipient);
      }
    },

    removeRecipient({ commit, state }, index) {
      const isAddMode = state.recipientsModal.isAddMode;
      if (isAddMode) {
        commit('REMOVE_ADD_MODE_RECIPIENT', index);
      } else {
        commit('REMOVE_REPLY_RECIPIENT', index);
      }
    },
    
    toggleRecipientVisibility({ commit, state }, index) {      
      // Check if we're in add mode or new message mode
      const isAddMode = state.recipientsModal.isAddMode;
      
      if (isAddMode) {
        commit('TOGGLE_ADD_MODE_RECIPIENT_VISIBILITY', index);
      } else {
        commit('TOGGLE_REPLY_RECIPIENT_VISIBILITY', index);
      }
    },
    
    toggleRecipientNotify({ commit, state }, index) {
      // Available in both add mode (staged recipients) and new message mode (draft recipients)
      const isAddMode = state.recipientsModal.isAddMode;
      
      if (isAddMode) {
        commit('TOGGLE_ADD_MODE_RECIPIENT_NOTIFY', index);
      } else {
        commit('TOGGLE_REPLY_RECIPIENT_NOTIFY', index);
      }
    },
    
    setRecipientBotVersion({ commit, state }, { uid, versionId }) {
      const isAddMode = state.recipientsModal.isAddMode;
      if (isAddMode) {
        commit('SET_ADD_MODE_RECIPIENT_BOT_VERSION', { uid, versionId });
      } else {
        commit('SET_REPLY_RECIPIENT_BOT_VERSION', { uid, versionId });
      }
    },
    
    clearRecipients({ commit, state }) {
      // Check if we're in add mode or new message mode
      const isAddMode = state.recipientsModal.isAddMode;
      
      if (isAddMode) {
        commit('CLEAR_ADD_MODE_RECIPIENTS');
      } else {
        commit('CLEAR_REPLY_RECIPIENTS');
      }
    },
    
    setReplyTags({ commit }, tags) {
      commit('SET_REPLY_TAGS', tags);
    },
    
    addReplyTag({ commit }, tag) {
      commit('ADD_REPLY_TAG', tag);
    },
    
    removeReplyTag({ commit }, tag) {
      commit('REMOVE_REPLY_TAG', tag);
    },
    
    clearReplyTags({ commit }) {
      commit('CLEAR_REPLY_TAGS');
    },
    
    setPreviousRoute({ commit }, route) {
      commit('SET_PREVIOUS_ROUTE', route);
      commit('CLEAR_THREAD_BACK_STACK');
      commit('CLEAR_PENDING_OPEN_ANNOTATION_IDS');
    },

    pushThreadBackEntry({ commit }, entry) {
      if (!entry?.path) return;
      commit('PUSH_THREAD_BACK_ENTRY', entry);
    },

    popThreadBackEntry({ commit, state }) {
      const { entry, stack } = popThreadBackEntry(state.threadBackStack);
      commit('SET_THREAD_BACK_STACK', stack);
      return entry;
    },
    
    saveListScrollPosition({ commit }, { tab, position }) {
      commit('SET_LIST_SCROLL_POSITION', { tab, position });
    },
    
    clearListScrollPosition({ commit }, tab) {
      commit('CLEAR_LIST_SCROLL_POSITION', tab);
    },
    
    saveListCache({ commit }, { tab, messages, currentSkip, isAllLoaded }) {
      console.log(`[Navigation] Saving list cache for "${tab}" - ${messages?.length} messages`);
      commit('SET_LIST_CACHE', { tab, messages, currentSkip, isAllLoaded });
    },

    // A new root is already in the by-id store. List membership is this snapshot,
    // so put that one row at the top of each loaded page it belongs on.
    prependCreatedRoot({ state, commit, rootGetters }, message) {
      if (!message?.id || message.parent_id) return;
      if (message.type === 'function_invocation' || message.type === 'function_response') return;
      const uid = rootGetters['auth/activePrincipalUid'] || 'anon';
      const channelId = state.selectedChannelId ? String(state.selectedChannelId) : null;
      const onChannelTabs = !channelId || listMessageChannelIds(message).has(channelId);
      const modes = [];
      if (onChannelTabs) {
        modes.push('history', 'timeline');
        if (state.inboxUnreadOnly !== true || message.is_read === false) modes.push('inbox');
      }
      if (message.public === true || message.public === 1) modes.push('public');

      modes.forEach(mode => {
        const tab = `${uid}:${mode}`;
        const cached = state.listCache[tab];
        if (!cached?.messages?.length) return;
        if (cached.messages.some(row => String(row?.id) === String(message.id))) return;
        commit('SET_LIST_CACHE', {
          tab,
          messages: [message, ...cached.messages],
          currentSkip: (cached.currentSkip || 0) + 1,
          isAllLoaded: !!cached.isAllLoaded,
        });
        commit('SET_LIST_SCROLL_POSITION', { tab, position: 0 });
      });
    },
    
    clearListCache({ commit }, tab) {
      console.log(`[Navigation] Clearing list cache${tab ? ` for "${tab}"` : ' (all)'}`);
      commit('CLEAR_LIST_CACHE', tab);
    },

    saveSearchSession({ commit }, { key, session }) {
      if (!key || !session) return;
      commit('SET_SEARCH_SESSION', { key, session });
    },

    /** Clear list cache and scroll position for every in-app message list tab (e.g. on logout). */
    clearAllListStateForLogout({ commit }) {
      commit('CLEAR_LIST_CACHE', null);
      commit('CLEAR_LIST_SCROLL_POSITION', null);
      commit('CLEAR_SEARCH_SESSIONS');
      commit('CLEAR_THREAD_BACK_STACK');
      commit('CLEAR_THREAD_HISTORY_SNAPSHOTS');
      commit('CLEAR_PENDING_OPEN_ANNOTATION_IDS');
    },

    setActiveTab({ commit, state }, tab) {
      if (state.activeTab === tab) return;
      commit('SET_ACTIVE_TAB', tab);
    },
    
    syncReplySettings({ commit, state, rootGetters, rootState }, messageId) {
      const targetId = messageId || state.replyingToMessageId;
      if (!targetId) return;
      
      let message = rootGetters['messages/getMessage'](targetId);
      if (!message) return;
      
      const currentUser = rootGetters['auth/user'];
      
      // Clear existing reply settings (will be repopulated from parent)
      commit('CLEAR_REPLY_RECIPIENTS');
      commit('CLEAR_REPLY_TAGS');
      commit('CLEAR_REPLY_CHANNEL_IDS');
      
      // 1. Set visibility to match parent message (inherited from parent)
      const isPublic = message.public === 1 || message.public === true;
      commit('SET_REPLY_PUBLIC', isPublic);
      
      // 2. Inherit tags from parent message (matching bot service logic)
      const parentTags = message.tags || [];
      const normalizedTags = parentTags.map(tag => {
        if (typeof tag === 'string') return tag;
        if (typeof tag === 'object' && tag?.name) return tag.name;
        return null;
      }).filter(tag => tag !== null);
      commit('SET_REPLY_TAGS', normalizedTags);
      
      // 3. Inherit channel_ids from parent message (matching bot service logic)
      const parentChannelIds = message.channel_ids || [];
      const normalizedChannelIds = parentChannelIds.map(ch => {
        if (typeof ch === 'string') return ch;
        if (typeof ch === 'number') return String(ch);
        return null;
      }).filter(ch => ch !== null);
      commit('SET_REPLY_CHANNEL_IDS', normalizedChannelIds);
      
      // 4. Build recipients list for new message based on parent
      // Matching bot service logic: original sender (including bots) + all recipients (bots included with notify: false, excluding current user)
      const newRecipients = [];
      const addedUids = new Set();
      const addedTags = new Set();
      
      // Track current user to exclude
      if (currentUser?.uid) {
        addedUids.add(currentUser.uid);
      }
      if (currentUser?.user_tag) {
        addedTags.add(currentUser.user_tag.toLowerCase());
      }
      
      // 5. Add the original sender (if not current user)
      // Include bots if they are the sender (don't filter them out)
      // This matches bot service: include_original_sender = True
      const authorUid = getAuthorUid(message);
      const authorTag = getAuthorUserTag(message);
      const authorIsBot = isAuthorBot(message);
      
      if (authorUid) {
        // Check if not current user
        const isCurrentUser = isCurrentUserAuthor(message, currentUser);
        
        if (!isCurrentUser && !addedUids.has(authorUid)) {
          // For annotations and replies to annotations, default notify to false
          const isAnnotationContext = !!message.annotation_id;
          const authorRecipient = {
            uid: authorUid,
            display_name: getAuthorDisplayName(message),
            user_tag: authorTag,
            is_bot: authorIsBot || !!message.author?.isBot,
            ...testerFlags(message.author),
            available_versions: message.author?.available_versions ?? message.author?.availableVersions ?? null,
            public: true,
            notify: !isAnnotationContext
          };
          newRecipients.push(authorRecipient);
          addedUids.add(authorUid);
          if (authorTag) {
            addedTags.add(authorTag.toLowerCase());
          }
        }
      }
      
      // 6. Add all recipients from the parent message (all with notify: false)
      // Default behavior: parent recipients get notify: false, parent author gets notify: true
      // Exception: for annotations and replies to annotations, all recipients (including author) get notify: false
      // This matches bot service: include_original_recipients = True
      if (message.recipients && Array.isArray(message.recipients)) {
        message.recipients.forEach(recipient => {
          const recipientUid = recipient.uid;
          const recipientTag = recipient.user_tag;
          const recipientIsBot = recipient.is_bot === true;
          
          // Skip if:
          // - recipient is invalid
          // - recipient is already added
          // - recipient is current user
          // Note: Bots are NOT skipped - they are included with notify: false
          if (!recipientUid) return;
          if (addedUids.has(recipientUid)) return;
          if (currentUser && recipientUid === currentUser.uid) return;
          if (recipientTag && currentUser?.user_tag && 
              recipientTag.toLowerCase() === currentUser.user_tag.toLowerCase()) return;
          
          // Strip metadata when copying for new message staging
          // Only keep essential fields needed for staging
          // All parent recipients get notify: false (parent author already added with notify: true above)
          const stagedRecipient = {
            uid: recipient.uid,
            display_name: recipient.display_name,
            user_tag: recipient.user_tag,
            // keep whatever backend provides; email may be absent
            email: recipient.email,
            is_bot: !!(recipient.is_bot ?? recipient.isBot),
            ...testerFlags(recipient),
            available_versions: recipient.available_versions ?? recipient.availableVersions ?? null,
            public: isRecipientPublic(recipient),
            // Default behavior: all parent recipients get notify: false
            // (parent author already added with notify: true in step 5)
            notify: false
          };
          newRecipients.push(stagedRecipient);
          addedUids.add(recipientUid);
          if (recipientTag) {
            addedTags.add(recipientTag.toLowerCase());
          }
        });
      }
      
      // 7. Set the final recipients list
      commit('SET_REPLY_RECIPIENTS', newRecipients);
    },
    
    // Global action bar management
    toggleActionBar({ commit, state }, messageId) {
      if (state.activeActionBarMessageId === messageId) {
        // Same message - close the action bar
        commit('CLEAR_ACTIVE_ACTION_BAR');
      } else {
        // Different message (or no current action bar) - open for this message
        commit('SET_ACTIVE_ACTION_BAR', messageId);
      }
    },
    
    closeActiveActionBar({ commit }) {
      commit('CLEAR_ACTIVE_ACTION_BAR');
    },
    
    showActionBar({ commit }, messageId) {
      commit('SET_ACTIVE_ACTION_BAR', messageId);
    },
    
    hideActionBar({ commit, state }, messageId) {
      // Only hide if this is the currently active action bar
      if (messageId && state.activeActionBarMessageId === messageId) {
        commit('CLEAR_ACTIVE_ACTION_BAR');
      } else if (!messageId) {
        // No specific message - clear any active action bar
        commit('CLEAR_ACTIVE_ACTION_BAR');
      }
    },
    
    // Refresh message list action
    triggerRefresh({ commit }) {
      commit('TRIGGER_REFRESH');
    },
    
    // Selection mode actions
    toggleMessageSelection({ commit, state }, messageId) {
      if (state.selectedMessageIds.includes(messageId)) {
        // Remove from selection
        commit('REMOVE_SELECTED_MESSAGE', messageId);
        
        // If no messages left selected, exit selection mode
        if (state.selectedMessageIds.length === 0) {
          commit('SET_SELECTION_MODE', false);
        }
      } else {
        // Add to selection
        commit('ADD_SELECTED_MESSAGE', messageId);
        
        // If this is the first selection, enter selection mode
        if (!state.selectionMode) {
          commit('SET_SELECTION_MODE', true);
        }
      }
    },
    
    exitSelectionMode({ commit }) {
      commit('SET_SELECTION_MODE', false);
    },
    
    clearSelectedMessages({ commit }) {
      commit('CLEAR_SELECTED_MESSAGES');
    },
    
    // Add recipients mode actions
    enterAddRecipientsMode({ commit }, { messageId, existingRecipients }) {
      commit('SET_ADD_RECIPIENTS_MODE', { messageId, existingRecipients });
    },
    
    clearAddRecipientsMode({ commit }) {
      commit('CLEAR_ADD_RECIPIENTS_MODE');
    },
    
    // Global recipients modal actions
    showRecipientsModal({ commit }, { isPublic, isAddMode, existingRecipients, messageId }) {
      commit('SHOW_RECIPIENTS_MODAL', { isPublic, isAddMode, existingRecipients, messageId });
    },
    
    hideRecipientsModal({ commit }) {
      commit('HIDE_RECIPIENTS_MODAL');
    },
    showLinksModal({ commit }, message) {
      commit('SET_MESSAGE_FOR_LINKS', message);
      commit('SET_LINKS_MODAL_VISIBLE', true);
    },
    hideLinksModal({ commit }) {
      commit('SET_LINKS_MODAL_VISIBLE', false);
      commit('SET_MESSAGE_FOR_LINKS', null);
    },
    // Speed Dial modal actions
    showSpeedDialModal({ commit }, { messageId }) {
      commit('SHOW_SPEED_DIAL_MODAL', { messageId });
    },
    hideSpeedDialModal({ commit }) {
      commit('HIDE_SPEED_DIAL_MODAL');
    },
    
    setSelectedChannelId({ commit, state }, channelId) {
      commit('SET_SELECTED_CHANNEL_ID', channelId);
      // Clear list caches for tabs that are filtered by channel so they refetch with the new selection.
      // Keys are `${principal}:${mode}`.
      const filtered = new Set(['inbox', 'history', 'timeline']);
      Object.keys(state.listCache).forEach(tab => {
        if (filtered.has(listCacheMode(tab))) commit('CLEAR_LIST_CACHE', tab);
      });
    },
  }
};
