import store from '../../store';
import authStore from '../../auth/store.js';
import { P } from '../../auth/constants.js';
import WebSocketClient from './WebSocketClient';
import IdleManager from './IdleManager';
import NetworkVisibility from './NetworkVisibility';
import ReconnectBackoff from './ReconnectBackoff';
import { contentText, getAuthorDisplayName, getAuthorUid, getAuthorUserTag } from '../../utils/messageCompat.js';

const WS_BASE_URL = '/ws/v1'

const WebSocketService = {
  // Core state
  connection: null,
  connectionPromise: null,
  userId: null,
  messageListeners: new Set(),
  pingInterval: null,
  debugMode: false,
  connectionEstablished: false,

  // Global state management
  isInitialized: false,
  unsubscribeFunction: null,
  connectionAttempts: 0,
  maxReconnectAttempts: 5,
  refreshCooldownMs: 2 * 60 * 1000,
  lastRefreshAttemptAt: null,
  isConnecting: false,
  
  // Activity-based reconnect
  lastActivityReconnectAt: 0,
  activityReconnectCooldownMs: 5000,
  
  // Session restore cooldown (replaces token refresh)
  sessionRestoreInProgress: false,
  lastSessionRestore: null,
  sessionRestoreThreshold: 30 * 60 * 1000,
  
  // Connection health monitoring
  lastPingTime: null,
  pingTimeoutMs: 60000,
  
  // Idle disconnect handling
  idleTimeoutId: null,
  idleTimeoutMs: 3 * 60 * 1000,
  lastActivityAt: null,
  activityListenerRegistered: false,
  idleTimerGeneration: 0,
  idlePausedForHidden: false,
  activityEvents: ['mousemove', 'pointermove', 'touchstart', 'touchmove', 'keydown', 'scroll', 'wheel'],

  // Keep the socket up briefly after the tab is backgrounded. Idle disconnect
  // is paused for the same window so the 3-minute idle timer cannot win.
  hiddenGraceMs: 10 * 60 * 1000,
  hiddenGraceTimeoutId: null,
  hiddenGraceGeneration: 0,

  // Server drops a session that has not ponged within this window
  // (HEALTHY_PONG_WINDOW_SECONDS). A frozen tab still reports readyState OPEN,
  // so a successful-looking socket is not proof the queue is live.
  serverHealthyWindowMs: 20 * 1000,
  visibleReconnectDelayMs: 50,
  visibleReconnectTimer: null,
  visibleCheckGeneration: 0,
  // Coalesce visibility + focus + pageshow into one new socket.
  forceReconnectCooldownMs: 1000,
  lastForceReconnectAt: 0,
  // Set only for idle / hidden-grace disconnects. An unexpected drop while
  // the page is visible should come back on its own.
  intentionalDisconnect: false,
  // Close of the socket we just replaced. That event must not tear down the
  // replacement connection or schedule a second reconnect.
  ignoredCloseSocket: null,
  // While the page is visible, notice sleep and half-open sockets without
  // waiting for a pointer event. Hidden tabs throttle this timer; a large gap
  // once the page is visible again means the machine woke.
  watchdogIntervalMs: 5 * 1000,
  watchdogTimer: null,
  lastWatchdogTickAt: 0,
  connectTimeoutMs: 8 * 1000,

  // Network/visibility robustness
  networkVisibilityListenerRegistered: false,
  isOnline: typeof navigator !== 'undefined' ? !!navigator.onLine : true,
  
  log(...messages) {
    if (this.debugMode) {
      try {
        const status = this.getConnectionStatus?.();
        console.log('[WebSocket]', ...messages, status ? { status } : '');
      } catch (_) {
        console.log('[WebSocket]', ...messages);
      }
    }
  },
  warn(...messages) {
    if (this.debugMode) {
      console.warn('[WebSocket]', ...messages);
    }
  },
  ensureDebugFlag() {
    try {
      const ss = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ws_debug') : null;
      const ls = typeof localStorage !== 'undefined' ? localStorage.getItem('ws_debug') : null;
      if (ss === '1' || ls === '1') this.debugMode = true;
    } catch (_) {}
  },
  isAuthenticated() {
    return authStore._state.status === 'authenticated' && authStore.can(P.REALTIME_CONNECT);
  },
  
  maybeActivityReconnect() {
    try {
      const now = Date.now();
      if (now - this.lastActivityReconnectAt < this.activityReconnectCooldownMs) {
        return;
      }
      if (!this.isAuthenticated() || !this.isInitialized) return;
      if (this.sessionRestoreInProgress) {
        this.warn('Skipping activity reconnect during session restore');
        return;
      }
      if (this._connectInFlight(now)) return;

      const clientOpen = !!this.client?.isOpen;
      const connOpen = this.connection?.readyState === WebSocket.OPEN;
      if (clientOpen && connOpen && !this._trafficIsStale(now)) return;

      this.lastActivityReconnectAt = now;
      const reason = clientOpen || connOpen
        ? 'Activity on a stale WebSocket'
        : 'Activity while WebSocket is down';
      this.forceReconnect(reason);
    } catch (e) {
      // no-op
    }
  },

  // Removed idle timeout helpers and overlay dispatch
  
  
  error(...messages) {
    console.error('[WebSocket]', ...messages);
  },
  
  setupNetworkVisibilityListeners() {
    if (this.networkVisibilityListenerRegistered) return;
    this.netVis = new NetworkVisibility({
      onOnline: async () => {
        this.isOnline = true;
        const isOpen = this.connection && this.connection.readyState === WebSocket.OPEN;
        if (!isOpen && this.isAuthenticated()) this.safeConnect();
      },
      onOffline: () => {
        this.isOnline = false;
      },
      onVisible: () => {
        this.cancelHiddenGraceDisconnect();
        this.resumeIdleAfterHidden();
        this.scheduleVisibleReconnect();
      },
      onHidden: () => {
        this.cancelVisibleReconnect();
        this.scheduleHiddenGraceDisconnect();
      },
      onPageHide: () => {
        this.cancelHiddenGraceDisconnect();
        this.disconnectUser('Page unloading');
      }
    });
    this.netVis.start();
    this.networkVisibilityListenerRegistered = true;
  },
  teardownNetworkVisibilityListeners() {
    if (!this.networkVisibilityListenerRegistered) return;
    try { this.netVis?.stop(); } catch (e) {}
    this.networkVisibilityListenerRegistered = false;
    this.netVis = null;
  },
  handleOnline() {
    this.isOnline = true;
    const isOpen = this.connection && this.connection.readyState === WebSocket.OPEN;
    if (!isOpen && this.isAuthenticated()) this.safeConnect();
  },
  handleOffline() {
    this.isOnline = false;
  },
  handleVisibilityChange() {
    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!isHidden) {
      const isOpen = this.connection && this.connection.readyState === WebSocket.OPEN;
      if (!isOpen && this.isOnline && this.isAuthenticated()) this.safeConnect();
    }
  },
  stopPingInterval() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  },
  stopIdleTimer() {
    if (this.idleTimeoutId) {
      clearTimeout(this.idleTimeoutId);
      this.idleTimeoutId = null;
    }
  },
  clearClientSideHandlers() {
    this.cancelHiddenGraceDisconnect();
    this.cancelVisibleReconnect();
    this.idlePausedForHidden = false;
    this.stopPingInterval();
    this.stopIdleTimer();
    this.teardownActivityListeners();
  },
  removeMessageSubscription() {
    if (this.unsubscribeFunction) {
      this.log('Removing primary message handler');
      this.unsubscribeFunction();
      this.unsubscribeFunction = null;
    }
  },
  
  async attemptRefreshAndReconnect() {
    if (!this.isOnline) {
      this.warn('Skipping session restore while offline');
      return;
    }
    const now = Date.now();
    if (this.lastRefreshAttemptAt && (now - this.lastRefreshAttemptAt) < this.refreshCooldownMs) {
      this.warn('Restore cooldown active; scheduling backoff reconnect');
      if (!this.isAuthenticated()) return;
      this.scheduleReconnect();
      return;
    }
    if (this.sessionRestoreInProgress) {
      this.warn('Session restore already in progress; skipping duplicate attempt');
      return;
    }
    this.sessionRestoreInProgress = true;
    try {
      this.log('Restoring session due to WS auth failure');
      const ok = await authStore.restoreSession();
      if (!ok || !this.isAuthenticated()) {
        this.error('Session restore failed; not reconnecting WS');
        return;
      }
      this.log('Session restore succeeded, scheduling reconnect');
      this.scheduleReconnect();
    } catch (e) {
      this.error('Error during restore-and-reconnect:', e);
      if (this.isAuthenticated() && this.isOnline) {
        this.scheduleReconnect();
      }
    } finally {
      this.sessionRestoreInProgress = false;
      this.lastSessionRestore = Date.now();
      this.lastRefreshAttemptAt = Date.now();
    }
  },

  scheduleReconnect() {
    try {
      if (!this.isAuthenticated()) {
        this.warn('scheduleReconnect skipped — not authenticated');
        return;
      }
      if (!this.backoff) {
        this.backoff = new ReconnectBackoff({
          initialMs: 1000,
          maxMs: 30000,
          jitterMs: 500,
          maxAttempts: this.maxReconnectAttempts,
        });
      }
      const delay = this.backoff.nextDelay();
      if (delay == null) {
        this.error(`Max reconnection attempts (${this.maxReconnectAttempts}) exceeded`);
        return;
      }
      setTimeout(async () => {
        try {
          await this.connectUser();
        } catch (err) {
          this.error(`Reconnection attempt failed: ${err.message}`);
        }
      }, delay);
    } catch (e) {
      this.warn('scheduleReconnect failed', e?.message || e);
    }
  },
  
  /**
   * Initialize global WebSocket connection for the authenticated user
   */
  async initialize() {
    this.ensureDebugFlag();
    const user = store.getters['auth/user'];
    
    this.log(`Initialize called - User: ${user ? user.uid : 'none'}`);
    
    this.cleanup();
    this.connectionAttempts = 0;
    
    if (user && this.isAuthenticated()) {
      this.log(`Initializing global connection for user ${user.uid}`);
      
      try {
        this.unsubscribeFunction = this.handleNewMessage((msg) => {
          try { store.dispatch('messages/handleIncomingWsMessage', msg); } catch (e) { this.warn('dispatch handleIncomingWsMessage failed', e?.message || e); }
        });
        
        this.setupActivityListeners();
        this.setupNetworkVisibilityListeners();
        this.startVisibleWatchdog();
        this.resetIdleTimer();

        this.log(`Connecting to WebSocket server for user ${user.uid}`);
        this.safeConnect();
        this.isInitialized = true;
        this.log(`Global connection attempt started for user ${user.uid}`);
      } catch (error) {
        this.error('Failed to start WebSocket connection:', error);
      }
    } else {
      this.log('No authenticated user / missing realtime.connect, skipping initialization');
    }
  },
  
  /**
   * Clean up WebSocket connections and handlers
   */
  cleanup() {
    this.log('Cleanup called');
    this.stopVisibleWatchdog();
    this.intentionalDisconnect = false;
    this.ignoredCloseSocket = null;
    
    // Remove message handler
    this.removeMessageSubscription();
    
    // Disconnect WebSocket or clear local handlers
    if (this.connection) {
      this.log(`Disconnecting user ${this.userId || 'unknown'}`);
      this.disconnectUser();
    } else {
      this.clearClientSideHandlers();
      this.log('No active connection to clean up');
    }
    this.teardownNetworkVisibilityListeners();
    
    // Reset state
    this.isInitialized = false;
    this.connectionEstablished = false;
    // Clear any dangling message listeners owned by this service
    try { this.messageListeners && this.messageListeners.clear(); } catch (_) {}
    this.log('Cleanup completed');
  },
  
  
  
  /**
   * Check if incoming message is next in the currently visible branch
   * @param {Object} messageData - The incoming message data
   * @returns {boolean} True if the message is a direct reply to the last visible message
   */
  isNextInVisibleBranch(messageData) {
    try {
      // Extract message ID from current route
      const currentRoute = window.location.pathname;
      const messageIdMatch = currentRoute.match(/\/([^\/\?]+)$/);
      if (!messageIdMatch) {
        return false;
      }
      
      const urlMessageId = messageIdMatch[1];
      
      // Get visible branch messages for this thread
      const visibleMessages = store.getters['messages/getFullVisibleBranch'](urlMessageId);
      if (!visibleMessages || visibleMessages.length === 0) {
        return false;
      }
      
      // Get the last message in the visible branch
      const lastVisibleMessage = visibleMessages[visibleMessages.length - 1];
      
      // Check if incoming message is a direct reply to the last visible message
      return messageData.parent_id === lastVisibleMessage.id;
    } catch (error) {
      this.error('Error checking if message is next in visible branch:', error);
      return false;
    }
  },

  /**
   * Handle incoming WebSocket messages and update store
   * @param {Object} messageData - The message data from the WebSocket
   */
  handleIncomingMessage(messageData) {
    this.log('Received message:', messageData?.id ? `ID: ${messageData.id}` : 'Invalid message');

    // Skip if no message data
    if (!messageData || !messageData.id) {
      this.warn('Received invalid message data:', messageData);
      return;
    }
    
    // Add to the store
    this.log(`Adding message ${messageData.id} to store`);
    store.commit('messages/SET_MESSAGE', messageData);
    
    // Get current user for notification logic
    const user = store.getters['auth/user'];
    let isFromCurrentUser = false;
    let isToCurrentUser = false;
    
    if (user) {
      // Check if message is from current user
      // Use nested author object (preferred) or legacy flat field
      const authorUid = getAuthorUid(messageData);
      const authorTag = getAuthorUserTag(messageData);
      
      isFromCurrentUser = authorUid === user.uid || authorTag === user.user_tag;
      
      // Check if message is to current user (improved logic)
      isToCurrentUser = messageData.recipients && Array.isArray(messageData.recipients) &&
                       messageData.recipients.some(r => {
                         if (typeof r === 'object' && r !== null) {
                           return (r.uid && r.uid === user.uid) || 
                                  (r.user_tag && r.user_tag === user.user_tag);
                         }
                         // Handle string recipients (backward compatibility)
                         return r === user.uid || r === user.user_tag;
                       });
      
      this.log(`Message analysis: isFromCurrentUser=${isFromCurrentUser}, isToCurrentUser=${isToCurrentUser}`);
    }
    
    // Trigger notification for messages to current user (but not from current user)
    if (isToCurrentUser && !isFromCurrentUser) {
      const isNextInBranch = this.isNextInVisibleBranch(messageData);
      const shouldNotify = !isNextInBranch;
      
      // Auto-mark as read if message is next in visible branch (user is actively viewing this thread)
      if (isNextInBranch) {
        this.log('Message is next in visible branch - auto-marking as read');
        store.dispatch('messages/batchMarkAsRead', [messageData.id]);
      }
      
      if (shouldNotify) {
        // Extract author name from nested object or flat fields
        const display = getAuthorDisplayName(messageData);
        const authorName = display !== 'Unknown'
          ? display
          : (getAuthorUserTag(messageData) || 'Someone');
        
        const previewText = contentText(messageData.content);
        const contentPreview = previewText ? 
          (previewText.length > 60 ? 
            previewText.substring(0, 60) + '...' : 
            previewText) : 
          'New message';
        
        const notificationData = {
          id: messageData.id,
          title: `New message from ${authorName}`,
          message: contentPreview,
          messageData: messageData,
          timestamp: new Date().toISOString()
        };
        
        this.log(`Triggering notification for message from ${authorName}`);
        store.dispatch('ui/setMessageNotification', notificationData);
      } else {
        this.log(`Skipping notification - message is next in visible branch`);
      }
    } else {
      this.log(`No notification needed (isToCurrentUser=${isToCurrentUser}, isFromCurrentUser=${isFromCurrentUser})`);
    }
    
    // Handle parent-child relationships
    const parentId = messageData.parent_id;
    if (parentId) {
      this.log(`Message ${messageData.id} has parent ${parentId}`);
      const parentMessage = store.getters['messages/getMessage'](parentId);
      
      // If parent exists in the store, add this message as a child
      if (parentMessage) {
        this.log(`Parent ${parentId} found in store, adding child relationship`);
        store.commit('messages/ADD_CHILD_TO_PARENT', { 
          parentId, 
          childId: messageData.id 
        });
        
        // Get updated parent message with the new child added
        const updatedParent = store.getters['messages/getMessage'](parentId);
        const parentChildren = updatedParent.child_ids || [];
        
        // If this is the first reply to parent, set it as branch_child
        if (parentChildren.length === 1) {
          this.log(`First reply to parent ${parentId}, setting as branch_child`);
          store.commit('messages/SET_BRANCH_CHILD', { 
            messageId: parentId,
            childId: messageData.id
          });
        }
      } else {
        this.log(`Parent ${parentId} not found in store`);
      }
    }
  },

  // Connection method — cookie auth; no token in URL
  async connectUser() {
    this.log('ConnectUser called (cookie session)');

    if (this.client && this.client.isOpen) {
      this.log('Already connected');
      return Promise.resolve();
    }

    if (this.isConnecting && this.connectionPromise) {
      this.warn('Connect already in progress; reusing existing promise');
      return this.connectionPromise;
    }

    this.connectStartedAt = Date.now();

    if (!this.client) {
      this.client = new WebSocketClient({
        buildUrl: () => {
          const isSecure = window.location.protocol === 'https:';
          const wsProtocol = isSecure ? 'wss:' : 'ws:';
          const host = window.location.host;
          // Cookie carries auth — never put session token in the query string
          return `${wsProtocol}//${host}${WS_BASE_URL}`;
        },
        logger: console,
        pingIntervalMs: 0,
        pingTimeoutMs: this.pingTimeoutMs,
      });

      this.client.on('open', () => {
        this.ignoredCloseSocket = null;
        this.intentionalDisconnect = false;
        this.connection = this.client.socket;
        this.setupActivityListeners();
        this.resetIdleTimer();
        this.connectionAttempts = 0;
        try { this.backoff?.reset(); } catch (e) {}
        try { store.dispatch('messages/fetchUnreadMessageCount'); } catch (e) {}
        this.isConnecting = false;
        this.connectStartedAt = null;
      });

      this.client.on('json', (data) => {
        this.log('WebSocket data received:', data);
        
        try {
          if (data?.type === 'cue') {
            const author = data.author
            const targetMessageId = data.target_message_id
            if (!author?.uid || !targetMessageId || typeof data.typing !== 'boolean') return
            store.dispatch('typing/apply', {
              author,
              targetMessageId,
              typing: data.typing
            })
            return
          }

          if (data?.type === 'connection_established') {
            this.userId = data.user_id;
            this.connectionEstablished = true;
            this.log(`Connection established for user ${this.userId}`);
            return;
          }
          
          if (data?.type === 'notification') {
            try {
              const payload = data.data || {};
              const content = payload.content || {};
              const messages = content.messages || payload.messages || [];
              const notificationType = payload.notification_type || payload.type || 'sent';
              const silent = payload.silent === true;
              
              if (!silent && typeof payload.unread_total === 'number') {
                try { store.dispatch('messages/applyUnreadTotal', payload.unread_total); } catch (e) {}
              }

              if (messages.length > 0) {
                this.log(`Received notification type=${notificationType} silent=${silent} with ${messages.length} messages`);
                
                if (this.messageListeners && this.messageListeners.size > 0) {
                  for (const cb of Array.from(this.messageListeners)) {
                    for (const msg of messages) {
                      try { cb(silent ? { ...msg, silent: true } : msg); } catch (e) { this.error('Error in message listener:', e); }
                    }
                  }
                }
                if (!silent) {
                  try { store.dispatch('messages/refreshThreadUnreadCounts'); } catch (e) {}
                  try {
                    const onInbox = window.location.pathname === '/inbox';
                    if (onInbox && store.getters['navigation/inboxUnreadOnly']) {
                      store.commit('navigation/BUMP_INBOX_LIVE_REFRESH');
                    }
                  } catch (e) {}
                }
              }
            } catch (e) {
              this.error('Error handling notification payload:', e);
            }
            return;
          }

          if (data?.type === 'new_message') {
            try {
              if (this.messageListeners && this.messageListeners.size > 0) {
                for (const cb of Array.from(this.messageListeners)) {
                  try { cb(data.data); } catch (_) {}
                }
              }
            } catch (_) {}
            return;
          }
          if (data?.type === 'error') {
            this.error('Server error:', data.message);
            return;
          }
        } catch (e) {
          this.error('Error handling JSON message:', e);
        }
      });

      this.client.on('close', (event) => {
        const closedSocket = event?.target;
        if (closedSocket && this.ignoredCloseSocket && closedSocket === this.ignoredCloseSocket) {
          this.ignoredCloseSocket = null;
          return;
        }
        if (closedSocket && this.client?.socket && closedSocket !== this.client.socket) {
          return;
        }
        this.warn('Socket closed', { code: event?.code, reason: event?.reason, wasClean: event?.wasClean });
        const wasEstablished = this.connectionEstablished;
        this.connection = null;
        this.userId = null;
        this.connectionEstablished = false;
        this.isConnecting = false;
        this.connectStartedAt = null;

        if (event.code === 1008) {
          this.error('Authentication failed (1008). Attempting session restore and reconnect');
          this.attemptRefreshAndReconnect();
          return;
        }

        const likelyHandshakeFailure = !wasEstablished && event.code === 1006;
        if (likelyHandshakeFailure) {
          this.error('Possible handshake/auth failure (1006). Forcing restore-and-reconnect');
          this.attemptRefreshAndReconnect();
          return;
        }

        // Idle and hidden-grace disconnects are intentional. Everything else
        // while the page is showing should come back, including a clean 1000.
        // The server uses 1000 when it drops a session that stopped ponging.
        if (this.intentionalDisconnect) return;

        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
        const shouldReconnect = visible && this.isInitialized && this.isOnline;
        if (shouldReconnect) {
          this.connectionAttempts++;
          if (!this.isAuthenticated()) {
            this.warn('Reconnect skipped — not authenticated');
            return;
          }
          if (event.code === 1000 || event.code === 1001) {
            const justReconnected = this.lastForceReconnectAt && (Date.now() - this.lastForceReconnectAt) < this.forceReconnectCooldownMs;
            if (justReconnected) {
              this.scheduleReconnect();
              return;
            }
            this.forceReconnect('Server closed the WebSocket');
            return;
          }
          this.scheduleReconnect();
        }
      });

      this.client.on('error', (err) => {
        this.error('WebSocket client error:', err);
      });
    }

    this.connectionAttempts++;
    this.isConnecting = true;
    this.connectionPromise = this.client.connect();
    return this.connectionPromise;
  },
  
  async connectToThread(threadId, messageId) {
    return Promise.resolve();
  },
  
  disconnectUser(reason = "User disconnected intentionally") {
    this.log(`DisconnectUser called`);
    this.intentionalDisconnect = true;
    
    if (this.client && this.client.socket) {
      this.ignoredCloseSocket = this.client.socket;
      this.log(`Disconnecting user ${this.userId}`);
      
      try {
        this.client.disconnect(1000, reason);
      } catch (e) {
        this.error('Error closing connection:', e);
      }
      
      this.connection = null;
      this.userId = null;
      this.connectionEstablished = false;
      this.isConnecting = false;
      this.connectStartedAt = null;
    } else {
      this.log(`No active connection to disconnect`);
    }
    
    this.clearClientSideHandlers();
    this.connectionPromise = null;
    this.log(`DisconnectUser completed`);
  },
  
  handleNewMessage(callback) {
    this.log(`HandleNewMessage called with callback: ${callback ? 'provided' : 'null'}`);
    if (callback && typeof callback === 'function') {
      this.messageListeners.add(callback);
    }
    return () => {
      this.log(`Unsubscribe called for a message listener`);
      try { this.messageListeners.delete(callback); } catch (_) {}
    };
  },
  
  async updateSelectedMessage(messageId) {
    return;
  },
  
  async checkConnectionHealth() {
    if (!this.connection || this.connection.readyState !== WebSocket.OPEN) {
      this.log('Connection not open, attempting to reconnect');
      if (this.isAuthenticated()) {
        try {
          await this.connectUser();
        } catch (error) {
          this.error('Failed to reconnect:', error);
        }
      }
    }
  },
  
  getConnectionStatus() {
    return {
      connected: this.connection?.readyState === WebSocket.OPEN,
      established: this.connectionEstablished,
      userId: this.userId,
      connectionAttempts: this.connectionAttempts,
      lastPingTime: this.lastPingTime,
      authenticated: this.isAuthenticated(),
    };
  }
  ,
  safeConnect() {
    try {
      const p = this.connectUser();
      if (p && typeof p.catch === 'function') {
        p.catch(err => this.warn('connectUser error suppressed', err?.message || err));
      }
    } catch (e) {
      this.warn('safeConnect threw synchronously', e?.message || e);
    }
  },
  // Debug helper to print a one-shot status line
  debugStatus(label = 'status') {
    try {
      const s = this.getConnectionStatus();
      console.log('[WebSocket][debug]', label, s);
      return s;
    } catch (e) {
      console.log('[WebSocket][debug]', label, 'failed to get status', e);
      return null;
    }
  },
  // Activity and idle helpers
  setupActivityListeners() {
    if (this.activityListenerRegistered) return;
    this.idleManager = new IdleManager({
      timeoutMs: this.idleTimeoutMs,
      events: this.activityEvents,
      onActivity: () => this.handleActivity(),
      onTimeout: () => this.onIdleTimeout()
    });
    this.idleManager.start();
    this.activityListenerRegistered = true;
    this.lastActivityAt = Date.now();
  },
  teardownActivityListeners() {
    if (!this.activityListenerRegistered) return;
    try { this.idleManager?.stop(); } catch (e) {}
    this.activityListenerRegistered = false;
    this.idleManager = null;
  },
  handleActivity() {
    this.lastActivityAt = Date.now();
    
    // Attempt reconnect if not open
    this.maybeActivityReconnect();
    // Reset idle timer
    this.resetIdleTimer();
  },
  resetIdleTimer() {
    try { this.idleManager?.reset(); } catch (e) {}
  },
  pauseIdleForHidden() {
    this.idlePausedForHidden = true;
    try { this.idleManager?.pause(); } catch (e) {}
  },
  resumeIdleAfterHidden() {
    if (!this.idlePausedForHidden) return;
    this.idlePausedForHidden = false;
    this.lastActivityAt = Date.now();
    try { this.idleManager?.resume(); } catch (e) {}
  },
  scheduleHiddenGraceDisconnect() {
    this.pauseIdleForHidden();
    if (this.hiddenGraceTimeoutId) return;
    const generation = ++this.hiddenGraceGeneration;
    this.log('Page hidden; keeping WebSocket open for grace period');
    this.hiddenGraceTimeoutId = setTimeout(() => {
      this.onHiddenGraceElapsed(generation);
    }, this.hiddenGraceMs);
  },
  scheduleVisibleReconnect() {
    if (this.visibleReconnectTimer) {
      clearTimeout(this.visibleReconnectTimer);
      this.visibleReconnectTimer = null;
    }
    const generation = ++this.visibleCheckGeneration;
    this.visibleReconnectTimer = setTimeout(() => {
      if (generation !== this.visibleCheckGeneration) return;
      this.visibleReconnectTimer = null;
      this.ensureLiveOnVisible(generation);
    }, this.visibleReconnectDelayMs);
  },
  cancelVisibleReconnect() {
    this.visibleCheckGeneration++;
    if (this.visibleReconnectTimer) {
      clearTimeout(this.visibleReconnectTimer);
      this.visibleReconnectTimer = null;
    }
  },
  async ensureLiveOnVisible(generation) {
    if (generation !== this.visibleCheckGeneration) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    // Always open a new socket. readyState and a ping probe both lie after
    // sleep: the browser can still report OPEN, and a frame buffered from
    // before the server dropped the session makes a probe look successful.
    this.forceReconnect('Page visible');
  },
  _pageIsVisible() {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden';
  },
  _connectInFlight(now = Date.now()) {
    return !!(this.isConnecting && this.connectStartedAt && (now - this.connectStartedAt) < this.connectTimeoutMs);
  },
  _trafficIsStale(now = Date.now()) {
    const lastTrafficAt = this.client?._lastPongAt || this.client?._openedAt || 0;
    return !lastTrafficAt || (now - lastTrafficAt) >= this.serverHealthyWindowMs;
  },
  forceReconnect(reason) {
    if (!this._pageIsVisible()) return;
    if (!this.isOnline || !this.isAuthenticated() || !this.isInitialized) return;
    const now = Date.now();
    const recentlyForced = this.lastForceReconnectAt && (now - this.lastForceReconnectAt) < this.forceReconnectCooldownMs;
    if (recentlyForced && (!!this.client?.isOpen || this.isConnecting)) return;
    if (!recentlyForced && reason !== 'Page visible' && reason !== 'Timers resumed while the page is visible' && this._connectInFlight(now)) return;
    this.lastForceReconnectAt = now;
    this.intentionalDisconnect = false;
    this.connectionAttempts = 0;
    try { this.backoff?.reset(); } catch (_) {}
    this.log('Forcing WebSocket reconnect:', reason);
    this.replaceConnection(reason);
  },
  startVisibleWatchdog() {
    this.stopVisibleWatchdog();
    this.lastWatchdogTickAt = Date.now();
    this.watchdogTimer = setInterval(() => this.onWatchdogTick(), this.watchdogIntervalMs);
  },
  stopVisibleWatchdog() {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  },
  onWatchdogTick() {
    const now = Date.now();
    const gap = now - (this.lastWatchdogTickAt || now);
    this.lastWatchdogTickAt = now;
    if (!this._pageIsVisible()) return;
    if (!this.isOnline || !this.isAuthenticated() || !this.isInitialized) return;

    if (gap >= this.serverHealthyWindowMs) {
      this.forceReconnect('Timers resumed while the page is visible');
      return;
    }

    const clientOpen = !!this.client?.isOpen;
    const connOpen = this.connection?.readyState === WebSocket.OPEN;
    if (clientOpen || connOpen) {
      if (clientOpen !== connOpen || this._trafficIsStale(now)) {
        this.forceReconnect('Visible WebSocket is not live');
      }
      return;
    }
    if (this.intentionalDisconnect) return;
    if (this._connectInFlight(now)) return;
    this.forceReconnect('Visible without a live WebSocket');
  },
  replaceConnection(reason) {
    const oldSocket = this.client?.socket || null;
    if (oldSocket) this.ignoredCloseSocket = oldSocket;
    this.intentionalDisconnect = false;
    try { this.client?.disconnect(1000, reason); } catch (_) {}
    this.connection = null;
    this.userId = null;
    this.connectionEstablished = false;
    this.isConnecting = false;
    this.connectionPromise = null;
    this.connectStartedAt = null;
    this.safeConnect();
  },
  cancelHiddenGraceDisconnect() {
    this.hiddenGraceGeneration++;
    if (this.hiddenGraceTimeoutId) {
      clearTimeout(this.hiddenGraceTimeoutId);
      this.hiddenGraceTimeoutId = null;
    }
  },
  onHiddenGraceElapsed(generation) {
    if (generation !== this.hiddenGraceGeneration) return;
    this.hiddenGraceTimeoutId = null;
    const stillHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!stillHidden) {
      this.resumeIdleAfterHidden();
      this.forceReconnect('Page visible after hidden grace');
      return;
    }
    this.log('Hidden grace period elapsed, disconnecting WebSocket');
    this.disconnectUser('Hidden grace period elapsed');
  },
  onIdleTimeout() {
    // Double-check inactivity to avoid false positives from throttled timers
    try {
      const now = Date.now();
      const lastActivity = this.lastActivityAt || 0;
      const timeSinceActivity = now - lastActivity;
      if (timeSinceActivity < this.idleTimeoutMs - 250) {
        this.warn('Idle timer fired but recent activity detected; resetting timer');
        this.resetIdleTimer();
        return;
      }
    } catch (e) {}
    this.log('Idle timeout reached, disconnecting WebSocket');
    this.disconnectUser();
  },
  getUserNotifyChannels(user) {
    try {
      const contacts = (user && Array.isArray(user.contacts)) ? user.contacts : [];
      const channels = [];
      const hasEmail = !!contacts.find(c => c.type === 'email' && c.verified && c.notify);
      const hasPhone = !!contacts.find(c => c.type === 'phone' && c.verified && c.notify);
      if (hasPhone) channels.push('phone');
      if (hasEmail) channels.push('email');
      return channels;
    } catch (e) { return []; }
  }
};

export default WebSocketService;

// Optional: expose for console debugging in dev
if (typeof window !== 'undefined') {
  try { window.WebSocketService = WebSocketService; } catch (e) {}
}
