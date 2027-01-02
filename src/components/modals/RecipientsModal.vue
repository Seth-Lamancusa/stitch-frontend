<template>
  <div
    v-if="isVisible || inline"
    :class="[
      inline ? 'recipients-inline-panel' : 'modal-overlay',
      { 'closing': !inline && isClosing }
    ]"
    @click.self="inline ? undefined : closeModal()"
  >
    <div class="recipient-modal" @click.stop>
      <div class="modal-header">
        <h3>{{ modalTitle }}</h3>
        <button v-if="!inline" class="close-button" @click.stop="closeModal">×</button>
      </div>
      
      <div class="modal-content">


          <!-- Existing Recipients Section -->
          <div v-if="isAddMode && existingRecipients && existingRecipients.length > 0" class="existing-recipients-section">
            <p class="section-header">Visible recipients</p>
            <div class="recipients-list">
              <div  
              v-for="(recipient, index) in deduplicatedExistingRecipients" 
              :key="recipient.uid" 
              class="recipient-tag existing-recipient"
              :class="{
                'original': !recipient.timestamp,
                'added-later': recipient.timestamp
              }"
              :title="getRecipientTitle({ ...recipient, isExisting: true })"
            >
                <div class="recipient-info">
                  <div class="recipient-name-line">
                    <span class="recipient-name">{{ recipient.display_name || recipient.user_tag }}</span>
                    <BotVersionIndicator
                      :is-bot="isBotRecipient(recipient)"
                      :available-versions="getAvailableVersions(recipient)"
                      :version-id="getSelectedBotVersionId(recipient)"
                    />
                    <span v-if="recipient.user_tag" class="recipient-tag-name">@{{ recipient.user_tag }}</span>
                  </div>
                  <div class="recipient-metadata">
                  <span class="recipient-timestamp">{{ recipient.timestamp ? new Date(recipient.timestamp).toLocaleString() : 'creation' }}</span>
                    <span class="recipient-added-by">Added by: {{ recipient.added_by_display }}</span>
                  </div>
                </div>
                  <div class="recipient-controls">
                    <div class="visibility-indicators" :title="getVisibilityTitle(recipient)">
                      <span v-if="recipient.has_visible" class="visibility-indicator visible">👁️</span>
                      <span v-if="recipient.has_hidden" class="visibility-indicator hidden">🙈</span>
                    </div>
                    <BotVersionPicker
                      v-if="isBotRecipient(recipient) && getAvailableVersions(recipient).length > 1"
                      :available-versions="getAvailableVersions(recipient)"
                      :model-value="getSelectedBotVersionId(recipient)"
                      compact
                      @update:modelValue="(val) => { botVersionSelection[recipient.uid] = val; }"
                    />
                    <button 
                      @click.stop="() => pingRecipient(recipient)" 
                      class="ping-recipient-btn"
                      :class="{ 
                    'pinging': pingingRecipientIds.has(recipient.uid),
                    'success': pingedSuccessfully.has(recipient.uid),
                    'error': pingedWithError.has(recipient.uid)
                  }"
                  :disabled="pingingRecipientIds.has(recipient.uid) || !props.messageId"
                  title="Ping recipient (re-add with notification)"
                >
                  <div v-if="pingingRecipientIds.has(recipient.uid)" class="spinner-small"></div>
                  <span v-else-if="pingedSuccessfully.has(recipient.uid)" class="success-indicator">✓</span>
                  <span v-else-if="pingedWithError.has(recipient.uid)" class="error-indicator">✗</span>
                  <span v-else>🔔</span>
                </button>
                <button 
                  v-if="canRemoveExistingRecipient(recipient)"
                  @click.stop="() => removeExistingRecipient(index, recipient)" 
                  class="remove-recipient-btn"
                  :class="{ 'removing': removingRecipientIds.has(recipient.uid) }"
                  :disabled="removingRecipientIds.has(recipient.uid)"
                >
                  <div v-if="removingRecipientIds.has(recipient.uid)" class="spinner-small"></div>
                  <span v-else>×</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Search and Add Section -->
        <div class="search-and-add-section">
          <p class="modal-description" v-if="usesDraftRecipients">Recipients for this annotation</p>
          <p class="modal-description" v-else-if="!isAddMode && !isPublic">Private replies require at least one recipient</p>
          <p class="modal-description" v-else-if="!isAddMode">Recipients for public replies (optional)</p>
          <p class="section-header" v-else-if="isActuallyAddingToExisting">Add new recipients</p>
          <p class="section-header" v-else>Recipients</p>
          
          <!-- Add message for guest users -->
          <p v-if="isGuestUser" class="guest-message">Please sign in to add recipients</p>
          
          <div class="recipient-input-container" v-if="!isGuestUser">
            <div class="input-wrapper" :class="{ 'valid': isTagValid === true, 'invalid': isTagValid === false, 'searching': isSearching }">
              <input 
                v-model="newRecipient" 
                @input="searchUsers"
                @keydown.enter.prevent="addRecipient" 
                @keydown.escape="clearSearch"
                placeholder="Search by username or tag" 
                class="recipient-input"
                ref="recipientInput"
              />
              <div v-if="isSearching" class="search-indicator" title="Searching...">
                <div class="spinner"></div>
              </div>
              <div v-else-if="isTagValid === true" class="valid-indicator" title="Valid user tag">✓</div>
              <div v-else-if="isTagValid === false" class="invalid-indicator" title="Invalid user tag">✗</div>
            </div>
            <button 
              @click.stop="addRecipient" 
              class="add-recipient-btn"
              :disabled="!canAddRecipient"
            >Stage</button>
          </div>
          
          <!-- Search results -->
          <div class="search-results-container">
            <div v-if="showSearchResults && searchResults && searchResults.length > 0" class="search-results-list">
              <div 
                v-for="(user, index) in searchResults" 
                :key="user.uid" 
                class="search-result-item"
              >
                <div class="search-result-content" @click.stop="selectSearchResult(user)">
                  <span class="search-result-name">{{ user.display_name || 'User' }}</span>
                  <span class="search-result-tag">@{{ user.user_tag }}</span>
                </div>
                <button 
                  class="speed-dial-toggle-btn"
                  :class="{ 
                    'in-speed-dial': isInSpeedDial(user.uid),
                    'loading': speedDialLoading.has(user.uid)
                  }"
                  @click.stop="isInSpeedDial(user.uid) ? removeFromSpeedDial(user) : addToSpeedDial(user)"
                  :disabled="speedDialLoading.has(user.uid)"
                  :title="isInSpeedDial(user.uid) ? 'Remove from Speed Dial' : 'Add to Speed Dial'"
                >
                  <span v-if="speedDialLoading.has(user.uid)" class="spinner-tiny"></span>
                  <span v-else-if="isInSpeedDial(user.uid)">★</span>
                  <span v-else>☆</span>
                </button>
              </div>
            </div>

            <div v-else-if="searchResults.length === 0 && hasSearched && !isSearching" class="no-search-results">
              No users found. Try a different search term.
            </div>
          </div>
          
          <!-- Speed Dial section -->
          <div v-if="!isGuestUser" class="speed-dial-section">
            <p class="speed-dial-header">Speed Dial</p>
            
            <!-- Main speed dial users (tier 1) -->
            <div v-if="speedDialUsers.length > 0" class="speed-dial-list">
              <div 
                v-for="user in mainSpeedDialUsers" 
                :key="user.uid" 
                class="speed-dial-card"
                :class="{ 'speed-dial-selected': isSpeedDialUserSelected(user) }"
                @click="toggleSpeedDialUser(user)"
              >
                <div class="speed-dial-info">
                  <span class="speed-dial-name">{{ user.display_name }}</span>
                  <span class="speed-dial-tag">@{{ user.user_tag }}</span>
                </div>
                <div class="speed-dial-controls">
                  <div class="speed-dial-checkbox">
                    <input 
                      type="checkbox" 
                      :checked="isSpeedDialUserSelected(user)"
                      @click.prevent
                    />
                  </div>
                  <button 
                    class="speed-dial-tier-btn"
                    @click.stop="toggleSpeedDialTier(user)"
                    :disabled="speedDialLoading.has(user.uid)"
                    :title="user.tier === 1 ? 'Move to More (tier 2)' : 'Move to Main (tier 1)'"
                  >
                    <span v-if="speedDialLoading.has(user.uid)" class="spinner-tiny"></span>
                    <span v-else>{{ user.tier === 1 ? '↓' : '↑' }}</span>
                  </button>
                  <button 
                    class="speed-dial-remove-btn"
                    @click.stop="removeFromSpeedDial(user)"
                    :disabled="speedDialLoading.has(user.uid)"
                    title="Remove from Speed Dial"
                  >
                    <span v-if="speedDialLoading.has(user.uid)" class="spinner-tiny"></span>
                    <span v-else>×</span>
                  </button>
                </div>
              </div>
            </div>
            
            <div v-else class="no-speed-dial">
              <p>No speed dial contacts yet.</p>
              <p class="hint">Search for users above and click ☆ to add them.</p>
            </div>
            
            <!-- Expanded speed dial users (tier 2) dropdown -->
            <div v-if="expandedSpeedDialUsers.length > 0" class="expanded-speed-dial">
              <span class="expanded-toggle-inline">
                <button 
                  class="expanded-toggle-button"
                  @click="showExpandedSpeedDial = !showExpandedSpeedDial"
                  :aria-expanded="showExpandedSpeedDial"
                >
                  <span class="expanded-toggle-text">More ({{ expandedSpeedDialUsers.length }})</span>
                  <span class="expanded-toggle-icon" :class="{ 'expanded': showExpandedSpeedDial }">▼</span>
                </button>
              </span>
              
              <div v-if="showExpandedSpeedDial" class="expanded-speed-dial-list">
                <div 
                  v-for="user in expandedSpeedDialUsers" 
                  :key="user.uid" 
                  class="speed-dial-card expanded-speed-dial-card"
                  :class="{ 'speed-dial-selected': isSpeedDialUserSelected(user) }"
                  @click="toggleSpeedDialUser(user)"
                >
                  <div class="speed-dial-info">
                    <span class="speed-dial-name">{{ user.display_name }}</span>
                    <span class="speed-dial-tag">@{{ user.user_tag }}</span>
                  </div>
                  <div class="speed-dial-controls">
                    <div class="speed-dial-checkbox">
                      <input 
                        type="checkbox" 
                        :checked="isSpeedDialUserSelected(user)"
                        @click.prevent
                      />
                    </div>
                    <button 
                      class="speed-dial-tier-btn"
                      @click.stop="toggleSpeedDialTier(user)"
                      :disabled="speedDialLoading.has(user.uid)"
                      :title="user.tier === 1 ? 'Move to More (tier 2)' : 'Move to Main (tier 1)'"
                    >
                      <span v-if="speedDialLoading.has(user.uid)" class="spinner-tiny"></span>
                      <span v-else>{{ user.tier === 1 ? '↓' : '↑' }}</span>
                    </button>
                    <button 
                      class="speed-dial-remove-btn"
                      @click.stop="removeFromSpeedDial(user)"
                      :disabled="speedDialLoading.has(user.uid)"
                      title="Remove from Speed Dial"
                    >
                      <span v-if="speedDialLoading.has(user.uid)" class="spinner-tiny"></span>
                      <span v-else>×</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- New Recipients Section -->
          <div v-if="isAddMode" class="new-recipients-section">
            <div class="recipients-list">
              <div 
                v-for="(recipient, index) in recipients" 
                :key="recipient.uid || index" 
                class="recipient-tag new-recipient"
                :title="getRecipientTitle({ ...recipient, isNew: true })"
              >
                <div class="recipient-info">
                  <div class="recipient-name-line">
                    <span class="recipient-name">{{ recipient.display_name || recipient.user_tag }}</span>
                    <BotVersionIndicator
                      :is-bot="isBotRecipient(recipient)"
                      :available-versions="getAvailableVersions(recipient)"
                      :version-id="botVersionSelection[recipient.uid]"
                    />
                    <span v-if="recipient.user_tag" class="recipient-tag-name">@{{ recipient.user_tag }}</span>
                  </div>
                  <div class="recipient-metadata">
                    <span class="recipient-timestamp">staged</span>
                  </div>
                </div>
                <div class="recipient-controls">
                  <BotVersionPicker
                    v-if="isBotRecipient(recipient) && getAvailableVersions(recipient).length > 1"
                    :available-versions="getAvailableVersions(recipient)"
                    compact
                    :model-value="botVersionSelection[recipient.uid]"
                    @update:modelValue="(val) => { botVersionSelection[recipient.uid] = val; commitBotVersion(recipient.uid, val); }"
                  />
                  <button 
                    @click.stop="() => toggleRecipientVisibility(index)"
                    class="visibility-toggle-btn"
                    :class="{ 'visible': recipient.public === true, 'invisible': recipient.public !== true }"
                    :title="recipient.public === true ? 'Visible (CC)' : 'Hidden (BCC)'"
                  >
                    <span class="visibility-emoji visible-emoji">👁️</span>
                    <span class="visibility-emoji hidden-emoji">🙈</span>
                    <div class="visibility-slider" :class="{ 'is-visible': recipient.public === true }"></div>
                  </button>

                  <button
                    v-if="allowNotify"
                    @click.stop="() => toggleRecipientNotify(index)"
                    class="notify-toggle-btn"
                    :class="{ 'notify': recipient.notify !== false, 'silent': recipient.notify === false }"
                    :title="recipient.notify !== false ? 'Will notify recipient' : 'Silent add (no notification)'"
                  >
                    <span class="notify-emoji notify-emoji-on">🔔</span>
                    <span class="notify-emoji notify-emoji-off">🔕</span>
                    <div class="notify-slider" :class="{ 'is-notify': recipient.notify !== false }"></div>
                  </button>
                  <button 
                    @click.stop="() => removeRecipient(index, recipient)" 
                    class="remove-recipient-btn"
                  >×</button>
                </div>
              </div>
              
              <div v-if="!recipients || recipients.length === 0" class="no-recipients">
                No new recipients added yet
              </div>
            </div>
          </div>
        </div>
        
        <!-- Non-Add Mode Recipients List -->
        <div v-if="!isAddMode" class="recipients-list">
          <div 
            v-for="(recipient, index) in recipients" 
            :key="recipient.uid || index" 
            class="recipient-tag"
            :class="{
              'original': !recipient.timestamp,
              'added-later': recipient.timestamp
            }"
            :title="getRecipientTitle(recipient)"
          >
                <div class="recipient-info">
                  <div class="recipient-name-line">
                    <span class="recipient-name">{{ recipient.display_name || recipient.user_tag }}</span>
                    <BotVersionIndicator
                      :is-bot="isBotRecipient(recipient)"
                      :available-versions="getAvailableVersions(recipient)"
                      :version-id="botVersionSelection[recipient.uid]"
                    />
                    <span v-if="recipient.user_tag" class="recipient-tag-name">@{{ recipient.user_tag }}</span>
                  </div>
                  <div class="recipient-metadata">
                    <span class="recipient-timestamp">{{ !props.messageId ? 'now' : (recipient.timestamp ? new Date(recipient.timestamp).toLocaleString() : 'creation') }}</span>
                    <span v-if="props.messageId" class="recipient-added-by">Added by: {{ getAddedByText(recipient) }}</span>
                  </div>
                </div>
                <div class="recipient-controls">
                  <BotVersionPicker
                    v-if="isBotRecipient(recipient) && getAvailableVersions(recipient).length > 1"
                    :available-versions="getAvailableVersions(recipient)"
                    compact
                    :model-value="botVersionSelection[recipient.uid]"
                    @update:modelValue="(val) => { botVersionSelection[recipient.uid] = val; commitBotVersion(recipient.uid, val); }"
                  />
                  <button 
                    @click.stop="() => toggleRecipientVisibility(index)"
                    class="visibility-toggle-btn"
                    :class="{ 'visible': recipient.public === true, 'invisible': recipient.public !== true }"
                    :title="recipient.public === true ? 'Visible (CC)' : 'Hidden (BCC)'"
                  >
                    <span class="visibility-emoji visible-emoji">👁️</span>
                    <span class="visibility-emoji hidden-emoji">🙈</span>
                    <div class="visibility-slider" :class="{ 'is-visible': recipient.public === true }"></div>
                  </button>
                  <button
                    v-if="allowNotify"
                    @click.stop="() => toggleRecipientNotify(index)"
                    class="notify-toggle-btn"
                    :class="{ 'notify': recipient.notify !== false, 'silent': recipient.notify === false }"
                    :title="recipient.notify !== false ? 'Will notify recipient' : 'Silent send (no notification)'"
                  >
                <span class="notify-emoji notify-emoji-on">🔔</span>
                <span class="notify-emoji notify-emoji-off">🔕</span>
                <div class="notify-slider" :class="{ 'is-notify': recipient.notify !== false }"></div>
              </button>
              <button 
                v-if="canRemoveRecipient(recipient)"
                @click.stop="() => removeRecipient(index, recipient)" 
                class="remove-recipient-btn"
              >×</button>
            </div>
          </div>
          
          <div v-if="!recipients || recipients.length === 0" class="no-recipients">
            No recipients {{ isPublic ? '(public reply)' : '' }}
          </div>
        </div>
      </div>
      
      <div class="modal-footer">
        <!-- Add mode: Show "Add Recipients" button (disabled if no staged recipients) + "Cancel" button -->
        <div v-if="!isNewMessageMode">
          <div class="descendants-toggle-container">
            <label class="descendants-toggle">
              <input 
                type="checkbox" 
                v-model="addToContextualMessages"
                :disabled="isAddingRecipients"
              />
              <span class="descendants-toggle-text">Add to contextual messages</span>
              <span class="descendants-toggle-hint" title="Also add these recipients to the messages sent with this notification">ⓘ</span>
            </label>
          </div>
          
          <div class="modal-actions">
            <button 
              @click.stop="handleDone" 
              class="add-button" 
              :disabled="isAddingRecipients || !hasNewRecipients"
            >
              <div v-if="isAddingRecipients" class="button-loading">
                <div class="spinner-small"></div>
                <span>Adding...</span>
              </div>
              <span v-else>Add Recipients</span>
            </button>
            <button 
              @click.stop="handleDoneOrCancel" 
              class="cancel-button" 
              :disabled="isAddingRecipients"
            >
              Cancel
            </button>
          </div>
        </div>
        
        <!-- New message mode: Only show "Done" button -->
        <div v-else>
          <div v-if="!usesDraftRecipients" class="descendants-toggle-container">
            <label class="descendants-toggle">
              <input 
                type="checkbox" 
                v-model="storeAddToContextualMessages"
                :disabled="isAddingRecipients"
              />
              <span class="descendants-toggle-text">Add to contextual messages</span>
              <span class="descendants-toggle-hint" title="Also add these recipients to the messages sent with this notification">ⓘ</span>
            </label>
          </div>
          <button 
            @click.stop="handleDoneOrCancel" 
            class="done-button" 
            :disabled="isAddingRecipients"
          >
            Done
          </button>
        </div>
      </div>
    </div>
    
    <!-- Remove recipient confirmation dialog -->
    <div v-if="showRemoveConfirm" class="modal-overlay remove-confirm-overlay" @click.self="handleOverlayClick">
      <div class="remove-confirm-modal">
        <div class="remove-confirm-header">
          <h4>Remove Recipient</h4>
        </div>
        
        <div class="remove-confirm-content">
          <p>Remove <strong>{{ recipientToRemove?.recipient?.display_name || recipientToRemove?.recipient?.user_tag }}</strong> from this message?</p>
          
          <div class="remove-options">
            <button 
              @click="confirmRemoveRecipient(false)"
              class="remove-option-btn remove-single"
              :disabled="isRemovingFromSingle || isRemovingFromDescendants"
              :class="{ 'removing': isRemovingFromSingle }"
            >
              <div v-if="isRemovingFromSingle" class="button-loading">
                <div class="spinner-small"></div>
                <span>Removing...</span>
              </div>
              <span v-else>Remove from this message only</span>
            </button>
            
            <button 
              @click="confirmRemoveRecipient(true)"
              class="remove-option-btn remove-descendants"
              :disabled="isRemovingFromSingle || isRemovingFromDescendants"
              :class="{ 'removing': isRemovingFromDescendants }"
            >
              <div v-if="isRemovingFromDescendants" class="button-loading">
                <div class="spinner-small"></div>
                <span>Removing from all...</span>
              </div>
              <span v-else>Remove from this message and all descendants</span>
            </button>
          </div>
        </div>
        
        <div class="remove-confirm-footer">
          <button 
            @click="cancelRemoveRecipient"
            class="cancel-remove-btn"
            :disabled="isRemovingFromSingle || isRemovingFromDescendants"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, reactive, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useStore } from 'vuex';
import MessageService from '../../services/MessageService.js';
import BotVersionPicker from '../common/BotVersionPicker.vue';
import BotVersionIndicator from '../common/BotVersionIndicator.vue';
import { getAuthorUid, isRecipientPublic, testerFlags } from '../../utils/messageCompat.js';
import { isRecipientNotAllowedError, recipientNotAllowedToast } from '../../utils/error.js';
// SpeedDialService removed - using Vuex store

const props = defineProps({
  isVisible: {
    type: Boolean,
    default: false
  },
  inline: {
    type: Boolean,
    default: false
  },
  isPublic: {
    type: Boolean,
    default: true
  },
  isAddMode: {
    type: Boolean,
    default: false
  },
  existingRecipients: {
    type: Array,
    default: () => []
  },
  messageId: {
    type: [String, Number],
    default: null
  },
  // When set, edits stay on this list. The reply draft is left alone.
  draftRecipients: {
    type: Array,
    default: undefined
  },
  allowNotify: {
    type: Boolean,
    default: true
  }
});

const emit = defineEmits(['close', 'done', 'add-recipients', 'recipient-removed', 'update:draftRecipients']);

// Setup store
const store = useStore();

// Refs
const recipientInput = ref(null);
const newRecipient = ref('');
const searchResults = ref([]);
const isSearching = ref(false);
const hasSearched = ref(false);
const showSearchResults = ref(false);
const isTagValid = ref(null);
const removingRecipientIds = ref(new Set()); // Track which recipients are being removed
const pingingRecipientIds = ref(new Set()); // Track which recipients are being pinged
const pingedSuccessfully = ref(new Set()); // Track which recipients were pinged successfully
const pingedWithError = ref(new Set()); // Track which recipients failed to ping
const isAddingRecipients = ref(false); // Track if we're adding recipients
const addToContextualMessages = ref(true);
const showRemoveConfirm = ref(false); // Track remove confirmation dialog
const recipientToRemove = ref(null); // Track which recipient is being removed
const isRemovingFromSingle = ref(false); // Track if removing from single message
const isRemovingFromDescendants = ref(false); // Track if removing from descendants
let searchTimeout = null;
const isClosing = ref(false); // Quick closing fade-out state
const storeAddToContextualMessages = computed({
  get: () => store.getters['navigation/replyAddToContextualMessages'],
  set: (val) => store.dispatch('navigation/updateReplyAddToContextualMessages', val)
});


// Helper function to deduplicate and reconcile recipient data
const deduplicateRecipients = (recipientEdges, currentUserUid) => {
  if (!recipientEdges || !Array.isArray(recipientEdges)) return [];
  
  // Group edges by recipient UID
  const recipientGroups = {};
  recipientEdges.forEach(recipient => {
    const uid = recipient.uid;
    if (!recipientGroups[uid]) {
      recipientGroups[uid] = [];
    }
    recipientGroups[uid].push(recipient);
  });
  
  // Reconcile each group into a single recipient entry
    return Object.entries(recipientGroups).map(([uid, edges]) => {
      // Get basic user info from first edge
      const firstEdge = edges[0];
      const reconciled = {
        uid: uid,
        display_name: firstEdge.display_name,
        user_tag: firstEdge.user_tag,
        is_bot: !!(firstEdge.is_bot ?? firstEdge.isBot),
        ...testerFlags(firstEdge),
        available_versions: firstEdge.available_versions ?? firstEdge.availableVersions ?? null
      };
    
    // Reconcile added_by: collect all unique adders
    const adders = [...new Set(edges.map(e => e.added_by).filter(Boolean))];
    const addedByTags = [...new Set(edges.map(e => e.added_by_tag).filter(Boolean))];
    reconciled.added_by_list = adders;
    reconciled.added_by_tags = addedByTags;
    reconciled.added_by_display = addedByTags.length > 0 
      ? addedByTags.map(tag => `@${tag}`).join(', ')
      : (adders.length > 0 ? adders.join(', ') : 'Unknown');
    
    // Reconcile timestamp: use most recent non-null timestamp
    const timestamps = edges.map(e => e.timestamp).filter(t => t !== null && t !== undefined);
    reconciled.timestamp = timestamps.length > 0 
      ? timestamps.reduce((latest, current) => {
          return new Date(current) > new Date(latest) ? current : latest;
        })
      : null;
    
    // Reconcile visibility: determine what symbols to show
    const visibleEdges = edges.filter(e => isRecipientPublic(e));
    const hiddenEdges = edges.filter(e => !isRecipientPublic(e));
    
    // Check if current user can see hidden edges (they added them or they are the recipient)
    const canSeeHidden = currentUserUid && (
      hiddenEdges.some(e => e.added_by === currentUserUid) || 
      uid === currentUserUid
    );
    
    reconciled.has_visible = visibleEdges.length > 0;
    reconciled.has_hidden = hiddenEdges.length > 0 && canSeeHidden;
    reconciled.visible = reconciled.has_visible; // For backwards compatibility
    
    // Keep original first edge data for backwards compatibility
    reconciled.added_by = firstEdge.added_by;
    reconciled.added_by_tag = firstEdge.added_by_tag;
    
    return reconciled;
  });
};

// Computed
const usesDraftRecipients = computed(() => Array.isArray(props.draftRecipients));

const modalTitle = computed(() => {
  if (props.isAddMode && props.existingRecipients && props.existingRecipients.length > 0) {
    return 'Add Recipients';
  }
  if (usesDraftRecipients.value) return 'Recipients';
  return 'Recipients (new message)';
});

function replaceDraft(next) {
  emit('update:draftRecipients', next);
}

function addToDraft(recipient) {
  const list = props.draftRecipients || [];
  if (list.some(item => item.uid === recipient.uid)) return;
  replaceDraft([
    ...list,
    {
      ...recipient,
      isNew: true,
      isExisting: false,
      public: isRecipientPublic(recipient, true),
      notify: props.allowNotify
        ? (recipient.notify !== undefined ? recipient.notify : true)
        : false
    }
  ]);
}

function removeDraftAt(index) {
  const list = [...(props.draftRecipients || [])];
  if (index < 0 || index >= list.length) return;
  list.splice(index, 1);
  replaceDraft(list);
}

function patchDraft(index, patch) {
  const list = props.draftRecipients || [];
  if (!list[index]) return;
  replaceDraft(list.map((recipient, i) => (i === index ? { ...recipient, ...patch } : recipient)));
}

function commitAddRecipient(recipient) {
  if (usesDraftRecipients.value) {
    addToDraft(recipient);
    return;
  }
  store.dispatch('navigation/addRecipient', recipient);
}

function commitRemoveRecipient(index) {
  if (usesDraftRecipients.value) {
    removeDraftAt(index);
    return;
  }
  store.dispatch('navigation/removeRecipient', index);
}

function commitToggleVisibility(index) {
  if (usesDraftRecipients.value) {
    const recipient = (props.draftRecipients || [])[index];
    if (!recipient) return;
    patchDraft(index, { public: recipient.public === true ? false : true });
    return;
  }
  store.dispatch('navigation/toggleRecipientVisibility', index);
}

function commitToggleNotify(index) {
  if (usesDraftRecipients.value) {
    const recipient = (props.draftRecipients || [])[index];
    if (!recipient) return;
    patchDraft(index, { notify: recipient.notify !== undefined ? !recipient.notify : false });
    return;
  }
  store.dispatch('navigation/toggleRecipientNotify', index);
}

function commitBotVersion(uid, versionId) {
  if (usesDraftRecipients.value) {
    replaceDraft((props.draftRecipients || []).map(recipient => (
      recipient.uid === uid ? { ...recipient, bot_version_id: versionId } : recipient
    )));
    return;
  }
  store.dispatch('navigation/setRecipientBotVersion', { uid, versionId });
}

function commitClearRecipients() {
  if (usesDraftRecipients.value) {
    replaceDraft([]);
    return;
  }
  return store.dispatch('navigation/clearRecipients');
}

const recipients = computed(() => {
  if (usesDraftRecipients.value) return props.draftRecipients;
  if (props.isAddMode) {
    // In add mode, show only the staged recipients for adding to existing message
    return store.getters['navigation/addModeRecipients'];
  }
  // In new message mode, show the recipients for the new message draft
  return store.getters['navigation/replyRecipients'];
});

// Computed property for deduplicated existing recipients
const deduplicatedExistingRecipients = computed(() => {
  if (!props.isAddMode || !props.existingRecipients) return [];
  
  const deduplicated = deduplicateRecipients(props.existingRecipients, currentUser.value?.uid);
  
  return deduplicated;
});

// New computed property for unified display in add mode
const allRecipientsUnified = computed(() => {
  if (!props.isAddMode) return recipients.value;
  
  // In add mode, combine existing recipients with staged ones
  const existing = props.existingRecipients || [];
  const staged = store.getters['navigation/addModeRecipients'] || [];
  
  // Create a map to avoid duplicates (by uid)
  const recipientMap = new Map();
  
  // Add existing recipients first
  existing.forEach(recipient => {
    if (recipient.uid) {
      recipientMap.set(recipient.uid, { ...recipient, isExisting: true });
    }
  });
  
  // Add staged recipients, marking them as new
  staged.forEach(recipient => {
    if (recipient.uid) {
      recipientMap.set(recipient.uid, { ...recipient, isExisting: false, isNew: true });
    }
  });
  
  return Array.from(recipientMap.values());
});

const canAddRecipient = computed(() => {
  return newRecipient.value.trim() !== '' && isTagValid.value;
});

const currentUser = computed(() => store.getters['auth/user']);

// Add new computed property to check if user is a guest
const isGuestUser = computed(() => {
  return !currentUser.value;
});

const currentMessage = computed(() => {
  if (!props.messageId) return null;
  return store.getters['messages/getMessage'](props.messageId);
});

// UI-only bot version selection state.
// Keys are recipient.uid.
const botVersionSelection = reactive({});

const getSelectedBotVersionId = (recipient) => {
  const uid = recipient?.uid;
  if (!uid) return null;

  // If the user interacted with the dropdown, respect even an explicit null
  // (which represents "Default" / unspecified).
  const hasSelection = Object.prototype.hasOwnProperty.call(botVersionSelection, uid);
  if (hasSelection) return botVersionSelection[uid];

  return recipient.bot_version_id ?? recipient.botVersionId ?? null;
};

const isBotRecipient = (recipient) => !!(recipient?.is_bot ?? recipient?.isBot);

const getAvailableVersions = (recipient) => {
  const v = recipient?.available_versions ?? recipient?.availableVersions;
  return Array.isArray(v) ? v : [];
};

const getDefaultVersionId = (availableVersions) => {
  if (!Array.isArray(availableVersions) || availableVersions.length === 0) return null;
  const def = availableVersions.find(v => v && v.default === true);
  return def?.id || availableVersions[0]?.id || null;
};

watch(
  recipients,
  (list) => {
    const uidsInList = new Set((list || []).map(r => r?.uid).filter(Boolean));

    // Drop selections for recipients no longer shown.
    for (const key of Object.keys(botVersionSelection)) {
      if (!uidsInList.has(key)) delete botVersionSelection[key];
    }

    (list || []).forEach((recipient) => {
      if (!recipient?.uid) return;
      if (!isBotRecipient(recipient)) return;

      const availableVersions = getAvailableVersions(recipient);
      if (!availableVersions.length) return;

      // Default (leftmost option) means "unspecified", which should let the backend/bots fall back.
      if (!(recipient.uid in botVersionSelection)) {
        botVersionSelection[recipient.uid] = null;
        commitBotVersion(recipient.uid, null);
      }
    });

  },
  { immediate: true }
);

// Determine if we're actually adding to an existing message or just managing staged recipients
const isActuallyAddingToExisting = computed(() => {
  return props.isAddMode && props.existingRecipients && props.existingRecipients.length > 0;
});

// New computed to distinguish between new message drafts vs existing message additions
const isNewMessageMode = computed(() => {
  // New message mode is when we're not in add mode
  // ReplyBox opens with isAddMode: false (new message mode)
  // MessageNode opens with isAddMode: true (add mode)
  const result = !props.isAddMode;
  return result;
});

const canRemoveRecipient = computed(() => {
  return (recipient) => {
    if (!currentUser.value) return false;
    
    // In add mode, check if it's a staged recipient or existing one
    if (props.isAddMode) {
      // If it's a staged recipient being added, always allow removal
      if (recipient.isNew) {
        return true;
      }
      // If it's an existing recipient, use existing logic
      return canRemoveExistingRecipient.value(recipient);
    }
    
    // In new message mode, ALL recipients are staged by current user, so always allow removal
    return true;
  };
});

const canRemoveExistingRecipient = computed(() => {
  return (recipient) => {
    if (!currentUser.value) return false;
    
    const currentUserUid = currentUser.value.uid;
    
    // For deduplicated recipients, check if current user has any removable edges
    // Either they added the recipient themselves, or they're the message author for original recipients
    const hasRemovableEdge = recipient.added_by_list && recipient.added_by_list.includes(currentUserUid);
    const isMessageAuthor = currentMessage.value && getAuthorUid(currentMessage.value) === currentUserUid;
    const hasOriginalRecipient = recipient.timestamp === null; // Has original recipient edge
    
    return hasRemovableEdge || (isMessageAuthor && hasOriginalRecipient);
  };
});

// New computed property to check if there are new recipients staged
const hasNewRecipients = computed(() => {
  const newRecipients = usesDraftRecipients.value
    ? (props.draftRecipients || [])
    : (props.isAddMode
      ? store.getters['navigation/addModeRecipients']
      : store.getters['navigation/replyRecipients']);
  return newRecipients.length > 0;
});

// Computed property to check if any removal operation is in progress
const isAnyRemovalInProgress = computed(() => {
  return isRemovingFromSingle.value || isRemovingFromDescendants.value;
});

// Methods
const getRecipientTitle = (recipient) => {
  // In new message mode, all recipients are staged (no "original" recipients yet)
  if (isNewMessageMode.value) {
    return 'Staged recipient for new message';
  }
  
  // In add mode, distinguish between new and existing recipients
  if (recipient.isNew) {
    return 'New recipient being added';
  } else if (recipient.isExisting) {
    // For deduplicated existing recipients, show combined info
    const parts = [];
    if (!recipient.timestamp) {
      parts.push('Original recipient (added when message was created)');
    } else {
      parts.push('Added after message creation');
    }
    
    if (recipient.added_by_list && recipient.added_by_list.length > 1) {
      parts.push(`Added by ${recipient.added_by_list.length} different users`);
    }
    
    return parts.join(' • ');
  } else if (!recipient.timestamp) {
    return 'Original recipient (added when message was created)';
  } else {
    return 'Added after message creation';
  }
};

// New method to get the added_by display text
const getAddedByText = (recipient) => {
  if (!recipient.added_by) {
    return 'Message author';
  }
  
  // Try to find the user who added this recipient
  const currentUser = store.getters['auth/user'];
  if (currentUser && recipient.added_by === currentUser.uid) {
    return 'You';
  }
  
  // Use the resolved user tag from backend if available
  if (recipient.added_by_tag) {
    return `@${recipient.added_by_tag}`;
  }
  
  // Fallback to UID if user tag is not available
  return `User ${recipient.added_by}`;
};

// Method to get visibility tooltip text
const getVisibilityTitle = (recipient) => {
  const parts = [];
  
  if (recipient.has_visible && recipient.has_hidden) {
    parts.push('Mixed visibility: Some additions are visible (CC), others are hidden (BCC)');
  } else if (recipient.has_visible) {
    parts.push('Visible (CC)');
  } else if (recipient.has_hidden) {
    parts.push('Hidden (BCC) - visible to you');
  }
  
  return parts.join('. ');
};

const closeModal = () => {
  console.log('[RecipientsModal] closeModal called');
  clearSearch();
  // Reset any loading states
  isAddingRecipients.value = false;
  isRemovingFromSingle.value = false;
  isRemovingFromDescendants.value = false;
  showRemoveConfirm.value = false;
  recipientToRemove.value = null;
  emit('close');
};

// Trigger a brief fade-out before closing
const closeWithFade = () => {
  isClosing.value = true;
  setTimeout(() => {
    isClosing.value = false;
    closeModal();
  }, 150);
};

const handleDone = async () => {
  console.log('[RecipientsModal] handleDone called');
  console.log('[RecipientsModal] Current recipients:', recipients.value);
  console.log('[RecipientsModal] Add to contextual messages:', addToContextualMessages.value);
  
  // Set loading state
  isAddingRecipients.value = true;
  
  try {
    // Emit staged recipients (including each card's notify flag) and the ancestor flag.
    const recipientsToAdd = [...recipients.value];
    emit('add-recipients', recipientsToAdd, addToContextualMessages.value);
    
    // Note: The parent component should call onAddRecipientsComplete() when done
    // The loading state will be cleared by the parent via that method
    
  } catch (error) {
    console.error('[RecipientsModal] Error adding recipients:', error);
    // Show user-friendly error message via global notification
    store.commit('ui/SET_ERROR', { code: 'recipients_add_failed', message: 'Failed to add recipients. Please try again.' });
    // Reset loading state on error
    isAddingRecipients.value = false;
  }
};

const handleDoneOrCancel = () => {
  console.log('[RecipientsModal] handleDoneOrCancel called');
  
  // Only clear recipients if in add mode (not new message mode)
  if (!isNewMessageMode.value && props.isAddMode) {
    // Clear any staged recipients
    commitClearRecipients();
  }
  
  closeModal();
};

// Methods that parent component can call to signal completion
const onAddRecipientsComplete = async () => {
  console.log('[RecipientsModal] onAddRecipientsComplete called');
  console.log('[RecipientsModal] Current existing recipients at completion:', {
    count: props.existingRecipients?.length || 0,
    recipients: props.existingRecipients
  });
  
  try {
    // Clear the new recipients list after successful addition
    await commitClearRecipients();
    console.log('[RecipientsModal] Add operation complete - modal stays open');
    
    // Force a re-check of existing recipients
    console.log('[RecipientsModal] Existing recipients after clearing staged:', {
      count: props.existingRecipients?.length || 0,
      recipients: props.existingRecipients
    });
    // Brief success flash before closing
    isAddingRecipients.value = false;
    const doneButton = document.querySelector('.add-button');
    if (doneButton) {
      doneButton.classList.add('success');
      setTimeout(() => {
        doneButton.classList.remove('success');
        // Close with quick fade-out after success
        closeWithFade();
      }, 300);
    } else {
      closeWithFade();
    }
  } catch (error) {
    console.error('[RecipientsModal] Error clearing recipients:', error);
  } finally {
    // Reset loading state
    isAddingRecipients.value = false;
  }
};

const onAddRecipientsError = (error) => {
  console.error('[RecipientsModal] onAddRecipientsError called:', error);
  if (isRecipientNotAllowedError(error)) {
    store.commit('ui/SET_ERROR', recipientNotAllowedToast('add'));
    isAddingRecipients.value = false;
    return;
  }
  // Show user-friendly error message
  const errorMessage = error?.message || 'Failed to add recipients. Please try again.';
  store.commit('ui/SET_ERROR', { code: 'recipients_add_failed', message: errorMessage });
  // Reset loading state
  isAddingRecipients.value = false;
};

// Expose methods for parent component to call
defineExpose({
  onAddRecipientsComplete,
  onAddRecipientsError
});

// Debounce function for search
const searchUsers = (event) => {
  // Don't search if modal isn't visible (or inline panel)
  if (!props.isVisible && !props.inline) {
    return;
  }
  
  clearTimeout(searchTimeout);
  const query = event.target.value.trim();
  
  // Clear previous search state
  isSearching.value = query.length >= 1;
  
  if (query.length < 1) {
    isTagValid.value = null;
    searchResults.value = [];
    showSearchResults.value = false;
    return;
  }
  
  // Set up debounce
  searchTimeout = setTimeout(async () => {
    try {
      isSearching.value = true;
      hasSearched.value = true;
      
      // Call API to search users
      const results = await store.dispatch('auth/searchUsers', query);
      
      if (!results) {
        searchResults.value = [];
        showSearchResults.value = false;
      } else if (!Array.isArray(results)) {
        searchResults.value = [];
        showSearchResults.value = false;
      } else {
        searchResults.value = results;
        
        // Only show dropdown if we have actual results
        showSearchResults.value = results.length > 0;
      }
      
      // Update validation state based on search results
      isTagValid.value = results && results.length > 0;
      
      isSearching.value = false;
    } catch (error) {
      console.error('Error searching users:', error);
      isTagValid.value = false;
      searchResults.value = [];
      isSearching.value = false;
    }
  }, 300); // 300ms debounce
};

const clearSearch = () => {
  newRecipient.value = '';
  isTagValid.value = null;
  searchResults.value = [];
  isSearching.value = false;
  hasSearched.value = false;
  showSearchResults.value = false;
};

const selectSearchResult = (user) => {
  console.log('[RecipientsModal] selectSearchResult called with user:', user);
  
  if (user && user.user_tag) {
    // Use the full user object
    isTagValid.value = true;
    
      const recipientToAdd = {
      uid: user.uid,
      display_name: user.display_name,
      user_tag: user.user_tag,
      is_bot: !!(user.is_bot ?? user.isBot),
      ...testerFlags(user),
      available_versions: user.available_versions ?? user.availableVersions ?? null,
      public: true, // Default to visible (CC)
      visible: true
    };
    
    console.log('[RecipientsModal] Adding recipient to store:', recipientToAdd);
    
    // Add the recipient right away with default visibility
    commitAddRecipient(recipientToAdd);
    
    // Clear the input
    newRecipient.value = '';
  }
  
  // Clean up search state
  searchResults.value = [];
  isSearching.value = false;
  hasSearched.value = false;
  showSearchResults.value = false;
};

const addRecipient = async () => {
  const tag = newRecipient.value.trim();
  
  if (!tag) return;
  
  // Only allow adding recipients from search results
  if (searchResults.value.length > 0) {
    selectSearchResult(searchResults.value[0]);
    return;
  }
  
  // If no search results, show that the tag is invalid
  isTagValid.value = false;
};

const removeRecipient = async (index, recipient) => {
  console.log('[RecipientsModal] removeRecipient called with:', {
    index,
    recipient,
    'props.messageId': props.messageId,
    'props.isAddMode': props.isAddMode,
    'recipient.isNew': recipient.isNew,
    'recipient.isExisting': recipient.isExisting
  });
  
  try {
    // For staged recipients in new message mode
    if (!props.messageId) {
      console.log('[RecipientsModal] ✅ PATH: Removing staged recipient in new message mode');
      // Simply remove from navigation store
      commitRemoveRecipient(index);
      return;
    }

    // For staged recipients in add mode
    if (props.isAddMode && recipient.isNew) {
      console.log('[RecipientsModal] ✅ PATH: Removing staged recipient in add mode');
      // Remove from navigation store - the action will handle add mode vs new message mode
      const addModeRecipients = store.getters['navigation/addModeRecipients'];
      const newIndex = addModeRecipients.findIndex(r => r.uid === recipient.uid);
      console.log('[RecipientsModal] Found staged recipient at index:', newIndex, 'in addModeRecipients');
      if (newIndex !== -1) {
        commitRemoveRecipient(newIndex);
      }
      return;
    }

    // For existing recipients, use the API removal logic
    console.log('[RecipientsModal] ❌ PATH: Removing existing recipient via API - THIS SHOULD NOT HAPPEN FOR STAGED RECIPIENTS!');
    await removeExistingRecipient(index, recipient);
  } catch (error) {
    console.error('Error removing recipient:', error);
    
    // Show user-friendly error message
    const errorMessage = error.response?.data?.detail || 'Failed to remove recipient';
    store.commit('ui/SET_ERROR', { code: 'recipient_remove_failed', message: errorMessage });
  }
};

const removeExistingRecipient = async (index, recipient) => {
  if (!props.messageId || !recipient.uid) {
    console.error('Cannot remove existing recipient: missing messageId or recipient uid');
    return;
  }
  
  // Store recipient to remove and show confirmation dialog
  recipientToRemove.value = { index, recipient };
  showRemoveConfirm.value = true;
};

const confirmRemoveRecipient = async (propagateToDescendants) => {
  const { index, recipient } = recipientToRemove.value;
  
  // Set specific loading states
  removingRecipientIds.value.add(recipient.uid);
  if (propagateToDescendants) {
    isRemovingFromDescendants.value = true;
  } else {
    isRemovingFromSingle.value = true;
  }
  
  try {
    console.log('[RecipientsModal] Removing recipient with propagation:', propagateToDescendants);
    
    // Call API to remove recipient from the actual message
    await MessageService.removeRecipientFromMessage(props.messageId, recipient.uid, propagateToDescendants);
    
    // Refresh the message data to get updated recipients list
    await store.dispatch('messages/loadMessageRadius', { 
      messageId: props.messageId, 
      radius: 1 
    });
    
    // Also remove from the navigation store if it exists there
    // This ensures the display updates immediately
    const currentRecipients = store.getters['navigation/replyRecipients'];
    const recipientIndex = currentRecipients.findIndex(r => r.uid === recipient.uid);
    if (recipientIndex !== -1) {
      commitRemoveRecipient(recipientIndex);
    }
    
    // Emit update event to parent to refresh existing recipients display
    emit('recipient-removed', recipient.uid);
    
  } catch (error) {
    console.error('Error removing existing recipient:', error);
    
    // Show user-friendly error message
    const errorMessage = error.response?.data?.detail || 'Failed to remove recipient';
    store.commit('ui/SET_ERROR', { code: 'recipient_remove_failed', message: errorMessage });
  } finally {
    // Reset loading states
    removingRecipientIds.value.delete(recipient.uid);
    isRemovingFromSingle.value = false;
    isRemovingFromDescendants.value = false;
    // Close confirmation dialog
    showRemoveConfirm.value = false;
    recipientToRemove.value = null;
  }
};

const cancelRemoveRecipient = () => {
  // Reset loading states
  isRemovingFromSingle.value = false;
  isRemovingFromDescendants.value = false;
  showRemoveConfirm.value = false;
  recipientToRemove.value = null;
};

const pingRecipient = async (recipient) => {
  if (!props.messageId || !recipient.uid) {
    console.error('Cannot ping recipient: missing messageId or recipient uid');
    return;
  }
  
  // Clear any previous success/error states
  pingedSuccessfully.value.delete(recipient.uid);
  pingedWithError.value.delete(recipient.uid);
  
  // Add to pinging set
  pingingRecipientIds.value.add(recipient.uid);
  
  try {
    console.log('[RecipientsModal] Pinging recipient:', recipient);
    
    // Use the new explicit ping endpoint
    // This triggers a 'ping' notification instead of 'added'
    const user_tag = recipient.user_tag ?? recipient.userTag;
    const uid = recipient.uid;
    const bot_version_id = getSelectedBotVersionId(recipient);

    const recipientsToPing = [
      bot_version_id && user_tag
        ? { user_tag, uid, bot_version_id }
        : (user_tag || uid)
    ];

    console.log('[RecipientsModal] ping recipients payload (preserve bot_version_id)', recipientsToPing);
    
    // Resolve context (ancestors) for the bot
    let context = null;
    try {
      const entries = store.getters['messages/notificationContext'](props.messageId);
      if (entries && entries.length > 0) {
        context = entries;
      }
    } catch (contextError) {
      console.warn('[RecipientsModal] Failed to resolve context for ping:', contextError);
    }

    await MessageService.pingMessage(
      props.messageId,
      recipientsToPing,
      context
    );
    
    // Refresh the message data to reflect any changes
    await store.dispatch('messages/loadMessageRadius', { 
      messageId: props.messageId, 
      radius: 1 
    });
    
    // Emit update event to parent to refresh existing recipients display
    emit('recipient-removed', recipient.uid); // Reuse this event to trigger refresh
    
    // Show success indicator
    pingedSuccessfully.value.add(recipient.uid);
    setTimeout(() => {
      pingedSuccessfully.value.delete(recipient.uid);
    }, 2000); // Clear success indicator after 2 seconds
    
  } catch (error) {
    console.error('Error pinging recipient:', error);
    
    // Show user-friendly error message
    const errorMessage = error.response?.data?.detail || 'Failed to ping recipient';
    store.commit('ui/SET_ERROR', { code: 'recipient_ping_failed', message: errorMessage });
    
    // Show error indicator
    pingedWithError.value.add(recipient.uid);
    setTimeout(() => {
      pingedWithError.value.delete(recipient.uid);
    }, 2000); // Clear error indicator after 2 seconds
    
  } finally {
    // Remove from pinging set
    pingingRecipientIds.value.delete(recipient.uid);
  }
};

const handleOverlayClick = () => {
  // Only allow closing if no removal is in progress
  if (!isAnyRemovalInProgress.value) {
    cancelRemoveRecipient();
  }
};

const toggleRecipientVisibility = (index) => {
  // Since we're now iterating directly over the navigation store recipients,
  // we can pass the index directly
  commitToggleVisibility(index);
};

const toggleRecipientNotify = (index) => {
  // Toggle notify preference for staged recipient in add mode
  commitToggleNotify(index);
};

// Speed dial state and methods
const speedDialUsers = computed(() => store.getters['speedDial/users']);
const mainSpeedDialUsers = computed(() => store.getters['speedDial/mainUsers']);
const expandedSpeedDialUsers = computed(() => store.getters['speedDial/expandedUsers']);
const showExpandedSpeedDial = ref(false);
const speedDialLoading = ref(new Set()); // Track loading state for individual users

const isSpeedDialUserSelected = (user) => {
  return recipients.value.some(recipient => recipient.uid === user.uid);
};

const toggleSpeedDialUser = (user) => {
  if (isSpeedDialUserSelected(user)) {
    const index = recipients.value.findIndex(recipient => recipient.uid === user.uid);
    if (index !== -1) {
      commitRemoveRecipient(index);
    }
  } else {
    const managedUsers = store.getters['auth/managedUsers'] || [];
    const managedMatch = managedUsers.find(mu => {
      const id = mu?.uid || mu?.id || mu?._key;
      return id && id === user.uid;
    });
    const isBot = !!(user.is_bot ?? user.isBot ?? managedMatch?.is_bot ?? managedMatch?.isBot);

    commitAddRecipient({
      uid: user.uid,
      display_name: user.display_name,
      user_tag: user.user_tag,
      // Speed dial users may include bot fields; if not, the UI will fall back to Default.
      is_bot: isBot,
      ...testerFlags(user),
      available_versions: user.available_versions ?? user.availableVersions ?? managedMatch?.available_versions ?? managedMatch?.availableVersions ?? null,
      public: true,
      visible: true
    });
  }
};

// Check if a user is in speed dial
const isInSpeedDial = (uid) => {
  return store.getters['speedDial/isInSpeedDial'](uid);
};

// Add a user to speed dial
const addToSpeedDial = async (user) => {
  if (!user?.uid) return;
  
  speedDialLoading.value.add(user.uid);
  try {
    await store.dispatch('speedDial/addToSpeedDial', { uid: user.uid });
  } catch (err) {
    console.error('[RecipientsModal] Failed to add to speed dial:', err);
    store.commit('ui/SET_ERROR', { 
      code: 'speed_dial_add_failed', 
      message: err?.response?.data?.detail || 'Failed to add to speed dial'
    });
  } finally {
    speedDialLoading.value.delete(user.uid);
  }
};

// Remove a user from speed dial
const removeFromSpeedDial = async (user) => {
  if (!user?.uid) return;
  
  speedDialLoading.value.add(user.uid);
  try {
    await store.dispatch('speedDial/removeFromSpeedDial', user.uid);
  } catch (err) {
    console.error('[RecipientsModal] Failed to remove from speed dial:', err);
    store.commit('ui/SET_ERROR', { 
      code: 'speed_dial_remove_failed', 
      message: err?.response?.data?.detail || 'Failed to remove from speed dial'
    });
  } finally {
    speedDialLoading.value.delete(user.uid);
  }
};

// Toggle tier for a speed dial user (1 ↔ 2)
const toggleSpeedDialTier = async (user) => {
  if (!user?.uid) return;
  
  const newTier = user.tier === 1 ? 2 : 1;
  speedDialLoading.value.add(user.uid);
  try {
    await store.dispatch('speedDial/updateTier', { uid: user.uid, tier: newTier });
  } catch (err) {
    console.error('[RecipientsModal] Failed to update tier:', err);
    store.commit('ui/SET_ERROR', { 
      code: 'speed_dial_tier_failed', 
      message: err?.response?.data?.detail || 'Failed to update tier'
    });
  } finally {
    speedDialLoading.value.delete(user.uid);
  }
};

// Handle clicks outside search results
const handleClickOutside = (event) => {
  const searchResults = document.querySelector('.search-results-list');
  if (showSearchResults.value &&
      searchResults &&
      !searchResults.contains(event.target) &&
      !recipientInput.value?.contains(event.target)) {
    showSearchResults.value = false;
  }
};

// Auto-focus input when modal opens - DISABLED to prevent mobile keyboard
// watch(() => props.isVisible, (newVal) => {
//   if (newVal) {
//     nextTick(() => {
//       if (recipientInput.value) {
//         recipientInput.value.focus();
//       }
//     });
//   }
// });

// Lifecycle hooks
onMounted(async () => {
  document.addEventListener('click', handleClickOutside);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', handleClickOutside);
  clearTimeout(searchTimeout);
});

</script>

<style scoped>
/* Inline panel (no overlay, for embedding in New Thread view) */
.recipients-inline-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.recipients-inline-panel .recipient-modal {
  height: 100%;
  min-height: 200px;
  max-height: 50vh;
}

/* Modal overlay */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.7);
  display: flex;
  justify-content: center;
  align-items: center;
  /* Keep below LoginModal to prevent blocking sign-in interactions */
  z-index: calc(var(--z-index-modal) - 2);
  padding: 20px;
}

.modal-overlay.closing {
  animation: quick-fade-out 150ms ease forwards;
}

/* Recipient modal */
.recipient-modal {
  background-color: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: 0;
  min-width: 400px;
  max-width: 600px;
  width: 100%;
  height: 75vh;
  max-height: 75vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.4);
}

/* Modal header */
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.modal-header h3 {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
  color: var(--color-text);
}

.close-button {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 24px;
  cursor: pointer;
  padding: 4px;
  line-height: 1;
  transition: color 0.2s ease;
}

.close-button:hover {
  color: var(--color-error);
}

/* Modal content */
.modal-content {
  padding: 20px 24px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.modal-description {
  margin: 0 0 16px 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  line-height: 1.4;
}

.section-header {
  margin: 0 0 8px 0;
  color: var(--color-text-tertiary, #666);
  font-size: var(--font-size-sm);
  font-weight: 400;
  line-height: 1.4;
  text-align: left;
  opacity: 0.8;
}

/* Existing recipients section */
.existing-recipients {
  margin-bottom: 10px;
}

/* Recipient input container */
.recipient-input-container {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}

.input-wrapper {
  flex: 1;
  position: relative;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-input-bg, var(--color-surface));
  transition: all 0.2s ease;
}

.input-wrapper:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px rgba(var(--color-primary-rgb, 79, 140, 255), 0.2);
}

.input-wrapper.valid {
  border-color: var(--color-success);
}

.input-wrapper.invalid {
  border-color: var(--color-error);
}

.input-wrapper.searching {
  border-color: var(--color-primary);
}

.recipient-input {
  width: 100%;
  padding: 12px 40px 12px 12px;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  outline: none;
}

.recipient-input::placeholder {
  color: var(--color-text-secondary);
}

/* Input indicators */
.search-indicator,
.valid-indicator,
.invalid-indicator {
  position: absolute;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
}

.valid-indicator {
  color: var(--color-success);
  font-weight: bold;
}

.invalid-indicator {
  color: var(--color-error);
  font-weight: bold;
}

.spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--color-border);
  border-top: 2px solid var(--color-primary);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

@keyframes quick-fade-out {
  0% { opacity: 1; }
  100% { opacity: 0; }
}

.spinner-small {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(220, 38, 38, 0.2);
  border-top: 2px solid var(--color-error);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

/* Add recipient button */
.add-recipient-btn {
  padding: 12px 16px;
  background-color: var(--color-primary);
  color: var(--color-text-inverse);
  border: none;
  border-radius: var(--radius-md);
  font-weight: 500;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.2s ease;
  flex-shrink: 0;
}

.add-recipient-btn:hover:not(:disabled) {
  background-color: var(--color-primary-dark);
  transform: translateY(-1px);
}

.add-recipient-btn:disabled {
  background-color: var(--color-border);
  color: var(--color-text-secondary);
  cursor: not-allowed;
  transform: none;
}

/* Search results */
.search-results-container {
  position: relative;
  margin-bottom: 16px;
}

.search-results-list {
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  max-height: 200px;
  overflow-y: auto;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.search-result-item {
  padding: 12px 16px;
  cursor: pointer;
  border-bottom: 1px solid var(--color-border);
  transition: background-color 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.search-result-item:last-child {
  border-bottom: none;
}

.search-result-item:hover {
  background-color: var(--color-hover-overlay);
}

.search-result-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.speed-dial-toggle-btn {
  background: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 16px;
  color: var(--color-text-secondary);
  transition: all 0.2s ease;
  flex-shrink: 0;
}

.speed-dial-toggle-btn:hover:not(:disabled) {
  background-color: var(--color-hover-overlay);
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.speed-dial-toggle-btn.in-speed-dial {
  color: var(--color-warning, #f59e0b);
  border-color: var(--color-warning, #f59e0b);
}

.speed-dial-toggle-btn.in-speed-dial:hover:not(:disabled) {
  background-color: rgba(245, 158, 11, 0.1);
}

.speed-dial-toggle-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.spinner-tiny {
  width: 12px;
  height: 12px;
  border: 2px solid var(--color-border);
  border-top: 2px solid var(--color-primary);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

.search-result-name {
  font-weight: 500;
  color: var(--color-text);
  font-size: var(--font-size-sm);
}

.search-result-tag {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
}

.no-search-results {
  padding: 16px;
  text-align: center;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  font-style: italic;
}

/* Recipients list */
.recipients-list {
  min-height: 60px;
}

.recipients-list.read-only .recipient-tag {
  background-color: var(--color-surface-light, var(--color-surface));
  border: 1px solid var(--color-border);
}

.recipient-tag {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  margin-bottom: 8px;
  transition: all 0.2s ease;
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.05));
  border: 1px solid var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.2));
}

.recipient-tag.original {
  background-color: var(--color-surface-light, var(--color-surface));
  border: 2px solid var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.3));
}

.recipient-tag.original {
  background-color: var(--color-surface-light, var(--color-surface));
  border: 2px solid var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.3));
}

.recipient-tag.existing {
  opacity: 0.8;
}

.recipient-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.recipient-name-line {
  display: flex;
  align-items: baseline;
  gap: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recipient-name {
  font-weight: 500;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.recipient-tag-name {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  white-space: nowrap;
  flex-shrink: 0;
}

.recipient-metadata {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 2px;
}

.recipient-timestamp {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recipient-added-by {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  font-style: italic;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recipient-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  margin-left: auto;
  justify-content: flex-end;
}

.visibility-toggle-btn {
  position: relative;
  background: var(--color-primary-light);
  border: 1px solid var(--color-border);
  cursor: pointer;
  padding: 0;
  border-radius: 12px;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  width: 56px;
  height: 24px;
  overflow: hidden;
}

.visibility-toggle-btn:hover {
  border-color: var(--color-border-hover);
  background-color: var(--color-hover-overlay);
}

.visibility-emoji {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  font-size: 14px;
  transition: opacity 0.2s ease;
}

.visible-emoji {
  left: 2px;
  opacity: 0.4;
}

.hidden-emoji {
  right: 2px;
  opacity: 0.1;
}

.visibility-slider {
  position: absolute;
  width: 20px;
  height: 20px;
  background-color: var(--color-primary-rgb);
  border-radius: 10px;
  transition: transform 0.2s ease;
  left: 2px;
  transform: translateX(0);
}

.visibility-slider.is-visible {
  transform: translateX(32px);
}

.visibility-toggle-btn.visible .visible-emoji {
  opacity: 1;
}

.visibility-toggle-btn.invisible .hidden-emoji {
  opacity: 1;
}

.notify-toggle-btn {
  position: relative;
  background: var(--color-primary-light);
  border: 1px solid var(--color-border);
  cursor: pointer;
  padding: 0;
  border-radius: 12px;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  width: 56px;
  height: 24px;
  overflow: hidden;
  margin-left: 6px;
}

.notify-toggle-btn:hover {
  border-color: var(--color-border-hover);
  background-color: var(--color-hover-overlay);
}

.notify-emoji {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  font-size: 14px;
  transition: opacity 0.2s ease;
}

.notify-emoji-on {
  left: 2px;
  opacity: 0.4;
}

.notify-emoji-off {
  right: 2px;
  opacity: 0.1;
}

.notify-slider {
  position: absolute;
  width: 20px;
  height: 20px;
  background-color: var(--color-primary-rgb);
  border-radius: 10px;
  transition: transform 0.2s ease;
  left: 2px;
  transform: translateX(0);
}

.notify-slider.is-notify {
  transform: translateX(32px);
}

.notify-toggle-btn.notify .notify-emoji-on {
  opacity: 1;
}

.notify-toggle-btn.silent .notify-emoji-off {
  opacity: 1;
}

.visibility-indicators {
  display: flex;
  gap: 2px;
  align-items: center;
}

.visibility-indicator {
  font-size: 16px;
  opacity: 0.7;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 28px;
  cursor: default;
}

.visibility-indicator.visible {
  opacity: 0.8;
}

.visibility-indicator.hidden {
  opacity: 0.6;
}

.ping-recipient-btn {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 16px;
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  line-height: 1;
}

.ping-recipient-btn:hover:not(:disabled) {
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.1));
}

.ping-recipient-btn:disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.ping-recipient-btn.pinging {
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.1));
}

.ping-recipient-btn.success {
  background-color: var(--color-success-light, rgba(34, 197, 94, 0.1));
  color: var(--color-success, #22c55e);
}

.ping-recipient-btn.success:hover:not(:disabled) {
  background-color: var(--color-success-light, rgba(34, 197, 94, 0.15));
}

.ping-recipient-btn.error {
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.1));
  color: var(--color-error, #dc2626);
}

.ping-recipient-btn.error:hover:not(:disabled) {
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.15));
}

.success-indicator {
  color: var(--color-success, #22c55e);
  font-weight: bold;
  font-size: 14px;
}

.error-indicator {
  color: var(--color-error, #dc2626);
  font-weight: bold;
  font-size: 14px;
}

.remove-recipient-btn {
  background: none;
  border: none;
  color: var(--color-error);
  font-size: 18px;
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  font-weight: bold;
  line-height: 1;
}

.remove-recipient-btn:hover:not(:disabled) {
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.1));
}

.remove-recipient-btn:disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.remove-recipient-btn.removing {
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.1));
}

.no-recipients {
  text-align: center;
  color: var(--color-text-secondary);
  font-style: italic;
  padding: 20px;
  font-size: var(--font-size-sm);
}

/* Section styling */
.existing-recipients-section,
.new-recipients-section {
  margin-bottom: 0;
}

.existing-recipients-section {
  background-color: var(--color-background-light);
  border-radius: var(--radius-md);
  padding: 8px;
}

.search-and-add-section {
  padding: 8px;
}

.new-recipients-section {
  margin-top: 20px;
}

   /* New recipient styling */
   .recipient-tag.new-recipient {
     background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.05));
     border: 1px solid var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.2));
   }

   .recipient-tag.new-recipient .bot-version-picker {
     max-width: 120px !important;
     flex: 0 0 auto;
   }


  .recipient-tag.existing-recipient,
.recipient-tag.new-recipient {
  opacity: 0.7;
}

/* Add styles for guest message */
.guest-message {
  text-align: center;
  color: var(--color-text-secondary);
  font-style: italic;
  padding: 12px;
  background-color: var(--color-surface-light);
  border-radius: var(--radius-md);
  margin-bottom: 16px;
  font-size: var(--font-size-sm);
}

/* Modal footer */
.modal-footer {
  padding: 16px 24px 20px;
  border-top: 1px solid var(--color-border);
  flex-shrink: 0;
}

.descendants-toggle-container {
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}

.descendants-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: var(--font-size-sm);
}

.descendants-toggle input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--color-primary);
  position: relative;
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  border: 1px solid var(--color-border);
  border-radius: 3px;
  background-color: var(--color-surface);
}
.descendants-toggle input[type="checkbox"]:checked::after {
  content: '✓';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -55%);
  color: rgba(255, 255, 255, 0.95);
  font-size: 12px;
  font-weight: bold;
  line-height: 1;
}
.descendants-toggle input[type="checkbox"]:focus {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.descendants-toggle-text {
  color: var(--color-text);
  font-weight: 500;
}

.descendants-toggle-hint {
  color: var(--color-text-secondary);
  font-size: 14px;
  cursor: help;
  opacity: 0.7;
}

.descendants-toggle-hint:hover {
  opacity: 1;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.add-button {
  padding: 10px 20px;
  background-color: var(--color-primary);
  color: var(--color-text-inverse);
  border: none;
  border-radius: var(--radius-md);
  font-weight: 500;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.2s ease;
}

.add-button:hover:not(:disabled) {
  background-color: var(--color-primary-dark);
  transform: translateY(-1px);
}

.add-button:disabled {
  background-color: var(--color-border);
  color: var(--color-text-secondary);
  cursor: not-allowed;
  transform: none;
}

.add-button.success {
  background-color: var(--color-success);
  color: rgba(255, 255, 255, 0.9);
}

/* Keep success state stable on hover */
.add-button.success:hover {
  background-color: var(--color-success);
  transform: none;
}

.done-button {
  padding: 10px 20px;
  background-color: var(--color-primary);
  color: var(--color-text-inverse);
  border: none;
  border-radius: var(--radius-md);
  font-weight: 500;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.2s ease;
}

.done-button:hover:not(:disabled) {
  background-color: var(--color-primary-dark);
  transform: translateY(-1px);
}

.done-button:disabled {
  background-color: var(--color-border);
  color: var(--color-text-secondary);
  cursor: not-allowed;
  transform: none;
}

.button-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
}

.cancel-button {
  padding: 10px 20px;
  background-color: var(--color-border);
  color: var(--color-text);
  border: none;
  border-radius: var(--radius-md);
  font-weight: 500;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.2s ease;
}

.cancel-button:hover:not(:disabled) {
  background-color: var(--color-hover-overlay);
}

.cancel-button:disabled {
  background-color: var(--color-border);
  color: var(--color-text-secondary);
  cursor: not-allowed;
  transform: none;
}

/* Mobile responsive */
@media (max-width: 768px) {
  .modal-overlay {
    padding: 10px;
  }
  
  .recipient-modal {
    min-width: unset;
    max-height: 90vh;
  }
  
  .modal-header {
    padding: 16px 20px 12px;
  }
  
  .modal-header h3 {
    font-size: var(--font-size-md);
  }
  
  .modal-content {
    padding: 16px 20px;
  }
  
  .modal-footer {
    padding: 12px 20px 16px;
  }
  
  .recipient-input-container {
    flex-direction: column;
    gap: 12px;
  }
  
  .add-recipient-btn {
    width: 100%;
  }
  
  .chatbots-section {
    margin-bottom: 12px;
  }
  
  .chatbots-list {
    flex-direction: column;
    gap: 8px;
  }
  
  .chatbot-card {
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    margin-bottom: 4px;
  }
  
  .chatbot-card.chatbot-selected {
    background-color: var(--color-primary-light);
    border: 1px solid var(--color-primary);
  }
  
  .chatbot-info {
    flex-direction: column;
    gap: 2px;
  }
  
  .chatbot-name {
    font-size: var(--font-size-sm);
  }
  
  .chatbot-tag {
    font-size: var(--font-size-xs);
  }
}

/* Speed Dial section */
.speed-dial-section {
  margin-bottom: 16px;
}

.speed-dial-header {
  margin: 0 0 8px 0;
  color: var(--color-text-tertiary, #666);
  font-size: var(--font-size-sm);
  font-weight: 400;
  line-height: 1.4;
  text-align: left;
  opacity: 0.8;
}

.speed-dial-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px;
}

.no-speed-dial {
  text-align: center;
  padding: 16px;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
}

.no-speed-dial p {
  margin: 0 0 4px 0;
}

.no-speed-dial .hint {
  font-size: var(--font-size-xs);
  opacity: 0.7;
}

.speed-dial-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  transition: all 0.2s ease;
  background-color: var(--color-surface);
  width: 100%;
  min-width: 0;
  cursor: pointer;
}

.speed-dial-card:hover {
  background-color: var(--color-hover-overlay);
  border-color: var(--color-border-hover);
}

.speed-dial-card.speed-dial-selected {
  background-color: var(--color-primary-light);
  border-color: var(--color-primary);
}

.speed-dial-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  cursor: pointer;
  min-width: 0;
}

.speed-dial-name {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: block;
}

.speed-dial-tag {
  font-size: var(--font-size-xs);
  color: var(--color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: block;
}

.speed-dial-controls {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  margin-left: 8px;
}

.speed-dial-checkbox {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.speed-dial-checkbox input[type="checkbox"] {
  width: 14px;
  height: 14px;
  cursor: pointer;
  position: relative;
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  border: 2px solid var(--color-border);
  border-radius: 3px;
  background-color: var(--color-surface);
  transition: all 0.2s ease;
  margin: 0;
  padding: 0;
  outline: none;
}

.speed-dial-checkbox input[type="checkbox"]:checked {
  background-color: var(--color-primary);
  border-color: var(--color-primary);
}

.speed-dial-checkbox input[type="checkbox"]:checked::after {
  content: '✓';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: rgb(0, 0, 0);
  font-size: 10px;
  font-weight: bold;
  line-height: 1;
  display: block;
}

.speed-dial-checkbox input[type="checkbox"]:focus {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.speed-dial-tier-btn {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 12px;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: all 0.2s ease;
  opacity: 0.6;
  padding: 0;
}

.speed-dial-tier-btn:hover:not(:disabled) {
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.1));
  color: var(--color-primary);
  opacity: 1;
}

.speed-dial-tier-btn:disabled {
  cursor: not-allowed;
}

.speed-dial-remove-btn {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 14px;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: all 0.2s ease;
  opacity: 0.5;
  padding: 0;
  line-height: 1;
}

.speed-dial-remove-btn:hover:not(:disabled) {
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.1));
  color: var(--color-error);
  opacity: 1;
}

.speed-dial-remove-btn:disabled {
  cursor: not-allowed;
}

/* Expanded speed dial dropdown styles */
.expanded-speed-dial {
  margin-top: 8px;
}

.expanded-toggle-inline {
  display: inline-block;
}

.expanded-toggle-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px;
  background: transparent;
  border: none;
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  cursor: pointer;
  transition: all 0.2s ease;
  opacity: 0.7;
}

.expanded-toggle-button:hover {
  background-color: var(--color-hover-overlay);
  border-radius: var(--radius-sm);
  opacity: 1;
}

.expanded-toggle-text {
  font-weight: 400;
}

.expanded-toggle-icon {
  font-size: 9px;
  transition: transform 0.2s ease;
}

.expanded-toggle-icon.expanded {
  transform: rotate(180deg);
}

.expanded-speed-dial-list {
  margin-top: 6px;
  padding-left: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px;
}

.expanded-speed-dial-card {
  opacity: 0.85;
  transform: scale(0.95);
}

/* Remove confirmation dialog */
.remove-confirm-overlay {
  /* Still above the recipients modal content, but below LoginModal */
  z-index: calc(var(--z-index-modal) - 1);
}

.remove-confirm-modal {
  background-color: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: 0;
  min-width: 400px;
  max-width: 500px;
  width: 100%;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5);
}

.remove-confirm-header {
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.remove-confirm-header h4 {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
  color: var(--color-text);
}

.remove-confirm-content {
  padding: 20px 24px;
  flex: 1;
}

.remove-confirm-content p {
  margin: 0 0 20px 0;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  line-height: 1.4;
}

.remove-options {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.remove-option-btn {
  padding: 12px 16px;
  border: 2px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: left;
}

.remove-option-btn:hover:not(:disabled) {
  border-color: var(--color-primary);
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.05));
}

.remove-option-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.remove-option-btn.removing {
  border-color: var(--color-primary);
  background-color: var(--color-primary-light, rgba(var(--color-primary-rgb, 79, 140, 255), 0.1));
}

.remove-option-btn .button-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
}

.remove-option-btn.remove-single {
  border-color: var(--color-warning, #f59e0b);
}

.remove-option-btn.remove-single:hover:not(:disabled) {
  border-color: var(--color-warning, #f59e0b);
  background-color: rgba(245, 158, 11, 0.1);
}

.remove-option-btn.remove-descendants {
  border-color: var(--color-error);
}

.remove-option-btn.remove-descendants:hover:not(:disabled) {
  border-color: var(--color-error);
  background-color: var(--color-error-light, rgba(220, 38, 38, 0.1));
}

.remove-confirm-footer {
  padding: 12px 24px 20px;
  border-top: 1px solid var(--color-border);
  display: flex;
  justify-content: flex-end;
  flex-shrink: 0;
}

.cancel-remove-btn {
  padding: 10px 20px;
  background-color: var(--color-border);
  color: var(--color-text);
  border: none;
  border-radius: var(--radius-md);
  font-weight: 500;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.2s ease;
}

.cancel-remove-btn:hover:not(:disabled) {
  background-color: var(--color-hover-overlay);
}

.cancel-remove-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 768px) {
  .remove-confirm-modal {
    min-width: unset;
    max-width: 90vw;
  }
  
  .descendants-toggle-container {
    margin-bottom: 8px;
    padding-bottom: 8px;
  }
  
  .modal-actions {
    flex-direction: column;
    gap: 8px;
  }
  
  .add-button, .cancel-button {
    width: 100%;
  }

  /* Speed Dial Grid for Mobile */
  .speed-dial-list,
  .expanded-speed-dial-list {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }

  .speed-dial-card {
    min-width: 0; /* Allow grid items to shrink */
    width: 100%;
    margin-right: 0;
  }

  .speed-dial-info {
    min-width: 0; /* Enable truncation in flex item */
  }

  .speed-dial-name {
    font-size: clamp(11px, 3.5vw, 14px);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  .speed-dial-tag {
    font-size: clamp(10px, 3vw, 12px);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  .expanded-speed-dial-card {
    transform: none;
    opacity: 1;
  }
}
</style>
