<template>
  <div class="thread-view app-canvas">
    <!-- Loading overlay: stays up through auth/fetch/scroll positioning, then cross-fades out -->
    <Transition name="thread-loading-fade">
      <div
        v-if="showThreadLoadingOverlay"
        class="thread-loading-overlay"
        role="status"
        aria-live="polite"
      >
        <span class="loading-word">Loading...</span>
      </div>
    </Transition>
    
    <!-- Normal thread view - show when we have messages -->
    <template v-if="!showLoadingState && displayedMessages.length > 0">
      <!-- Thread header extracted to component -->
      <ThreadHeader
        :user="user"
        :is-admin="isAdmin"
        :user-display-name="userDisplayName"
        :user-tag="userTag"
        :is-selection-mode="isSelectionMode"
        :selected-message-count="selectedMessageCount"
        :is-copied="isCopied"
        :show-copy-thread-button="showCopyThreadButton"
        :is-thread-copied="isThreadCopied"
        @back="backToList()"
        @openGraph="openGraphView"
        @openTreeOptions="openTreeOptionsModal"
        @copy="copySelectedMessages"
        @copyThread="copyThread"
        @exitSelection="exitSelectionMode"
        @logout="logout"
        @openProfile="openProfileModal"
        @cancelContext="cancelContextView"
        :context-label="contextLabel"
      />
      
      <!-- Messages container with fixed spacing -->
      <div class="thread-layout-wrapper">
        <div 
          class="messages-container" 
          :class="{ compact: compactThread, 'is-rising': isRisingThread }"
          ref="messageList" 
          @click="handleContainerClick" 
          :style="{ visibility: isContainerVisible ? 'visible' : 'hidden' }"
        >
          <!-- Top of thread marker - only show after scroll is complete -->
          <adaptive-marker
            v-if="shouldShowMarkers"
            position="top"
            :state="topMarkerState"
            :stitchCount="topStitchCount"
            :context-action-label="topContextActionLabel"
            class-name="thread-begin-marker"
            @load-more="loadMoreParents"
            @load-stitch="handleLoadStitchBoundary('top')"
            @load-context="handleLoadContextBoundary('top')"
            @retry="loadMoreParents"
            ref="topMarker"
          />
          
          <!-- Dedicated scroll anchor at top of messages -->
          <div ref="scrollAnchor" class="scroll-anchor"></div>
        
          <!-- Thread messages - showing single branch -->
          <template v-for="row in spineRows" :key="spineRowKey(row)">
            <function-message-group
              v-if="row.kind === 'function-group'"
              :label="row.label"
              :expanded="isFunctionGroupExpanded(row)"
              :compact="compactThread"
              :show-sibling-hint="siblingHintFor(row).show"
              :has-prev-sibling="siblingHintFor(row).prev"
              :has-next-sibling="siblingHintFor(row).next"
              :has-prev-stitch="siblingHintFor(row).prevStitch"
              :has-next-stitch="siblingHintFor(row).nextStitch"
              :prev-navigates="!!siblingHintFor(row).uniquePrev"
              :next-navigates="!!siblingHintFor(row).uniqueNext"
              @expand="setFunctionGroupExpanded(row, true)"
              @collapse="setFunctionGroupExpanded(row, false)"
              @navigate="navigateFunctionGroupSibling(row, $event)"
            >
              <template v-for="(message, offset) in row.messages" :key="branchRowKey(message.id, row.startIndex + offset, contextWalkActive)">
                <function-message-row
                  v-if="showSpineMessage(message)"
                  :message="message"
                  :active-parent-id="row.startIndex + offset > 0 ? displayedMessages[row.startIndex + offset - 1].id : null"
                  :show-link-switcher="showOriginSwitcherAt(row.startIndex + offset)"
                  :compact="compactThread"
                  :is-selected="message.id === replyingToMessageId"
                  @delete="confirmDeleteMessage"
                  @showLinks="handleShowLinks"
                  @refreshReplies="refreshRepliesForMessage"
                  @center="handleCenterOnMessage"
                />
                <div v-if="message.id === replyingToMessageId && isReplyMessageLoading" class="message-loading">
                  <div class="loading-spinner"></div>
                  <div class="loading-text">Loading message...</div>
                </div>
              </template>
            </function-message-group>
            <template v-else>
              <function-message-row
                v-if="isFunctionMessage(row.message) && showSpineMessage(row.message)"
                :message="row.message"
                :active-parent-id="row.index > 0 ? displayedMessages[row.index - 1].id : null"
                :show-link-switcher="showOriginSwitcherAt(row.index)"
                :compact="compactThread"
                :is-selected="row.message.id === replyingToMessageId"
                @delete="confirmDeleteMessage"
                @showLinks="handleShowLinks"
                @refreshReplies="refreshRepliesForMessage"
                @center="handleCenterOnMessage"
              />
              <message-node
                v-else-if="showSpineMessage(row.message)"
                :message="row.message"
                :active-parent-id="row.index > 0 ? displayedMessages[row.index - 1].id : null"
                :show-link-switcher="showOriginSwitcherAt(row.index)"
                :max-part-index="hostContinuationAt(row.index)?.maxPartIndex ?? null"
                :suppress-annotation-id="hostContinuationAt(row.index)?.annotationId ?? null"
                :displayMode="'full'"
                :compact="compactThread"
                :selectable="true"
                :selected="isMessageSelected(row.message.id)"
                :is-selected="row.message.id === replyingToMessageId"
                :indent-level="0"
                :loaded-replies="getLoadedRepliesCount(row.message.id)"
                :total-replies="getTotalRepliesCount(row.message.id)"
                :can-reply="canInteract"
                @reply="setReplyingTo(row.message.id)"
                @delete="confirmDeleteMessage"
                @showLinks="handleShowLinks"
                @refreshReplies="refreshRepliesForMessage"
                @center="handleCenterOnMessage"
                @selectionToggled="handleMessageSelection"
              />
              <div v-if="row.message.id === replyingToMessageId && isReplyMessageLoading" class="message-loading">
                <div class="loading-spinner"></div>
                <div class="loading-text">Loading message...</div>
              </div>
            </template>
          </template>
          
          <!-- Bottom of thread marker - only show after scroll is complete -->
          <adaptive-marker
            v-if="shouldShowMarkers"
            position="bottom"
            :state="bottomMarkerState"
            :stitchCount="bottomStitchCount"
            :context-action-label="bottomContextActionLabel"
            class-name="thread-end-marker"
            @load-more="loadMoreChildren"
            @load-stitch="handleLoadStitchBoundary('bottom')"
            @load-context="handleLoadContextBoundary('bottom')"
            @retry="loadMoreChildren"
            :show-refresh-shortcut="bottomMarkerState === 'end'"
            :refreshing="isRefreshingLastMessage"
            @refresh-last="refreshRepliesForLastVisibleMessage"
            ref="bottomMarker"
          />
        </div>

        <!-- Hidden for now
        <div class="navigator-container">
          <BranchNavigator
            :messages="displayedMessages"
            :currentIndex="currentTopIndex"
            :messagePositions="messagePositions"
            :originMessageId="messageId"
            :scrollState="scrollState"
            :topState="topMarkerState"
            :bottomState="bottomMarkerState"
            :topStitchCount="topStitchCount"
            :bottomStitchCount="bottomStitchCount"
            @loadMoreTop="loadMoreParents"
            @loadMoreBottom="loadMoreChildren"
            @loadStitchTop="handleLoadStitchBoundary('top')"
            @loadStitchBottom="handleLoadStitchBoundary('bottom')"
            @navigatorScrollDelta="handleNavigatorScrollDelta"
            @navigatorJump="handleNavigatorJump"
          />
        </div>
        -->
      </div>
      
      <!-- Reply box component -->
      <reply-box 
        v-if="!isSelectionMode"
        :target-id="replyTargetId"
        :can-interact="canInteract && !!replyTargetId"
        :is-message-selected="!!replyTargetId"
        :is-authenticated="!!user"
        @open-profile="openProfileModal"
        ref="replyBox"
        class="reply-box"
        :class="{ 'reply-box-hidden': !isReplying }"
      />
    </template>
    
    <div v-else-if="!showLoadingState">
      <ThreadHeader
        :user="user"
        :is-admin="isAdmin"
        :user-display-name="userDisplayName"
        :user-tag="userTag"
        :is-selection-mode="isSelectionMode"
        :selected-message-count="selectedMessageCount"
        :is-copied="isCopied"
        :show-copy-thread-button="showCopyThreadButton"
        :is-thread-copied="isThreadCopied"
        @back="backToList()"
        @openGraph="openGraphView"
        @openTreeOptions="openTreeOptionsModal"
        @copy="copySelectedMessages"
        @copyThread="copyThread"
        @exitSelection="exitSelectionMode"
        @logout="logout"
        @openProfile="openProfileModal"
        @cancelContext="cancelContextView"
        :context-label="contextLabel"
      />

      <div class="not-found">
        <p>Message not found.</p>
        <p class="not-found-hint">Think there should be a message here? Try logging in, or check that you have access.</p>
        <pre v-if="loadReportText" class="not-found-trace">{{ loadReportText }}</pre>
      </div>
    </div>

    <!-- Global Notifications -->
    <GlobalNotifications />

    <!-- Delete Confirmation Modal -->
    <DeleteConfirmModal 
      :show="showDeleteConfirm"
      :message="messageToDelete"
      :is-deleting="isDeleting"
      :relation="deleteRelation"
      :disallow-confirm="false"
      :disallow-reason="centeredDeletionHint"
      @cancel="store.dispatch('ui/hideDeleteConfirm')"
      @confirm="deleteMessage"
    />

    <!-- Links Modal -->
    <LinksModal
      :is-open="showLinksModal"
      :message="linksModalMessage"
      @close="closeLinksModal"
      @linksCreated="handleLinksCreated"
    />

    <!-- Global Recipients Modal -->
    <RecipientsModal
      ref="recipientsModalRef"
      :is-visible="recipientsModalVisible"
      :is-public="recipientsModalIsPublic"
      :is-add-mode="recipientsModalIsAddMode"
      :existing-recipients="recipientsModalExistingRecipients"
      :message-id="recipientsModalMessageId"
      @close="closeRecipientsModal"
      @done="closeRecipientsModal"
      @add-recipients="handleAddRecipients"
      @recipient-removed="handleRecipientRemoved"
    />

    <!-- Conversation options modal -->
    <TreeOptionsModal
      :is-visible="treeOptionsModalVisible"
      :centered-message-id="messageId"
      @close="closeTreeOptionsModal"
      @recipients-added="handleTreeRecipientsAdded"
    />

    <!-- Profile Edit Modal -->
    <ProfileEditModal 
      :isOpen="isProfileModalOpen" 
      :scrollTo="profileScrollTo"
      @close="closeProfileModal" 
    />
    <FeedbackButton />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, onBeforeUnmount, nextTick } from 'vue';
import { useStore } from 'vuex';
import { useRouter, useRoute } from 'vue-router';
import MessageNode from '../../components/MessageNode.vue';
import FunctionMessageRow from '../../components/FunctionMessageRow.vue';
import FunctionMessageGroup from '../../components/FunctionMessageGroup.vue';
import { conversationSpineRows, isFunctionMessage, siblingNavSides } from '../../utils/functionMessage.js';
import AdaptiveMarker from '../../components/AdaptiveMarker.vue';
import ReplyBox from '../../components/ReplyBox.vue';
import GlobalNotifications from '../../components/GlobalNotifications.vue';
import MessageService, { LOAD_RADIUS } from '../../services/MessageService.js';
import { addRecipientsToMessagesExcludingAuthored } from '../../utils/recipientPropagation.js';
import LinksModal from '../../components/modals/LinksModal.vue';
import RecipientsModal from '../../components/modals/RecipientsModal.vue';
import TreeOptionsModal from '../../components/modals/TreeOptionsModal.vue';
import DeleteConfirmModal from '../../components/modals/DeleteConfirmModal.vue';
import ProfileEditModal from '../../components/modals/ProfileEditModal.vue';
import { useAuthentication } from '../../composables/useAuthentication';
import ThreadHeader from '../../components/ThreadHeader.vue';
import FeedbackButton from '@/components/buttons/FeedbackButton.vue';
import LoginButton from '@buttons/LoginButton.vue'
import { useCompactThread } from '../../composables/useCompactThread.js';
import { dismissMobileKeyboard } from '../../utils/mobileKeyboard.js';
import { contentText, getAuthorDisplayName, getAuthorUserTag } from '../../utils/messageCompat.js';
import { hostAnnotationContinuation } from '../../utils/annotations.js';
import { activeContextWalk, boundaryClipHiddenId, branchRowKey, continuationIds, earlierParentIds, missingVisibleHop, resolvedBranchParent, uniqueIds, visibleOutgoingId } from '../../store/branchContext.js';
import { messageUrl } from '../../config/appConfig.js';
import { dismissPersistentError, reportError } from '../../utils/userErrors.js';

// import BranchNavigator from '../../components/BranchNavigator.vue';

// Setup store and routing
const store = useStore();
const router = useRouter();
const route = useRoute();
const { signInWithGoogle, logout } = useAuthentication();

// Add login state
const isLoggingIn = ref(false);
const isProfileModalOpen = ref(false);
const profileScrollTo = ref('');

// Refs
const messageList = ref(null);
const replyBox = ref(null);
let unsubscribeMessages = null;
const isDeleting = ref(false);
const recipientsModalRef = ref(null);

const lastScrollPosition = ref(0);
const messageBeingRepliedToRect = ref(null);

// Links modal state
const showLinksModal = ref(false);
const linksModalMessage = ref(null);

  // Copy button state
  const isCopied = ref(false);

  const isThreadCopied = ref(false);

// Consolidated loading state - single source of truth
const isLoadingThread = ref(true); // Main loading state for all thread operations

// Page boundary for one direction. phase changes when a page fetch for edgeId
// finishes, or when that edge moves. Cache writes do not recompute it.
// idle → scroll for more, loading → in flight, exhausted → end of thread, error → retry.
const topBoundary = ref({ edgeId: null, phase: 'exhausted' });
const bottomBoundary = ref({ edgeId: null, phase: 'exhausted' });
let pageGeneration = 0;

// Scroll anchor ref
const scrollAnchor = ref(null);
const hasInitiallyScrolled = ref(false);

// Add new refs for controlling visibility and marker attachment
const isContainerVisible = ref(false);
const shouldShowMarkers = ref(false);

// Message ID from route
const messageId = computed(() => {
  const id = route.params.id;
  // Return the ID as-is (can be numeric or alphanumeric)
  return id;
});

// Computed properties from namespaced store modules
const user = computed(() => store.getters['auth/user']);
const isAuthReady = computed(() => store.getters['auth/authReady']);
const canInteract = computed(() => store.getters['auth/canInteract']);
const isAdmin = computed(() => store.getters['auth/isAdmin']);
const { compactThread } = useCompactThread();

// User display properties
const userDisplayName = computed(() => {
  if (!user.value) return 'Guest';
  return user.value.displayName || user.value.email || 'Unknown User';
});

const userTag = computed(() => {
  if (!user.value) return null;
  return user.value.user_tag || null;
});

const showDeleteConfirm = computed(() => store.getters['ui/showDeleteConfirm']);
const messageToDelete = computed(() => store.getters['ui/messageToDelete']);

// Navigation state from namespaced navigation module
const replyingToMessageId = computed(() => store.getters['navigation/replyingToMessageId']);
const isReplyMessageLoading = computed(() => store.getters['navigation/isReplyMessageLoading']);
const replyTargetId = computed(() => store.getters['navigation/replyTargetId']);
const isReplying = computed(() => store.getters['navigation/isReplying']);

// Compute relation of the message being deleted to the centered message in URL
const deleteRelation = computed(() => {
  const centeredId = messageId.value;
  const toDelete = messageToDelete.value;
  if (!centeredId || !toDelete) return null;

  // Find positions within current displayed branch
  const messages = displayedMessages.value || [];
  const centeredIndex = messages.findIndex(m => String(m.id) === String(centeredId));
  const deleteIndex = messages.findIndex(m => String(m.id) === String(toDelete.id));
  if (centeredIndex === -1 || deleteIndex === -1) return null;

  // Report relation of the centered message relative to the one being deleted
  if (centeredIndex < deleteIndex) return 'above';
  if (centeredIndex > deleteIndex) return 'below';
  return null; // equal means same message (UI prevents deletion)
});

// Disallow confirm if attempting to delete centered message
const isCenteredDeletion = computed(() => {
  const centeredId = messageId.value;
  const toDelete = messageToDelete.value;
  if (!centeredId || !toDelete) return false;
  return String(centeredId) === String(toDelete.id);
});

const centeredDeletionReason = computed(() => {
  return isCenteredDeletion.value
    ? 'You cannot delete the currently centered message. Center a different message first.'
    : '';
});

// New: friendly hint when deleting the centered message
const centeredDeletionHint = computed(() => {
  return isCenteredDeletion.value
    ? 'Hint: Deleting the message you are viewing will close this thread and return you to your previous view.'
    : '';
});

// Message display - only show messages when not loading
const displayedMessages = computed(() => {
  // Don't show any messages while loading thread
  if (isLoadingThread.value) return [];
  
  const msgs = store.getters['messages/getDisplayedBranch'](messageId.value);
  console.log('[ThreadView] displayedMessages for', messageId.value, 'count:', msgs.length, 'msgs:', msgs.map(m=>m.id));
  return msgs;
});

const spineRows = computed(() => conversationSpineRows(displayedMessages.value));

const expandedFunctionGroups = ref(new Set());

function functionGroupKey(row) {
  return String(row.messages[0].id);
}

function spineRowKey(row) {
  if (row.kind === 'function-group') {
    return `group:${functionGroupKey(row)}:${branchRowKey(row.messages[0].id, row.startIndex, contextWalkActive.value)}`;
  }
  return branchRowKey(row.message.id, row.index, contextWalkActive.value);
}

function showSpineMessage(message) {
  return message.id !== replyingToMessageId.value || !isReplyMessageLoading.value;
}

const functionGroupSiblingHints = computed(() => {
  void store.state.messages.structureVersion;
  const messages = displayedMessages.value;
  const hints = new Map();
  for (const row of spineRows.value) {
    if (row.kind !== 'function-group') continue;
    let show = false;
    let prev = false;
    let next = false;
    let prevStitch = false;
    let nextStitch = false;
    const prevTargets = [];
    const nextTargets = [];
    row.messages.forEach((message, offset) => {
      const index = row.startIndex + offset;
      const activeParentId = index > 0 ? messages[index - 1]?.id : null;
      const parentId = activeParentId != null ? activeParentId : message.parent_id;
      if (parentId == null) return;
      show = true;
      const parent = store.getters['messages/getMessage'](parentId);
      const sides = siblingNavSides(
        store.getters['messages/getChildIds'](parentId),
        message.id,
        store.getters['messages/getBranchChild'](parentId),
        parent?.stitch_child_ids
      );
      prev = prev || sides.prev;
      next = next || sides.next;
      prevStitch = prevStitch || sides.prevStitch;
      nextStitch = nextStitch || sides.nextStitch;
      if (sides.prev) prevTargets.push({ messageId: message.id, parentId });
      if (sides.next) nextTargets.push({ messageId: message.id, parentId });
    });
    hints.set(functionGroupKey(row), {
      show,
      prev,
      next,
      prevStitch,
      nextStitch,
      uniquePrev: prevTargets.length === 1 ? prevTargets[0] : null,
      uniqueNext: nextTargets.length === 1 ? nextTargets[0] : null,
    });
  }
  return hints;
});

function siblingHintFor(row) {
  return functionGroupSiblingHints.value.get(functionGroupKey(row)) || {
    show: false,
    prev: false,
    next: false,
    prevStitch: false,
    nextStitch: false,
    uniquePrev: null,
    uniqueNext: null,
  };
}

async function navigateFunctionGroupSibling(row, direction) {
  const hint = siblingHintFor(row);
  const target = direction === 'prev' ? hint.uniquePrev : hint.uniqueNext;
  if (!target) {
    setFunctionGroupExpanded(row, true);
    return;
  }
  try {
    store.dispatch('navigation/clearReplyingTo');
    const hadWalk = !!store.state.messages.contextView;
    const success = await store.dispatch('messages/navigateToSibling', {
      messageId: target.parentId,
      direction,
      fromChildId: target.messageId,
    });
    if (!success) {
      setFunctionGroupExpanded(row, true);
      return;
    }
    if (!hadWalk) return;
    const newBranchChild = store.getters['messages/getBranchChild'](target.parentId);
    if (!newBranchChild) return;
    const nav = route.name
      ? { name: route.name, params: { ...route.params, id: newBranchChild }, query: { ...route.query } }
      : { path: `/messages/${newBranchChild}`, query: { ...route.query } };
    try {
      await router.push(nav);
    } catch (error) {
      console.error('[ThreadView] function group sibling navigation failed', error);
    }
  } catch (error) {
    console.error('Error navigating function group sibling:', error);
    setFunctionGroupExpanded(row, true);
  }
}

function isFunctionGroupExpanded(row) {
  return expandedFunctionGroups.value.has(functionGroupKey(row));
}

function setFunctionGroupExpanded(row, open) {
  const key = functionGroupKey(row);
  const next = new Set(expandedFunctionGroups.value);
  if (open) next.add(key);
  else next.delete(key);
  expandedFunctionGroups.value = next;
  if (!open) store.dispatch('navigation/hideActionBar');
}

function expandFunctionGroupsContaining(id) {
  if (id == null) return false;
  const target = String(id);
  const next = new Set(expandedFunctionGroups.value);
  let changed = false;
  for (const row of spineRows.value) {
    if (row.kind !== 'function-group') continue;
    if (!row.messages.some((message) => String(message.id) === target)) continue;
    const key = functionGroupKey(row);
    if (next.has(key)) continue;
    next.add(key);
    changed = true;
  }
  if (changed) expandedFunctionGroups.value = next;
  return changed;
}

const contextWalkActive = computed(() => !!activeContextWalk(store.state.messages.contextView));

function hostContinuationAt(index) {
  if (contextWalkActive.value) return null;
  const messages = displayedMessages.value;
  if (index < 0 || index + 1 >= messages.length) return null;
  return hostAnnotationContinuation(messages[index], messages[index + 1]);
}

const rootMessage = computed(() => {
  if (displayedMessages.value.length === 0) return null;
  return displayedMessages.value[0];
});

const threadTitle = computed(() => {
  const text = contentText(rootMessage.value?.content).trim();
  if (!text) {
    return 'Untitled Thread';
  }
  
  const words = text.split(/\s+/);
  if (words.length <= 3) {
    return text;
  }
  
  return words.slice(0, 4).join(' ') + '...';
});

// Check if we're at the top of the thread (first message has no parent)
const isTopOfThread = computed(() => {
  if (displayedMessages.value.length === 0) {
    return false;
  }
  
  const firstMessage = displayedMessages.value[0];
  return !firstMessage.parent_id;
});

// Simplified loading state for display logic
const showLoadingState = computed(() => {
  return !isAuthReady.value || isLoadingThread.value;
});

const showThreadLoadingOverlay = computed(() => {
  return showLoadingState.value || (displayedMessages.value.length > 0 && !isContainerVisible.value);
});

const isRisingThread = ref(false);
let threadRiseTimer = null;

watch(
  isContainerVisible,
  (visible, prev) => {
    if (visible && !prev && displayedMessages.value.length > 0) {
      isRisingThread.value = true;
      if (threadRiseTimer) clearTimeout(threadRiseTimer);
      threadRiseTimer = setTimeout(() => {
        isRisingThread.value = false;
        threadRiseTimer = null;
      }, 760);
    } else if (!visible) {
      if (threadRiseTimer) {
        clearTimeout(threadRiseTimer);
        threadRiseTimer = null;
      }
      isRisingThread.value = false;
    }
  },
  { flush: 'sync' }
);

  // Selection mode computed properties
  const isSelectionMode = computed(() => store.getters['navigation/isSelectionMode']);
  const selectedMessageIds = computed(() => store.getters['navigation/selectedMessageIds']);
  const selectedMessageCount = computed(() => store.getters['navigation/selectedMessageCount']);
  const isMessageSelected = computed(() => (messageId) => store.getters['navigation/isMessageSelected'](messageId));

  const showCopyThreadButton = computed(() => {
    return !isSelectionMode.value && displayedMessages.value.length > 0;
  });

// Recipients modal computed properties
const recipientsModalVisible = computed(() => store.getters['navigation/recipientsModalVisible']);
const recipientsModalIsPublic = computed(() => store.getters['navigation/recipientsModalIsPublic']);
const recipientsModalIsAddMode = computed(() => store.getters['navigation/recipientsModalIsAddMode']);
const recipientsModalExistingRecipients = computed(() => store.getters['navigation/recipientsModalExistingRecipients']);
const recipientsModalMessageId = computed(() => store.getters['navigation/recipientsModalMessageId']);

// Conversation options modal state
const treeOptionsModalVisible = ref(false);

// In the script setup section, add refs for the adaptive markers
const topMarker = ref(null);
const bottomMarker = ref(null);

// Add this near the top of the script, with the other refs
const lastWebSocketSetupTime = ref(0);
const webSocketDebounceTime = 1000; // 1 second debounce

// In the script setup section, add a debounce timer
const websocketDebounceTimer = ref(null);
const currentSubscribedMessageId = ref(null);

// When true, a route param change should not trigger a full reload
const suppressRouteReload = ref(false);

// Track if we're switching branches (for clearing reply)
const lastBranchFirstMessageId = ref(null);

// Add a new helper function to wait for content rendering
const waitForContentRendering = async () => {
  // Wait for next tick to ensure Vue updates
  await nextTick();
  
  // Find all FormattedContent components in the thread
  const formattedContents = document.querySelectorAll('.formatted-content');
  
  // If no formatted content, return immediately
  if (!formattedContents.length) return;
  
  // Wait a small amount of time for any async formatters to complete
  // This includes time for markdown, LaTeX, and code highlighting to finish
  await new Promise(resolve => setTimeout(resolve, 50));
};

const ensureCorrectScroll = async () => {
  // Mark that we've handled initial scrolling
  hasInitiallyScrolled.value = true;
  
  // Wait for formatted content to finish rendering
  await waitForContentRendering();
  
  // For initial load, only use the message from the URL
  const targetId = messageId.value;
  
  // Make sure we have a message list and a target message
  if (!messageList.value || !targetId) {
    // Show container even if we can't scroll
    isContainerVisible.value = true;
    shouldShowMarkers.value = true;
    return;
  }
  
  // Verify target message is in visible branch before scrolling
  const visibleBranch = displayedMessages.value;
  const isTargetInBranch = visibleBranch.some(msg => String(msg.id) === String(targetId));
  
  if (!isTargetInBranch) {
    console.warn(`[ThreadView] Target message ${targetId} not in visible branch. Branch has ${visibleBranch.length} messages.`);
    // Show container even if target isn't in branch (user can still see the thread)
    isContainerVisible.value = true;
    shouldShowMarkers.value = true;
    return;
  }

  if (expandFunctionGroupsContaining(targetId)) {
    await nextTick();
  }
  
  // Find the target message element
  const messageElement = document.querySelector(`[data-message-id="${targetId}"]`);
  if (!messageElement) {
    console.warn(`[ThreadView] Target message element ${targetId} not found in DOM`);
    // Show container even if we can't find the target message
    isContainerVisible.value = true;
    shouldShowMarkers.value = true;
    return;
  }
  
  // Calculate scroll position relative to container
  const containerRect = messageList.value.getBoundingClientRect();
  const messageRect = messageElement.getBoundingClientRect();
  
  // Calculate the relative top position of the message within the container
  const relativeTop = messageRect.top - containerRect.top + messageList.value.scrollTop;
  
  // Default: adjust 70px up to show a bit more context above the message
  let adjustedPosition = relativeTop - 70;

  // Stability fix: if we have a stashed viewport offset from an origin switch, use it.
  const lastOffset = store.state.navigation.lastAnchorOffset;
  if (lastOffset !== null) {
    // Current message absolute top - stashed viewport top = target relative container top
    const targetContainerRelativeTop = lastOffset - containerRect.top;
    adjustedPosition = relativeTop - targetContainerRelativeTop;
    
    // Clear stashed offset
    store.commit('navigation/SET_LAST_ANCHOR_OFFSET', null);
  }
  
  // Scroll to the target message
  messageList.value.scrollTop = adjustedPosition;
  
  // Show the container and attach markers after scroll is complete
  isContainerVisible.value = true;
  shouldShowMarkers.value = true;
};

const backToList = async () => {
  const entry = await store.dispatch('navigation/popThreadBackEntry');
  if (entry?.path) {
    if (entry.contextView) {
      store.commit('messages/SET_CONTEXT_VIEW', entry.contextView);
    } else {
      store.commit('messages/CLEAR_CONTEXT_VIEW');
    }
    if (Array.isArray(entry.openAnnotationIds) && entry.openAnnotationIds.length > 0) {
      store.commit('navigation/SET_PENDING_OPEN_ANNOTATION_IDS', entry.openAnnotationIds);
    } else {
      store.commit('navigation/CLEAR_PENDING_OPEN_ANNOTATION_IDS');
    }
    if (entry.path === route.fullPath) {
      await loadInitialContent(messageId.value, 'route');
    } else {
      await router.push(entry.path);
    }
    return;
  }

  // Get the previous route
  const prevRoute = store.getters['navigation/previousRoute'];
  
  
  // Navigate back to the previous route - keep cache for faster return
  router.push(prevRoute || '/inbox'); // Fallback to inbox if no previous route
};

const openGraphView = () => {
  const currentMessageId = messageId.value;
  if (!currentMessageId) return;
  // Use named route with correct param name to avoid path mismatches
  router.push({ name: 'graph-view', params: { messageId: currentMessageId } });
};

const openTreeOptionsModal = () => {
  dismissMobileKeyboard();
  treeOptionsModalVisible.value = true;
};

const closeTreeOptionsModal = () => {
  treeOptionsModalVisible.value = false;
};

const handleTreeRecipientsAdded = async ({ recipient, centeredMessageId }) => {
  console.log('[ThreadView] Conversation recipients added:', { recipient, centeredMessageId });
  
  // Refresh all messages in the conversation to show updated recipients
  // We already refresh in the modal, but let's ensure UI updates
  await renderThread(true, true);
};

// Shallowly center on a different message by updating the URL without reloading content
// Usage: centerOnMessageInUrl('newMessageId') or centerOnMessageInUrl('newMessageId', { replace: true })
const centerOnMessageInUrl = async (newMessageId, options = { replace: true }) => {
  if (!newMessageId || newMessageId === messageId.value) return;
  // Only update URL; do not trigger scroll in shallow mode per requirement
  suppressRouteReload.value = true;
  const nav = route.name
    ? { name: route.name, params: { ...route.params, id: newMessageId }, query: { ...route.query } }
    : { path: `/messages/${newMessageId}`, query: { ...route.query } };
  if (options.replace) {
    await router.replace(nav);
  } else {
    await router.push(nav);
  }
};

const storedMessage = (id) => {
  if (id == null) return null;
  return store.getters['messages/getMessage'](id)
    || store.getters['messages/getMessage'](String(id));
};

const sameEdgeId = (a, b) => a != null && b != null && String(a) === String(b);

const phaseToMarkerState = (phase) => {
  if (phase === 'idle') return 'waiting';
  if (phase === 'loading') return 'loading';
  if (phase === 'error') return 'error';
  return 'end';
};

// One look at the edge after it moves. Not a live subscription to the cache.
const snapshotUp = (messages) => {
  const head = messages[0];
  if (!head) return { edgeId: null, phase: 'exhausted' };
  // A clip or a stored context window ends here. Scrolling must not walk into the hidden parent.
  if (head.branch_clip_parent) return { edgeId: head.id, phase: 'exhausted' };
  if (head.branch_parent === null) return { edgeId: head.id, phase: 'exhausted' };
  const parentId = resolvedBranchParent(head);
  if (!parentId || storedMessage(parentId)) {
    return { edgeId: head.id, phase: 'exhausted' };
  }
  return { edgeId: head.id, phase: 'idle' };
};

const snapshotDown = (messages) => {
  const tail = messages[messages.length - 1];
  if (!tail) return { edgeId: null, phase: 'exhausted' };
  if (tail.branch_clip_child) return { edgeId: tail.id, phase: 'exhausted' };
  const anchorId = store.state.messages.contextView?.anchorId;
  if (anchorId && sameEdgeId(tail.id, anchorId)) {
    return { edgeId: tail.id, phase: 'exhausted' };
  }
  const missingReply = (tail.child_ids || []).some(id => id != null && !storedMessage(id));
  const nextId = visibleOutgoingId(tail);
  const nextIsReply = (tail.child_ids || []).some(id => sameEdgeId(id, nextId));
  const missingDefaultHop = nextId && !nextIsReply && !storedMessage(nextId);
  return { edgeId: tail.id, phase: (missingReply || missingDefaultHop) ? 'idle' : 'exhausted' };
};

// The page moved the visible edge, or it did not. A missing id on the same
// edge is not another page — that is what made the marker reload itself.
const settleUp = (requestedEdgeId) => {
  const messages = displayedMessages.value;
  const head = messages[0];
  if (!head || sameEdgeId(head.id, requestedEdgeId)) {
    return { edgeId: head?.id ?? requestedEdgeId, phase: 'exhausted' };
  }
  return snapshotUp(messages);
};

const settleDown = (requestedEdgeId) => {
  const messages = displayedMessages.value;
  const tail = messages[messages.length - 1];
  if (!tail || sameEdgeId(tail.id, requestedEdgeId)) {
    return { edgeId: tail?.id ?? requestedEdgeId, phase: 'exhausted' };
  }
  return snapshotDown(messages);
};

const beginPageSession = () => {
  pageGeneration += 1;
  topBoundary.value = { edgeId: null, phase: 'exhausted' };
  bottomBoundary.value = { edgeId: null, phase: 'exhausted' };
};

const topMarkerState = computed(() => phaseToMarkerState(topBoundary.value.phase));
const bottomMarkerState = computed(() => phaseToMarkerState(bottomBoundary.value.phase));

// Handle center event from MessageNode
const handleCenterOnMessage = async (targetId) => {
  await centerOnMessageInUrl(targetId, { replace: true });
};

// A message already on screen, and how far its top sits from the container top.
// Prepending or appending must not move that message.
const captureVisibleAnchor = () => {
  const container = messageList.value;
  if (!container) return null;
  const containerRect = container.getBoundingClientRect();
  const nodes = container.querySelectorAll('[data-message-id]');
  for (const node of nodes) {
    const rect = node.getBoundingClientRect();
    if (rect.bottom > containerRect.top + 1 && rect.top < containerRect.bottom - 1) {
      return {
        id: node.getAttribute('data-message-id'),
        distanceFromTop: rect.top - containerRect.top,
      };
    }
  }
  return null;
};

const restoreVisibleAnchor = async (anchor) => {
  if (!anchor?.id || !messageList.value) return;
  await nextTick();
  await new Promise(resolve => requestAnimationFrame(resolve));
  const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(anchor.id) : anchor.id;
  const node = messageList.value.querySelector(`[data-message-id="${escapedId}"]`);
  if (!node) return;
  const containerRect = messageList.value.getBoundingClientRect();
  const distance = node.getBoundingClientRect().top - containerRect.top;
  const adjustment = distance - anchor.distanceFromTop;
  if (Math.abs(adjustment) > 1) {
    messageList.value.scrollTop += adjustment;
  }
};

// Simplified thread rendering function - used for incremental updates
const renderThread = async (preserveScroll = false, preserveBranchPath = true) => {
  try {
    // Guard against missing messageId
    if (!messageId.value) {
      return;
    }
    
    // Prepare branch paths - but only if not asked to preserve existing branch path
    if (!preserveBranchPath) {
      await store.dispatch('messages/prepareBranchPath', messageId.value);
    }
    
    // Get displayed messages
    const messages = displayedMessages.value;
    
    // For incremental updates (preserveScroll = true), ensure container remains visible
    if (preserveScroll && !isContainerVisible.value) {
      isContainerVisible.value = true;
      shouldShowMarkers.value = true;
    }
    
    // Scroll to center the message ID from the URL if messages exist and not preserving scroll
    if (messages.length > 0 && !preserveScroll) {
      await nextTick();
      ensureCorrectScroll();
    }
  } catch (error) {
    console.error(`[ThreadView] Error in renderThread:`, error);
  }
};

const refreshingMessageIds = ref({});

const isRefreshingMessage = (messageId) => {
  if (!messageId) return false;
  return !!refreshingMessageIds.value[messageId];
};

const refreshRepliesForMessage = async (messageId) => {
  if (!messageId || isRefreshingMessage(messageId)) {
    return;
  }
  
  refreshingMessageIds.value = { ...refreshingMessageIds.value, [messageId]: true };
  
  try {
    const previouslyKnownIds = new Set(
      Object.keys(store.state.messages.messages || {}).map(id => String(id))
    );

    const loaded = await store.dispatch('messages/loadTraversal', {
      messageId,
      up_depth: 0,
      down_depth: 1,
      get_replies: true,
      get_children: true,
    });

    await store.dispatch('messages/ingestNewlyDiscoveredMessages', {
      messages: loaded,
      previouslyKnownIds,
      autoMarkIfInBranch: true,
      notifyIfOffPath: false,
    });
    
    await renderThread(true, true);
  } catch (error) {
    console.error(`[ThreadView] Failed to refresh replies for message ${messageId}:`, error);
  } finally {
    const next = { ...refreshingMessageIds.value };
    delete next[messageId];
    refreshingMessageIds.value = next;
  }
};

const refreshRepliesForLastVisibleMessage = async () => {
  const lastMessage = displayedMessages.value.length > 0 
    ? displayedMessages.value[displayedMessages.value.length - 1]
    : null;
    
  if (!lastMessage) {
    return;
  }
  
  await refreshRepliesForMessage(lastMessage.id);
};

// visibilitychange and pageshow both fire on re-entry. Ignore the second one,
// and ignore one that lands in the second after the thread load itself.
const REPLY_CHAIN_REFRESH_COOLDOWN_MS = 1000;
let replyChainRefreshInFlight = false;
let replyChainRefreshAnchor = null;
let replyChainRefreshPending = null;
let lastReplyChainRefreshAt = 0;
let threadViewActive = true;

const refreshVisibleReplyChain = async ({ rerender = false } = {}) => {
  const anchorId = messageId.value;
  if (!threadViewActive || !anchorId) return;

  if (replyChainRefreshInFlight) {
    if (replyChainRefreshAnchor !== anchorId) {
      replyChainRefreshPending = { rerender };
    }
    return;
  }

  replyChainRefreshInFlight = true;
  replyChainRefreshAnchor = anchorId;
  lastReplyChainRefreshAt = Date.now();

  try {
    const previouslyKnownIds = new Set(
      Object.keys(store.state.messages.messages || {}).map(id => String(id))
    );

    const loaded = await store.dispatch('messages/refreshLoadedReplyChain', {
      messageId: anchorId,
    });

    await store.dispatch('messages/ingestNewlyDiscoveredMessages', {
      messages: loaded,
      previouslyKnownIds,
      autoMarkIfInBranch: true,
      notifyIfOffPath: false,
    });

    if (rerender && threadViewActive && messageId.value === anchorId) {
      await renderThread(true, true);
    }
  } catch (error) {
    console.error('[ThreadView] Failed to refresh reply chain:', error);
  } finally {
    replyChainRefreshInFlight = false;
    replyChainRefreshAnchor = null;
    const pending = replyChainRefreshPending;
    replyChainRefreshPending = null;
    if (pending && threadViewActive) {
      await refreshVisibleReplyChain(pending);
    }
  }
};

const onThreadPageVisible = () => {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (isLoadingThread.value || replyChainRefreshInFlight) return;
  if ((Date.now() - lastReplyChainRefreshAt) < REPLY_CHAIN_REFRESH_COOLDOWN_MS) return;
  refreshVisibleReplyChain({ rerender: true });
};

const isRefreshingLastMessage = computed(() => {
  const lastMessage = displayedMessages.value.length > 0 
    ? displayedMessages.value[displayedMessages.value.length - 1]
    : null;
    
  if (!lastMessage) return false;
  
  return isRefreshingMessage(lastMessage.id);
});


const loadReport = ref(null);

const sameMessageId = (message, id) => message && String(message.id) === String(id);

const missingRadiusIds = (centerId, radius) => {
  const getMsg = (id) => store.getters['messages/getMessage'](id);
  const visited = new Set();
  const queue = [{ id: centerId, depthUp: 0, depthDown: 0 }];
  const neededIds = new Set([centerId]);
  while (queue.length) {
    const { id, depthUp, depthDown } = queue.shift();
    if (!id || visited.has(id)) continue;
    visited.add(id);
    const msg = getMsg(id);
    if (!msg) continue;
    if (depthUp < radius && msg.parent_id) {
      neededIds.add(msg.parent_id);
      queue.push({ id: msg.parent_id, depthUp: depthUp + 1, depthDown });
    }
    if (depthDown < radius && Array.isArray(msg.child_ids)) {
      for (const childId of msg.child_ids) {
        neededIds.add(childId);
        queue.push({ id: childId, depthUp, depthDown: depthDown + 1 });
      }
    }
  }
  return [...neededIds].filter(id => !getMsg(id));
};

const summarizeTraversal = (report, id) => ({
  ok: !!report?.ok,
  status: report?.status || 0,
  detail: report?.detail || null,
  count: Array.isArray(report?.messages) ? report.messages.length : 0,
  hasCenter: Array.isArray(report?.messages) && report.messages.some(message => sameMessageId(message, id)),
});

const describeRequest = (label, request) => {
  if (!request) return `${label}: not requested`;
  if (request.skipped) return `${label}: skipped (${request.reason})`;
  const center = request.hasCenter ? 'includes this message' : 'does not include this message';
  const status = request.ok ? `ok ${request.status}` : `failed ${request.status || 'network'}`;
  const detail = request.detail ? ` — ${request.detail}` : '';
  return `${label}: ${status}, ${request.count} messages, ${center}${detail}`;
};

const formatLoadReport = (trace) => [
  `open: ${trace.reason}`,
  `navigation: ${trace.navigation}`,
  `id: ${trace.id}`,
  `viewer: ${trace.uid || 'anonymous'}`,
  `cached before request: ${trace.cached ? 'yes' : 'no'}`,
  describeRequest('radius', trace.radius),
  describeRequest('direct', trace.direct),
  `in store after: ${trace.inStore ? 'yes' : 'no'}`,
  `visible branch: ${trace.branchLength} (contains id: ${trace.branchHasCenter ? 'yes' : 'no'})`,
  trace.error ? `error: ${trace.error}` : null,
].filter(Boolean).join('\n');

const loadReportText = computed(() => loadReport.value ? formatLoadReport(loadReport.value) : '');

const loadInitialContent = async (targetMessageId, reason = 'mount') => {
  if (!targetMessageId) {
    console.error('[ThreadView] Cannot load initial content: No target message ID provided');
    return;
  }

  const navigationEntry = performance.getEntriesByType?.('navigation')?.[0];
  const trace = {
    reason,
    navigation: reason === 'route' ? 'client' : (navigationEntry?.type || 'unknown'),
    id: String(targetMessageId),
    uid: store.getters['auth/user']?.uid || null,
    cached: !!store.getters['messages/getMessage'](targetMessageId),
    radius: null,
    direct: null,
    inStore: false,
    branchLength: 0,
    branchHasCenter: false,
    error: null,
  };

  try {
    const walkIds = store.state.messages.contextView?.ids;
    const keepWalk = Array.isArray(walkIds)
      && walkIds.some((id) => String(id) === String(targetMessageId));
    if (!keepWalk) store.commit('messages/CLEAR_CONTEXT_VIEW');
    beginPageSession();
    isContainerVisible.value = false;
    shouldShowMarkers.value = false;
    isLoadingThread.value = true;
    hasInitiallyScrolled.value = false;

    const missing = missingRadiusIds(targetMessageId, LOAD_RADIUS);
    let radiusOk = false;
    if (missing.length === 0) {
      trace.radius = { skipped: true, reason: 'cached radius already in the store' };
      radiusOk = true;
    } else {
      const radius = await store.dispatch('messages/loadTraversalReport', {
        messageId: targetMessageId,
        up_depth: LOAD_RADIUS,
        down_depth: LOAD_RADIUS,
        get_replies: true,
        get_children: true,
      });
      trace.radius = summarizeTraversal(radius, targetMessageId);
      radiusOk = trace.radius.ok;
    }

    if (!store.getters['messages/getMessage'](targetMessageId)) {
      const direct = await store.dispatch('messages/loadTraversalReport', {
        messageId: targetMessageId,
        up_depth: 0,
        down_depth: 0,
        get_replies: true,
        get_children: true,
      });
      trace.direct = summarizeTraversal(direct, targetMessageId);
    }

    const center = store.getters['messages/getMessage'](targetMessageId);
    const cached = store.state.messages.messages;
    if (
      center
      && (
        missingVisibleHop(center, cached, 'up', LOAD_RADIUS)
        || missingVisibleHop(center, cached, 'down', LOAD_RADIUS)
      )
    ) {
      await store.dispatch('messages/loadDefaultPath', {
        messageId: targetMessageId,
        up: LOAD_RADIUS,
        down: LOAD_RADIUS,
      });
    }

    if (!store.state.messages.contextView) {
      store.commit('messages/CLEAR_ANNOTATION_BRANCH_CHILD', targetMessageId);
      await store.dispatch('messages/ensureAnnotationAncestors', targetMessageId);
    }

    await nextTick();
    await store.dispatch('messages/prepareBranchPath', targetMessageId);

    if (!radiusOk && store.getters['messages/getMessage'](targetMessageId)) {
      await refreshVisibleReplyChain({ rerender: false });
    }
  } catch (error) {
    trace.error = error?.message || String(error);
    console.error('[ThreadView] Error loading initial content:', error);
    reportError(store, error, {
      persistent: true,
      message: 'Failed to load thread.',
      code: 'thread_load_failed',
    });
    isContainerVisible.value = true;
  } finally {
    const branch = store.getters['messages/getDisplayedBranch'](targetMessageId) || [];
    trace.inStore = !!store.getters['messages/getMessage'](targetMessageId);
    trace.branchLength = branch.length;
    trace.branchHasCenter = branch.some(message => sameMessageId(message, targetMessageId));
    loadReport.value = trace;
    if (!trace.error && store.getters['ui/persistentError']?.code === 'thread_load_failed') {
      dismissPersistentError(store);
    }
    console.log('[ThreadView] load\n' + formatLoadReport(trace));

    // Restore any annotations that should be open when returning to this view,
    // after the old DOM has unmounted during isLoadingThread = true.
    const pendingOpen = store.getters['navigation/pendingOpenAnnotationIds'];
    if (Array.isArray(pendingOpen) && pendingOpen.length > 0) {
      store.commit('navigation/CLEAR_PENDING_OPEN_ANNOTATION_IDS');
      for (const id of pendingOpen) {
        store.commit('messages/SET_ANNOTATION_OPEN', { id, open: true });
      }
    }

    // Stamp before the first await so a visibility event during scroll setup
    // does not start a second walk of a thread that just loaded.
    isLoadingThread.value = false;
    lastReplyChainRefreshAt = Date.now();
    
    // Handle scroll positioning after content is rendered
    // ensureCorrectScroll will verify target is in visible branch before scrolling
    await ensureCorrectScroll();
    
    // Auto-mark visible branch messages as read after initial load
    if (targetMessageId) {
      store.dispatch('messages/markVisibleBranchAsRead', targetMessageId);
    }
  }
};

// Message selection and reply

// Set message for replying
const setReplyingTo = async (id) => {
  // If we were already replying to the same message, do nothing
  if (id === replyingToMessageId.value && isReplying.value) return;
  
  // Set the message as the one being replied to
  await store.dispatch('navigation/setReplyingTo', id);
  
  // Focus the reply box after setting up
  nextTick(() => {
    if (replyBox.value) {
      replyBox.value.focus();
    }
    
    // Store the position of the message being replied to for scroll tracking
    // but don't scroll to it
    updateReplyingToMessagePosition();
  });
};

// Update position info for the message being replied to
const updateReplyingToMessagePosition = () => {
  if (!replyingToMessageId.value) {
    messageBeingRepliedToRect.value = null;
    return;
  }
  
  // Find the message element
  const messageElement = document.querySelector(`[data-message-id="${replyingToMessageId.value}"]`);
  if (messageElement) {
    messageBeingRepliedToRect.value = messageElement.getBoundingClientRect();
  }
};

// Scroll mapping and navigator state
const currentTopIndex = ref(0);
const isUserScrollingMinimap = ref(false);
const scrollState = ref({ top: 0, viewportHeight: 0, totalHeight: 0 });
const messagePositions = ref([]); 

const updateMessageDimensions = () => {
  if (!messageList.value) return;
  const container = messageList.value;
  const nodes = container.querySelectorAll('.message-node');
  
  const newPositions = [];
  nodes.forEach((node) => {
    const id = node.getAttribute('data-message-id');
    const content = node.querySelector('.message-content') || node;
    
    newPositions.push({
      id,
      top: node.offsetTop,
      height: node.offsetHeight,
      width: content.offsetWidth
    });
  });
  
  messagePositions.value = newPositions;
  scrollState.value.totalHeight = container.scrollHeight;
  scrollState.value.viewportHeight = container.clientHeight;
};

const handleScroll = () => {
  if (!messageList.value) return;
  const container = messageList.value;
  
  updateReplyingToMessagePosition();
  
  scrollState.value.top = container.scrollTop;
  scrollState.value.viewportHeight = container.clientHeight;
  scrollState.value.totalHeight = container.scrollHeight;

  if (!isUserScrollingMinimap.value) {
    const viewportCenter = container.scrollTop + (container.clientHeight / 2);
    const nodes = container.querySelectorAll('.message-node');
    for (let i = 0; i < nodes.length; i++) {
      const nodeTop = nodes[i].offsetTop;
      const nodeBottom = nodeTop + nodes[i].offsetHeight;
      if (viewportCenter >= nodeTop && viewportCenter <= nodeBottom) {
        currentTopIndex.value = i;
        break;
      }
    }
  }

  // Original distance check for reply box
  if (messageBeingRepliedToRect.value) {
    const containerRectForReply = messageList.value.getBoundingClientRect();
    const messageRect = messageBeingRepliedToRect.value;
    const distanceFromTop = messageRect.bottom - containerRectForReply.top;
    const distanceFromBottom = containerRectForReply.bottom - messageRect.top;
    if (distanceFromTop < -2400 || distanceFromBottom < -600) {
      store.dispatch('navigation/clearReplyingTo');
    }
  }
  lastScrollPosition.value = container.scrollTop;
};


let heightObserver = null;
const setupHeightObserver = () => {
  if (!messageList.value) return;
  heightObserver = new ResizeObserver(() => {
    updateMessageDimensions();
  });
  heightObserver.observe(messageList.value);
  const nodes = messageList.value.querySelectorAll('.message-node');
  nodes.forEach(n => heightObserver.observe(n));
};


// Check if branch has changed and clear replying if so
const checkBranchChange = () => {
  if (!displayedMessages.value || displayedMessages.value.length === 0) return;
  
  const currentFirstMessageId = displayedMessages.value[0]?.id;
  
  // If first message in branch changed, we've switched branches
  if (lastBranchFirstMessageId.value && 
      currentFirstMessageId && 
      lastBranchFirstMessageId.value !== currentFirstMessageId) {
    // Only clear replying state when branch changes if we're not loading more messages
    if (topBoundary.value.phase !== 'loading' && bottomBoundary.value.phase !== 'loading') {
      store.dispatch('navigation/clearReplyingTo');
    }
  }
  
  // Update first message ID
  lastBranchFirstMessageId.value = currentFirstMessageId;
};
  
// Watch for branch changes
watch(displayedMessages, () => {
  checkBranchChange();
}, { deep: true });

watch(replyingToMessageId, (id) => {
  if (id != null) expandFunctionGroupsContaining(id);
});

// The edge moved (page, sibling, or a reply appended onto a dead-end). Take one
// new snapshot. A fetch in flight owns the record until it settles.
watch(
  () => {
    const messages = displayedMessages.value;
    return [
      messages[0]?.id ?? null,
      messages.length ? messages[messages.length - 1].id : null,
    ];
  },
  ([head, tail], previous) => {
    const cleared = releaseContextViewIfBranchLeft();
    const [previousHead, previousTail] = previous || [null, null];
    if ((cleared || (head != null && !sameEdgeId(head, previousHead))) && topBoundary.value.phase !== 'loading') {
      topBoundary.value = snapshotUp(displayedMessages.value);
    }
    if ((cleared || (tail != null && !sameEdgeId(tail, previousTail))) && bottomBoundary.value.phase !== 'loading') {
      bottomBoundary.value = snapshotDown(displayedMessages.value);
    }
  }
);

watch(() => store.state.messages.contextView, () => {
  if (topBoundary.value.phase === 'loading' || bottomBoundary.value.phase === 'loading') return;
  topBoundary.value = snapshotUp(displayedMessages.value);
  bottomBoundary.value = snapshotDown(displayedMessages.value);
});

// Watch for direct message refresh trigger (for sent messages)
watch(() => store.state.messages.directMessagesLastUpdated, (newVal, oldVal) => {
  if (newVal !== oldVal) {
    console.log(`[ThreadView] Direct messages refresh triggered, re-rendering thread`);
    renderThread(true, true);
  }
});

// Handle container click to clear replying if clicked outside of messages
const handleContainerClick = (event) => {
  // Check if the click is directly on the container (not on a message)
  // We need to check if the clicked element or any of its parents have the message-node class
  let target = event.target;
  let isMessageNode = false;
  
  // Walk up the DOM tree to check for message-node class
  while (target && target !== event.currentTarget) {
    if (target.classList && (target.classList.contains('message-node') || target.classList.contains('function-group') || target.classList.contains('function-group-toggle') || target.classList.contains('group-sibling-hint') || target.classList.contains('nav-button'))) {
      isMessageNode = true;
      break;
    }
    target = target.parentElement;
  }
  
  // If click is not on a message node, clear both reply and selection
  if (!isMessageNode) {
    if (replyingToMessageId.value) {
      store.dispatch('navigation/clearReplyingTo');
    }
    if (isSelectionMode.value) {
      store.dispatch('navigation/exitSelectionMode');
    }
  }
};

// Selection mode methods
const handleMessageSelection = (messageId) => {
  store.dispatch('navigation/toggleMessageSelection', messageId);
};

const exitSelectionMode = () => {
  store.dispatch('navigation/exitSelectionMode');
};

  const copySelectedMessages = () => {
    if (selectedMessageIds.value.length === 0) return;
  
  try {
    // Get all messages in the current branch to check for gaps
    const branchMessages = displayedMessages.value;
    
    const messagesToCopy = selectedMessageIds.value
      .map(id => store.getters['messages/getMessage'](id))
      .filter(Boolean) // Remove any null/undefined messages
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)); // Sort by timestamp
    
    if (messagesToCopy.length === 0) return;
    
    // Format messages for copying with gap detection
    const formattedText = messagesToCopy.reduce((acc, message, index) => {
      // Format the current message
      const userTag = getAuthorUserTag(message);
      const tagPart = userTag ? `(@${userTag})` : '';
      const header = `${getAuthorDisplayName(message)} ${tagPart}, ${new Date(message.timestamp).toLocaleString()} (${messageUrl(message.id)})`;
      const messageText = `${header}\n\n${contentText(message.content)}`;
      
      // If this is the first message, just add it
      if (index === 0) {
        return messageText;
      }
      
      // Find positions of current and previous messages in the branch
      const currentPos = branchMessages.findIndex(m => m.id === message.id);
      const prevPos = branchMessages.findIndex(m => m.id === messagesToCopy[index - 1].id);

      // Add separator based on whether messages are consecutive
      const separator = currentPos - prevPos > 1 ? '\n\n---\n\n...\n\n---\n\n' : '\n\n---\n\n';
      return acc + separator + messageText;
    }, '');
    
    navigator.clipboard.writeText(formattedText)
      .then(() => {
        console.log('Selected messages copied to clipboard');
        isCopied.value = true;
        setTimeout(() => {
          isCopied.value = false;
        }, 1000);
      })
      .catch(err => {
        console.error('Failed to copy selected messages: ', err);
      });
  } catch (error) {
    console.error('Error copying selected messages:', error);
  }
  };

  const copyThread = () => {
    if (!displayedMessages.value || displayedMessages.value.length === 0) return;

    try {
      dismissMobileKeyboard();

      const formattedText = displayedMessages.value
        .map((message) => {
          const userTag = getAuthorUserTag(message) || 'unknown';
          const displayName = getAuthorDisplayName(message);
          const datetime = new Date(message.timestamp).toLocaleString();
          const content = contentText(message.content);
          return `[${datetime}] ${displayName} (@${userTag}): ${content}`;
        })
        .join('\n\n');

      navigator.clipboard
        .writeText(formattedText)
        .then(() => {
          isThreadCopied.value = true;
          setTimeout(() => {
            isThreadCopied.value = false;
          }, 1000);
        })
        .catch((err) => {
          console.error('Failed to copy thread: ', err);
        });
    } catch (error) {
      console.error('Error copying thread:', error);
    }
  };

const confirmDeleteMessage = (message) => {
  dismissMobileKeyboard();
  store.dispatch('ui/showDeleteConfirm', message);
};

const handleShowLinks = (message) => {
  dismissMobileKeyboard();
  linksModalMessage.value = message;
  showLinksModal.value = true;
};

const closeLinksModal = () => {
  showLinksModal.value = false;
  linksModalMessage.value = null;
};

// When a stitch is created at the top or bottom of the visible thread, load
// just that single stitched message and clip on its far side so its own
// ancestors/replies do not auto-load until the user clicks to view them.
const handleLinksCreated = async ({ direction, sourceMessageId, links } = {}) => {
  if (!links?.length || displayedMessages.value.length === 0) return;
  const head = displayedMessages.value[0];
  const tail = displayedMessages.value[displayedMessages.value.length - 1];

  const isTop = direction === 'incoming' && sameEdgeId(sourceMessageId, head?.id);
  const isBottom = direction === 'outgoing' && sameEdgeId(sourceMessageId, tail?.id);
  if (!isTop && !isBottom) return;

  const firstLink = links[0];
  const targetId = isTop ? firstLink.messageIdFrom : firstLink.messageIdTo;
  if (!targetId) return;
  if (displayedMessages.value.some(m => sameEdgeId(m.id, targetId))) return;

  const boundaryMsg = isTop ? head : tail;
  const anchor = isTop ? captureVisibleAnchor() : null;

  try {
    await store.dispatch('messages/loadMessage', targetId);
    const target = storedMessage(targetId);
    if (!target) return;

    if (isTop) {
      store.commit('messages/CLEAR_BRANCH_CLIP', { messageId: boundaryMsg.id, side: 'above' });
      store.commit('messages/CLEAR_BRANCH_CLIP', { messageId: target.id, side: 'below' });
      const hiddenParentId = boundaryClipHiddenId(target, 'above');
      if (hiddenParentId) {
        store.commit('messages/SET_BRANCH_CLIP', {
          messageId: target.id,
          side: 'above',
          hiddenId: hiddenParentId,
        });
      }
      store.commit('messages/SET_BRANCH_LINK', { parentId: target.id, childId: boundaryMsg.id });
    } else {
      store.commit('messages/CLEAR_BRANCH_CLIP', { messageId: boundaryMsg.id, side: 'below' });
      store.commit('messages/CLEAR_BRANCH_CLIP', { messageId: target.id, side: 'above' });
      const hiddenChildId = boundaryClipHiddenId(target, 'below');
      if (hiddenChildId) {
        store.commit('messages/SET_BRANCH_CLIP', {
          messageId: target.id,
          side: 'below',
          hiddenId: hiddenChildId,
        });
      }
      store.commit('messages/SET_BRANCH_LINK', { parentId: boundaryMsg.id, childId: target.id });
    }

    const leave = await endContextWalk(boundaryMsg.id);
    if (leave === 'navigated') return;

    await store.dispatch('messages/prepareBranchPath', boundaryMsg.id);
    await renderThread(true, true);
    if (isTop) {
      await restoreVisibleAnchor(anchor);
      topBoundary.value = snapshotUp(displayedMessages.value);
    } else {
      bottomBoundary.value = snapshotDown(displayedMessages.value);
    }
  } catch (err) {
    console.error('[ThreadView] Failed to load newly stitched message:', err);
  }
};

// Recipients modal methods
const closeRecipientsModal = () => {
  store.dispatch('navigation/hideRecipientsModal');
};

const handleAddRecipients = async (recipients, addToContextualMessages = true) => {
  
  
  if (!recipients || recipients.length === 0) {
    
    recipientsModalRef.value?.onAddRecipientsError(new Error('No recipients provided'));
    return;
  }

  try {
    const messageId = recipientsModalMessageId.value;
    if (!messageId) {
      console.error('[ThreadView] No message ID for adding recipients');
      recipientsModalRef.value?.onAddRecipientsError(new Error('No message ID provided'));
      return;
    }

    // Staged-card bell. Missing notify means notify (string tags have no flag).
    const wantsNotify = (r) => !r || typeof r !== 'object' || r.notify !== false;

    // The message itself is always granted. The toggle also grants the messages
    // that will be sent as this notification's context. Those grants stay silent
    // so one origin ping is the notification.
    const contextEntries = store.getters['messages/notificationContext'](messageId) || [];
    const contextMessages = store.getters['messages/notificationGrantMessages'](messageId) || [];
    const accessRecipients = recipients.map(r => ({
      ...(typeof r === 'string' ? { user_tag: r } : r),
      notify: addToContextualMessages ? false : wantsNotify(r),
    }));

    if (addToContextualMessages) {
      const targets = [{ id: messageId }, ...contextMessages];
      const additions = await addRecipientsToMessagesExcludingAuthored(targets, accessRecipients);
      await store.dispatch('messages/appendLoadedRecipients', additions);
    } else {
      await MessageService.addRecipientsToMessage(messageId, accessRecipients);
    }

    const notifyRecipients = addToContextualMessages ? recipients.filter(wantsNotify) : [];
    if (notifyRecipients.length > 0) {
      const pingRecipients = notifyRecipients.map(r => {
        if (typeof r === 'string') return r;
        if (!r || typeof r !== 'object') return r;

        const user_tag = r.user_tag ?? r.userTag;
        const uid = r.uid;
        const bot_version_id = r.bot_version_id ?? r.botVersionId;

        // Preserve bot version selection for bots-service routing.
        if (bot_version_id && user_tag) {
          return { user_tag, uid, bot_version_id };
        }

        // Fall back to whatever identity we have.
        return user_tag || uid;
      });

      console.log('[ThreadView] pingRecipients payload (preserve bot_version_id)', pingRecipients);
      
      const context = contextEntries.length > 0 ? contextEntries : null;
      await MessageService.pingMessage(messageId, pingRecipients, context);
    }

    // The branch grant already updated messages on screen. A single-message add
    // still reloads that message.
    if (!addToContextualMessages) {
      await store.dispatch('messages/refreshLoadedAncestors', {
        messageId: messageId,
        get_replies: true,
        get_children: true,
      });
    }
    
    // Signal completion to the modal
    recipientsModalRef.value?.onAddRecipientsComplete();
    
  } catch (error) {
    console.error('[ThreadView] Error adding recipients:', error);
    // Signal error to the modal
    recipientsModalRef.value?.onAddRecipientsError(error);
  }
};

const handleRecipientRemoved = (recipientUid) => {
  
};

const deleteMessage = async (options) => {
  if (!messageToDelete.value || isDeleting.value) return;
  
  const deletedId = messageToDelete.value.id;
  const deleteDescendants = options?.deleteDescendants || false;
  
  try {
    // Set deleting state to true
    isDeleting.value = true;

    await store.dispatch('messages/deleteMessage', { messageId: deletedId, deleteDescendants });
    
    // Hide confirmation modal after successful deletion
    store.commit('ui/SET_DELETE_CONFIRM', { show: false, message: null });

    // If we deleted the currently centered message, navigate back to previous route (message list)
    if (String(deletedId) === String(messageId.value)) {
      store.commit('navigation/SET_LAST_DELETED_MESSAGE_ID', deletedId);
      const prevRoute = store.getters['navigation/previousRoute'];
      const fallback = '/inbox';
      router.push(prevRoute || fallback);
      return;
    }

    // Otherwise, remain in thread view
    
  } catch (error) {
    console.error('Error deleting message:', error);
    
    // Provide specific error message for cascade delete scenarios
    let errorMessage = 'Failed to delete message';
    
    if (error.response?.status === 404) {
      errorMessage = 'This message has already been deleted (likely when its parent was deleted)';
      // Hide confirmation modal and navigate away since the message is already gone
      store.commit('ui/SET_DELETE_CONFIRM', { show: false, message: null });
      store.commit('navigation/SET_LAST_DELETED_MESSAGE_ID', deletedId);
      // Navigate back since the current thread no longer exists
      const prevRoute = store.getters['navigation/previousRoute'];
      const defaultRoute = '/feed';
      router.push(prevRoute || defaultRoute);
    } else if (error.response?.status === 403) {
      errorMessage = 'You do not have permission to delete this message';
    } else if (error.message) {
      errorMessage = 'Failed to delete message: ' + error.message;
    }
    
    store.commit('ui/SET_ERROR', errorMessage);
  } finally {
    // Reset deleting state
    isDeleting.value = false;
  }
};

// Display helpers
const getLoadedRepliesCount = (parentId) => {
  // Get the message first
  const message = store.getters['messages/getMessage'](parentId);
  
  // If the message has child_ids, use that
  if (message && message.child_ids && Array.isArray(message.child_ids)) {
    return message.child_ids.length;
  }
  
  // Fall back to old implementation
  return store.getters['messages/getChildIds'](parentId).length;
};

const getTotalRepliesCount = (parentId) => {
  // Get the message first
  const message = store.getters['messages/getMessage'](parentId);
  
  // If the message has child_ids, use that as the definitive count
  if (message && message.child_ids && Array.isArray(message.child_ids)) {
    return message.child_ids.length;
  }
  
  // Fall back to the store getter which handles both old and new cases
  return store.getters['messages/getReplyCount'](parentId);
};

// Leave the context walk and stand on standId. A different route reloads that
// message's successor orbit. The caller continues only when the route stays.
const endContextWalk = async (standId) => {
  if (!store.state.messages.contextView) return 'inactive';
  store.commit('messages/CLEAR_CONTEXT_VIEW');
  if (standId != null && String(standId) !== String(messageId.value)) {
    const nav = route.name
      ? { name: route.name, params: { ...route.params, id: standId }, query: { ...route.query } }
      : { path: `/messages/${standId}`, query: { ...route.query } };
    await router.push(nav);
    return 'navigated';
  }
  return 'cleared';
};

// Update loadMoreParents function to maintain scroll position relative to existing content
const loadMoreParents = async () => {
  const boundary = topBoundary.value;
  if (boundary.phase !== 'idle' && boundary.phase !== 'error') return;
  const requestedEdgeId = boundary.edgeId ?? displayedMessages.value[0]?.id;
  if (requestedEdgeId == null) return;
  const generation = pageGeneration;
  topBoundary.value = { edgeId: requestedEdgeId, phase: 'loading' };
  try {
    // We need to find a reference message that's currently visible
    // to maintain its position after new content is loaded
    const messageNodes = document.querySelectorAll('.message-node');
    let referenceMessage = null;
    let referenceMessageRect = null;
    
    // Find the first message that's at least partially visible in the viewport
    if (messageNodes.length > 0) {
      const containerRect = messageList.value.getBoundingClientRect();
      
      for (const node of messageNodes) {
        const nodeRect = node.getBoundingClientRect();
        // Check if the node is at least partially visible in the container
        if (nodeRect.bottom > containerRect.top && nodeRect.top < containerRect.bottom) {
          referenceMessage = node;
          referenceMessageRect = nodeRect;
          // Store distance from top of viewport
          referenceMessage.dataset.distanceFromTop = nodeRect.top - containerRect.top;
          break;
        }
      }
      
      
    }
    
    const firstMessageId = requestedEdgeId;
    const leave = await endContextWalk(requestedEdgeId);
    if (leave === 'navigated' || generation !== pageGeneration) return;

    const head = store.getters['messages/getMessage'](requestedEdgeId);
    const parentId = head && resolvedBranchParent(head);
    const parentIsReply = parentId && sameEdgeId(parentId, head.parent_id);
    if (parentId && !parentIsReply && !storedMessage(parentId)) {
      await store.dispatch('messages/loadDefaultPath', {
        messageId: requestedEdgeId,
        up: LOAD_RADIUS,
        down: 0,
      });
    } else {
      await store.dispatch('messages/loadMessageBranchUp', {
        messageId: requestedEdgeId,
        depth: LOAD_RADIUS
      });
    }
    
    // Re-align branch path so newly loaded parents point down to the previous root
    if (firstMessageId) {
      await store.dispatch('messages/prepareBranchPath', firstMessageId);
    }
    
    // Render thread but preserve scroll position AND branch path
    await renderThread(true, true);
    
    // Auto-mark newly visible messages as read (only new messages from parent loading)
    if (firstMessageId && displayedMessages.value.length > 0) {
      
      store.dispatch('messages/markVisibleBranchAsRead', displayedMessages.value[0].id);
    }
    
    // After rendering, if we had a reference message, restore its relative position
    if (messageList.value && referenceMessage) {
      // Wait for DOM to settle
      await nextTick();
      
      // Find the same message element after re-rendering
      const messageId = referenceMessage.getAttribute('data-message-id');
      const newReferenceMessage = document.querySelector(`.message-node[data-message-id="${messageId}"]`);
      
      if (newReferenceMessage) {
        const containerRect = messageList.value.getBoundingClientRect();
        const newNodeRect = newReferenceMessage.getBoundingClientRect();
        const distanceFromTop = parseFloat(referenceMessage.dataset.distanceFromTop);
        
        // Calculate the new scroll position to maintain the same relative position
        const currentDistance = newNodeRect.top - containerRect.top;
        const adjustment = currentDistance - distanceFromTop;
        
        if (Math.abs(adjustment) > 5) { // Only adjust if difference is significant
          messageList.value.scrollTop += adjustment;
        }
      }
    }
    if (generation !== pageGeneration) return;
    topBoundary.value = settleUp(requestedEdgeId);
  } catch (error) {
    console.error('[ThreadView] Failed to load earlier messages:', error);
    if (generation !== pageGeneration) return;
    topBoundary.value = { edgeId: requestedEdgeId, phase: 'error' };
  }
};

// Update loadMoreChildren function to mark messages as read
const loadMoreChildren = async () => {
  const boundary = bottomBoundary.value;
  if (boundary.phase !== 'idle' && boundary.phase !== 'error') return;
  const messages = displayedMessages.value;
  const requestedEdgeId = boundary.edgeId ?? (messages.length ? messages[messages.length - 1].id : null);
  if (requestedEdgeId == null) return;
  const generation = pageGeneration;
  bottomBoundary.value = { edgeId: requestedEdgeId, phase: 'loading' };
  try {
    // Capture current scroll position
    const scrollPosition = messageList.value ? messageList.value.scrollTop : 0;
    const lastMessageId = requestedEdgeId;
    const leave = await endContextWalk(requestedEdgeId);
    if (leave === 'navigated' || generation !== pageGeneration) return;

    const tail = store.getters['messages/getMessage'](requestedEdgeId);
    const nextId = tail && visibleOutgoingId(tail);
    const nextIsReply = nextId && (tail.child_ids || []).some(id => sameEdgeId(id, nextId));
    if (nextId && !nextIsReply && !storedMessage(nextId)) {
      await store.dispatch('messages/loadDefaultPath', {
        messageId: requestedEdgeId,
        up: 0,
        down: LOAD_RADIUS,
      });
      await store.dispatch('messages/prepareBranchPath', requestedEdgeId);
    } else {
      await store.dispatch('messages/loadMessageBranchDown', {
        messageId: requestedEdgeId,
        depth: LOAD_RADIUS
      });
    }
    
    
    // Render thread but preserve scroll position AND branch path
    await renderThread(true, true);
    
    // Auto-mark newly visible messages as read (only new messages from children loading)
    if (lastMessageId && displayedMessages.value.length > 0) {
      
      store.dispatch('messages/markVisibleBranchAsRead', displayedMessages.value[0].id);
    }
    
    // After rendering, restore scroll position - no adjustment needed for bottom loading
    if (messageList.value) {
      messageList.value.scrollTop = scrollPosition;
    }
    if (generation !== pageGeneration) return;
    bottomBoundary.value = settleDown(requestedEdgeId);
  } catch (error) {
    console.error('[ThreadView] Failed to load later messages:', error);
    if (generation !== pageGeneration) return;
    bottomBoundary.value = { edgeId: requestedEdgeId, phase: 'error' };
  }
};

// Helper function to find the end of branch message
const findEndOfBranchMessage = () => {
  if (!displayedMessages.value || displayedMessages.value.length === 0) {
    return null;
  }
  
  // Get the last message in the displayed chain
  const lastMessage = displayedMessages.value[displayedMessages.value.length - 1];
  return lastMessage;
};

// Lifecycle hooks
onMounted(async () => {
  threadViewActive = true;
  document.addEventListener('visibilitychange', onThreadPageVisible);
  window.addEventListener('pageshow', onThreadPageVisible);

  // Enable thread view mode for auto-marking messages as read
  store.commit('messages/SET_THREAD_VIEW_MODE', true);
  
  // Wait for auth to be ready before proceeding
  if (!isAuthReady.value) {
    await new Promise((resolve) => {
      const unwatch = store.watch(
        () => store.getters['auth/authReady'],
        (newValue) => {
          if (newValue) {
            unwatch();
            resolve();
          }
        }
      );
    });
  }
  
  if (messageId.value) {
    await loadInitialContent(messageId.value, 'mount');
    nextTick(() => {
      setupHeightObserver();
    });
  }
  
  if (messageList.value) {
    messageList.value.addEventListener('scroll', handleScroll);
  }
});

onBeforeUnmount(() => {
  threadViewActive = false;
  if (threadRiseTimer) {
    clearTimeout(threadRiseTimer);
    threadRiseTimer = null;
  }
  if (heightObserver) {
    heightObserver.disconnect();
    heightObserver = null;
  }
  store.commit('messages/SET_THREAD_VIEW_MODE', false);
  // Context is a session inside this view. The next entry follows the
  // clicked message the same way every other open does.
  store.commit('messages/CLEAR_CONTEXT_VIEW');
  if (unsubscribeMessages) {
    unsubscribeMessages();
    unsubscribeMessages = null;
  }
  store.dispatch('navigation/exitSelectionMode');
  store.dispatch('navigation/clearReplyingTo');
  store.dispatch('navigation/closeActiveActionBar');
  if (websocketDebounceTimer.value) {
    clearTimeout(websocketDebounceTimer.value);
    websocketDebounceTimer.value = null;
  }
  if (messageList.value) {
    messageList.value.removeEventListener('scroll', handleScroll);
  }
  document.removeEventListener('visibilitychange', onThreadPageVisible);
  window.removeEventListener('pageshow', onThreadPageVisible);
});

// Watch for route changes
watch(messageId, async (newId, oldId) => {
  if (newId) {
    if (suppressRouteReload.value) {
      suppressRouteReload.value = false;
      console.log('[ThreadView] load skipped', { reason: 'route', id: String(newId), from: oldId ? String(oldId) : null, suppressRouteReload: true });
      return;
    }
    if (isSelectionMode.value) {
      store.dispatch('navigation/exitSelectionMode');
    }
    isContainerVisible.value = false;
    shouldShowMarkers.value = false;
    await loadInitialContent(newId, 'route');
  }
});

// Watch for branch changes
watch(() => displayedMessages.value.length > 0 ? displayedMessages.value[0].id : null, (newFirstMessageId, oldFirstMessageId) => {
  if (newFirstMessageId && oldFirstMessageId && newFirstMessageId !== oldFirstMessageId) {
    store.dispatch('messages/markVisibleBranchAsRead', newFirstMessageId);
  }
});

// Watch for login while on this view
watch(() => store.getters['auth/user'], async (newUser, oldUser) => {
  if (!oldUser && newUser && messageId.value) {
    try {
      await store.dispatch('messages/loadMessageRadius', {
        messageId: messageId.value,
        radius: LOAD_RADIUS
      });
      await store.dispatch('messages/prepareBranchPath', messageId.value);
      await nextTick();
      await renderThread(true, true);
      store.dispatch('messages/markVisibleBranchAsRead', messageId.value);
    } catch (e) {
      console.error('[ThreadView] Error hydrating after login:', e);
    }
  }
});

// Profile modal methods
const openProfileModal = (scrollTo) => {
  if (user.value) {
    profileScrollTo.value = typeof scrollTo === 'string' ? scrollTo : '';
    isProfileModalOpen.value = true;
  }
};

const closeProfileModal = () => {
  isProfileModalOpen.value = false;
  profileScrollTo.value = '';
};

const cancelContextView = async () => {
  const standId = messageId.value;
  const leave = await endContextWalk(standId);
  if (leave !== 'cleared') return;
  if (standId) {
    await store.dispatch('messages/prepareBranchPath', standId);
  }
  await renderThread(false, true);
};

const contextLabel = computed(() => {
  const anchorId = store.state.messages.contextView?.anchorId;
  if (!anchorId) return '';
  const anchor = storedMessage(anchorId);
  const text = contentText(anchor?.content).replace(/\s+/g, ' ').trim();
  if (!text) return String(anchorId);
  return text.length > 42 ? `${text.slice(0, 42)}…` : text;
});

const topContextActionLabel = computed(() => {
  const head = displayedMessages.value[0];
  if (head?.branch_clip_parent) return 'View earlier messages';
  const count = earlierParentIds(head).length;
  if (!count) return '';
  return count === 1 ? 'Load earlier message' : `Load ${count} earlier messages`;
});

const bottomContextActionLabel = computed(() => {
  const tail = displayedMessages.value[displayedMessages.value.length - 1];
  if (tail?.branch_clip_child) return 'View later messages';
  const anchorId = store.state.messages.contextView?.anchorId;
  if (!tail || !anchorId || !sameEdgeId(tail.id, anchorId)) return '';
  const count = continuationIds(tail, (id) => !storedMessage(id)).length;
  if (!count) return '';
  return count === 1 ? 'Load continuation' : `Load ${count} continuations`;
});

const releaseContextViewIfBranchLeft = () => {
  const view = store.state.messages.contextView;
  if (!view?.anchorId) return false;
  const anchor = storedMessage(view.anchorId);
  if (!anchor) {
    store.commit('messages/CLEAR_CONTEXT_VIEW');
    return true;
  }
  const visibleIds = displayedMessages.value.map(message => message.id);
  if (!visibleIds.length) return false;
  const walkIds = activeContextWalk(view) || [];
  const sameWalk = visibleIds.length === walkIds.length
    && visibleIds.every((id, index) => String(id) === String(walkIds[index]));
  if (sameWalk) return false;
  store.commit('messages/CLEAR_CONTEXT_VIEW');
  return true;
};

const topStitchCount = computed(() => {
  if (displayedMessages.value.length === 0) return 0;
  const first = displayedMessages.value[0];
  // The first row is the end of the upward walk, so none of its stitch parents
  // are already the displayed parent. Count loaded neighbors too: a stitch
  // between two cached messages still needs the branch switch.
  return uniqueIds(first.stitch_parent_ids).length;
});

// The first row's origin switcher repeats the top marker. Scroll-up, a load in
// flight, a failed load, "Load stitches", and "Load earlier messages" already
// own that edge. A bare "Beginning of thread" has no incoming edge to switch.
const showOriginSwitcherOnFirstMessage = computed(() => {
  if (topBoundary.value.phase !== 'exhausted') return false;
  if (topStitchCount.value > 0) return false;
  if (topContextActionLabel.value) return false;
  return true;
});

const showLinkSwitchersPref = computed(() => !!store.state.ui.showLinkSwitchers);

function showOriginSwitcherAt(index) {
  return showLinkSwitchersPref.value && (index > 0 || showOriginSwitcherOnFirstMessage.value);
}

const bottomStitchCount = computed(() => {
  if (displayedMessages.value.length === 0) return 0;
  const last = displayedMessages.value[displayedMessages.value.length - 1];
  return uniqueIds(last.stitch_child_ids).length;
});

const handleLoadContextBoundary = async (position) => {
  if (displayedMessages.value.length === 0) return;
  const boundary = position === 'top' ? topBoundary : bottomBoundary;
  if (boundary.value.phase === 'loading') return;

  const head = displayedMessages.value[0];
  const tail = displayedMessages.value[displayedMessages.value.length - 1];
  const edgeId = position === 'top' ? head.id : tail.id;
  const generation = pageGeneration;
  boundary.value = { edgeId, phase: 'loading' };

  const restoreBoundary = () => {
    if (generation !== pageGeneration) return;
    boundary.value = position === 'top'
      ? snapshotUp(displayedMessages.value)
      : snapshotDown(displayedMessages.value);
  };

  try {
    const edge = position === 'top' ? head : tail;
    const side = position === 'top' ? 'above' : 'below';
    const held = side === 'above' ? edge?.branch_clip_parent : edge?.branch_clip_child;
    if (held) {
      const anchor = captureVisibleAnchor();
      if (!storedMessage(held)) {
        if (side === 'above') {
          const parentId = resolvedBranchParent(edge);
          if (parentId && !sameEdgeId(parentId, edge.parent_id)) {
            await store.dispatch('messages/loadDefaultPath', {
              messageId: edge.id,
              up: LOAD_RADIUS,
              down: 0,
            });
          } else {
            await store.dispatch('messages/loadMessageBranchUp', {
              messageId: edge.id,
              depth: LOAD_RADIUS,
            });
          }
        } else {
          const nextId = visibleOutgoingId(edge);
          const nextIsReply = nextId && (edge.child_ids || []).some(id => sameEdgeId(id, nextId));
          if (nextId && !nextIsReply && !storedMessage(nextId)) {
            await store.dispatch('messages/loadDefaultPath', {
              messageId: edge.id,
              up: 0,
              down: LOAD_RADIUS,
            });
          } else {
            await store.dispatch('messages/loadMessageBranchDown', {
              messageId: edge.id,
              depth: LOAD_RADIUS,
            });
          }
        }
        if (generation !== pageGeneration) return;
        await store.dispatch('messages/prepareBranchPath', edge.id);
      }
      store.commit('messages/CLEAR_BRANCH_CLIP', { messageId: edge.id, side });
      if (generation !== pageGeneration) return;
      await renderThread(true, true);
      await restoreVisibleAnchor(anchor);
      restoreBoundary();
      return;
    }

    if (position === 'top') {
      const targetId = earlierParentIds(head)[0];
      if (!targetId) {
        restoreBoundary();
        return;
      }
      if (!storedMessage(targetId)) {
        await store.dispatch('messages/loadMessageRadius', { messageId: targetId, radius: LOAD_RADIUS });
      }
      if (generation !== pageGeneration) return;
      if (!storedMessage(targetId)) {
        throw new Error('Could not load the earlier message');
      }
      store.commit('messages/SET_BRANCH_PARENT', { messageId: head.id, parentId: targetId });
      const leave = await endContextWalk(head.id);
      if (leave === 'navigated' || generation !== pageGeneration) return;
      await store.dispatch('messages/prepareBranchPath', head.id);
    } else {
      const targetId = continuationIds(tail, (id) => !storedMessage(id))[0];
      if (!targetId) {
        restoreBoundary();
        return;
      }
      if (!storedMessage(targetId)) {
        await store.dispatch('messages/loadMessage', targetId);
      }
      if (generation !== pageGeneration) return;
      if (!storedMessage(targetId)) {
        throw new Error('Could not load the continuation');
      }
      store.commit('messages/SET_BRANCH_LINK', { parentId: tail.id, childId: targetId });
      const leave = await endContextWalk(tail.id);
      if (leave === 'navigated' || generation !== pageGeneration) return;
      await store.dispatch('messages/prepareBranchPath', tail.id);
    }

    if (generation !== pageGeneration) return;
    await renderThread(true, true);
    restoreBoundary();
  } catch (err) {
    console.error('[ThreadView] Failed to load context boundary:', err);
    if (generation !== pageGeneration) return;
    reportError(store, err, {
      message: err?.message || 'Could not load the next message',
    });
    restoreBoundary();
  }
};

const handleLoadStitchBoundary = async (position) => {
  if (displayedMessages.value.length === 0) return;
  
  const msg = position === 'top' 
    ? displayedMessages.value[0] 
    : displayedMessages.value[displayedMessages.value.length - 1];
    
  const stitchIds = uniqueIds(position === 'top'
    ? msg.stitch_parent_ids
    : msg.stitch_child_ids);
    
  if (stitchIds.length === 0) return;
  
  // Primary target to switch the branch to
  const targetId = stitchIds[0];
  
  // Load ALL stitch neighbors at this boundary so the LinkSwitcher works immediately for all origins
  const unloadIds = stitchIds.filter(id => !store.getters['messages/getMessage'](id));
  if (unloadIds.length > 0) {
    try {
      // Load all individual messages first
      await Promise.all(unloadIds.map(id => store.dispatch('messages/loadMessage', id)));
      
      // For the specific target we are switching to, load its radius so the thread has context
      await store.dispatch('messages/loadMessageRadius', { messageId: targetId, radius: LOAD_RADIUS });
    } catch (err) {
      console.error(`[ThreadView] Failed to load stitch targets:`, err);
      return;
    }
  }
  
  if (position === 'top') {
    store.commit('messages/SET_BRANCH_PARENT', { messageId: msg.id, parentId: targetId });
  } else {
    store.commit('messages/SET_BRANCH_CHILD', { messageId: msg.id, childId: targetId });
  }

  const leave = await endContextWalk(msg.id);
  if (leave === 'navigated') return;

  await store.dispatch('messages/prepareBranchPath', msg.id);
  
  // Refresh view
  await renderThread(true, true);
};

// Snappy Animator: Custom ease-out scroll for high-performance feel
const snappyScrollTo = (targetTop, duration = 200) => {
  if (!messageList.value) return;
  const container = messageList.value;
  const start = container.scrollTop;
  const change = targetTop - start;
  const startTime = performance.now();

  const animate = (currentTime) => {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    
    // Quad Ease Out: progress * (2 - progress)
    const ease = progress * (2 - progress);
    container.scrollTop = start + (change * ease);

    if (progress < 1) {
      requestAnimationFrame(animate);
    }
  };
  requestAnimationFrame(animate);
};

const handleNavigatorScrollDelta = (delta) => {
  if (!messageList.value) return;
  const target = messageList.value.scrollTop + delta;
  snappyScrollTo(target, 150); // Faster duration for wheel micro-scrolls
};

const handleNavigatorJump = (msgId) => {
  if (!messageList.value) return;
  const node = messageList.value.querySelector(`[data-message-id="${msgId}"]`);
  if (node) {
    const target = node.offsetTop - 70;
    snappyScrollTo(target, 250); // Slightly longer for big jumps
  }
};

</script>

<style scoped>
.thread-view {
  display: flex;
  flex-direction: column;
  height: var(--app-height, 100vh);
  width: 100%;
  max-width: 100%;
  min-width: 0;
  position: relative;
  overflow: visible;
}

/* Styles for the scroll anchor - make it invisible */
.scroll-anchor {
  display: none;
}

.thread-layout-wrapper {
  display: flex;
  flex: 1;
  width: 100%;
  overflow: hidden;
  position: relative;
  justify-content: center;
}

.messages-container {
  /* Branch navigator hidden: was flex 70% / width 70% */
  flex: 1 1 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center; /* Center MessageNode components horizontally */
  width: 100%;
  padding-left: 20px;
  padding-right: 20px;
  padding-bottom: calc(100px + 25vh); /* Add space at bottom for the reply box plus a screen's worth of scrollable space */
  gap: 10px; /* Space between messages */
  /* Keep scrollbar width stable so layout doesn't appear to shrink/grow
     when branch selection changes the amount of content. */
  overflow-y: scroll;
  scrollbar-gutter: stable;
  overflow-x: hidden;
  position: relative;
  justify-content: flex-start;
  scroll-behavior: auto;
}

.messages-container.compact {
  gap: 8px;
}

/*
.navigator-container {
  flex: 0 0 30%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  pointer-events: none;
  z-index: 5;
}

.navigator-container > * {
  pointer-events: auto;
}
*/

/* On very wide screens, keep the thread content from expanding too much */
@media (min-width: 1280px) {
  .messages-container {
    flex: 1 1 auto;
    max-width: 1000px;
    width: 100%;
    margin-left: auto;
    margin-right: auto;
    padding-left: 20px;
    padding-right: 20px;
  }
}

/* Media query for mobile responsiveness - moved to consolidated section below */

.auth-loading,
.loading-indicator,
.error-message,
.not-found {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 200px;
  color: var(--color-text-secondary);
  text-align: center;
  gap: var(--space-sm);
}

.thread-loading-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-bottom: 6vh;
  pointer-events: none;
  z-index: 15;
}

.thread-loading-fade-enter-active {
  transition:
    opacity 180ms ease-out,
    transform 180ms ease-out;
}

.thread-loading-fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.thread-loading-fade-leave-active {
  transition:
    opacity 340ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 340ms cubic-bezier(0.16, 1, 0.3, 1);
}

.thread-loading-fade-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.985);
}

.loading-word {
  font-size: 1.05rem;
  font-weight: 500;
  letter-spacing: 0.04em;
  background-image: linear-gradient(
    106deg,
    rgba(243, 236, 220, 0.28) 0%,
    rgba(243, 236, 220, 0.28) 32%,
    rgba(255, 252, 239, 0.72) 44%,
    rgba(255, 252, 239, 1) 50%,
    rgba(255, 252, 239, 0.72) 56%,
    rgba(243, 236, 220, 0.28) 68%,
    rgba(243, 236, 220, 0.28) 100%
  );
  background-size: 300% 100%;
  background-position: 100% 0%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: thread-text-brightness-sweep 2.1s cubic-bezier(0.37, 0, 0.63, 1) infinite;
}

@keyframes thread-text-brightness-sweep {
  0% { background-position: 100% 0%; }
  100% { background-position: 0% 0%; }
}

.messages-container.is-rising {
  animation: thread-rise-in 640ms cubic-bezier(0.16, 1, 0.3, 1) 40ms both;
  will-change: transform, opacity;
}

@keyframes thread-rise-in {
  0% {
    opacity: 0;
    transform: translate3d(0, calc(100vh + 40px), 0);
  }
  32% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .loading-word {
    animation: none;
    background-image: none;
    color: var(--color-text-secondary);
  }
  .messages-container.is-rising {
    animation: none;
  }
}

.not-found {
  height: auto;
  min-height: 200px;
  padding: 24px 16px;
}

.not-found-hint {
  margin: 0;
  max-width: 36rem;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  line-height: 1.45;
}

.not-found-trace {
  margin: 0;
  max-width: 40rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  text-align: left;
}



/* Thread markers and loading indicators */
.thread-begin-marker {
  margin-bottom: 20px;
}

.thread-end-marker {
  margin-top: 20px;
  margin-bottom: 20px;
}

.loading-spinner {
  width: 24px;
  height: 24px;
  border: 4px solid var(--color-border);
  border-top: 4px solid var(--color-primary);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

.loading-text {
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
}

.parent-loading-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin-top: 20px;
}

.message-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: 15px 0;
  padding: 20px;
  background-color: var(--color-surface);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}

/* Update reply box styles to add animation */
.reply-box {
  transition: transform 0.3s ease-out;
  transform: translateY(0);
}

  .reply-box-hidden {
    transform: translateY(100%);
  }

  /* Update the reply-box-container positioning to overlay on the messages */
  .reply-box-container {
    position: fixed;
    bottom: 20px;
  left: 0;
  right: 0;
  z-index: 10;
  padding: 0 40px; /* Add horizontal padding to match the design */
}

@media (max-width: 1024px) {
  .messages-container {
    flex: 0 0 100%;
    width: 100%;
    padding-left: 8px;
    padding-right: 8px;
  }
  .navigator-container {
    display: none;
  }
}

  @media (max-width: 768px) {
  .messages-container {
    padding-bottom: calc(120px + 100vh); /* More space for the reply box on mobile plus a screen's worth of scrollable space */
    gap: 8px; /* Tighter space between messages on small screens */
    align-items: stretch; /* Let MessageNodes fill width on small screens */
  }

  .messages-container.compact {
    gap: 6px;
  }
  
    .reply-box-container {
      padding: 0 16px; /* Reduce padding on mobile */
      bottom: 10px; /* Position slightly higher on mobile */
      z-index: 10; /* Lower than the header controls (z-index 50) */
    }

  /* Make the reply box take up more width on mobile */
  .reply-box {
    width: 100%;
  }
  
  
}

  @media (max-width: 480px) {
  .messages-container {
    padding-left: 4px; /* Minimal padding for thread content */
    padding-right: 4px;
    padding-bottom: calc(130px + 100vh); /* Minimal padding plus a screen's worth of scrollable space */
    gap: 8px; /* Further reduce space between messages on very small screens */
    align-items: stretch; /* Full width on very small screens */
  }
  
    .reply-box-container {
      padding: 0 8px; /* Further reduce on very narrow screens */
      bottom: 5px;
    }

  
}
</style>
