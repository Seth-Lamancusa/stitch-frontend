<template>
  <div
    v-if="(annotation || loadingContent) && !unavailable"
    class="annotation-card"
    :class="{ 'is-open': open }"
    @mouseover="onPointerOver"
    @mouseleave="hover = false"
  >
    <button
      type="button"
      class="annotation-toggle"
      :aria-expanded="open ? 'true' : 'false'"
      @click.stop="toggle"
    >
      <svg class="chevron" :class="{ 'is-open': open }" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 3.5 L11 8 L6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="annotation-label">annotation</span>
      <span v-if="!open && loadingContent" class="annotation-loading">Loading</span>
      <span v-else-if="!open && preview" class="annotation-preview">{{ preview }}</span>
    </button>
    <div v-if="open" class="annotation-expanded">
      <p v-if="loadingContent" class="annotation-loading annotation-loading--block" aria-live="polite">Loading</p>
      <template v-else>
      <div class="annotation-author">
        <UserDisplay
          :user="authorView(annotation).user"
          :display-name="authorView(annotation).displayName"
          :user-tag="authorView(annotation).userTag"
          :show-tag="authorView(annotation).showTag"
          :is-current-user="authorView(annotation).isCurrentUser"
          :is-bot="authorView(annotation).isBot"
          :is-imported="authorView(annotation).imported"
          name-class="annotation-author-name"
          tag-class="annotation-author-tag"
          variant="message"
          :title="authorView(annotation).title"
        />
        <span
          v-if="authorView(annotation).imported"
          class="imported-badge"
          :title="authorView(annotation).badgeTitle"
        >
          via <UserDisplay
            :display-name="authorView(annotation).importerTag"
            :user-tag="authorView(annotation).importerTag"
            :show-tag="false"
            variant="badge"
            size="xs"
          />
          <a
            v-if="authorView(annotation).sourceUrl"
            :href="authorView(annotation).sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="import-source-link"
          >🔗</a>
        </span>
        <span class="annotation-author-actions">
          <button
            v-if="canInteract"
            type="button"
            class="annotation-recipients"
            :title="recipientsLabel(annotation)"
            :aria-label="recipientsLabel(annotation)"
            @click.stop="openRecipients(annotation)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="5.5" cy="5" r="2" fill="currentColor"/>
              <circle cx="11" cy="5.6" r="1.5" fill="currentColor"/>
              <path fill="currentColor" d="M1.4 12.6c.35-2.15 2.15-3.4 4.1-3.4s3.75 1.25 4.1 3.4H1.4zm7.3-1.15c.35-.2.85-.35 1.45-.35 1.45 0 2.7.85 3.15 2.5h-3.4c-.2-.85-.7-1.55-1.2-2.15z"/>
            </svg>
            <span v-if="recipientCount(annotation) != null">{{ recipientCount(annotation) }}</span>
          </button>
          <button
            type="button"
            class="annotation-open-thread"
            title="Open in thread"
            aria-label="Open in thread"
            @click.stop="openInThread(annotation)"
          >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M3 8h9.5M8.5 4.25 12.75 8 8.5 11.75" />
          </svg>
        </button>
        </span>
      </div>
      <div class="annotation-text">
        <template v-if="isFunctionMessage(annotation)">
          <AnnotationFunction :message="annotation" />
          <AnnotatedBody
            :message="annotation"
            :render-parts="false"
            :options="options"
            :can-annotate="canAnnotate"
            :pin-controls="pinControls"
            :depth="depth + 1"
          />
        </template>
        <AnnotatedBody
          v-else
          :message="annotation"
          :options="options"
          :can-annotate="canAnnotate"
          :pin-controls="pinControls"
          :depth="depth + 1"
        />
      </div>
      <template v-for="block in replyBlocks" :key="blockKey(block)">
      <div
        v-if="block.kind === 'function-group'"
        class="annotation-reply annotation-fn-run"
      >
        <button
          type="button"
          class="annotation-fn-run-toggle"
          :aria-expanded="groupOpen(block) ? 'true' : 'false'"
          @click.stop="toggleGroup(block)"
        >
          <svg class="chevron" :class="{ 'is-open': groupOpen(block) }" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3.5 L11 8 L6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>{{ block.label }}</span>
        </button>
        <div v-if="groupOpen(block)" class="annotation-fn-run-items">
          <div v-for="reply in block.messages" :key="reply.id">
          <AnnotationFunction
            :message="reply"
            show-author
          >
            <template #actions>
              <button
                v-if="canInteract"
                type="button"
                class="annotation-recipients"
                :title="recipientsLabel(reply)"
                :aria-label="recipientsLabel(reply)"
                @click.stop="openRecipients(reply)"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="5.5" cy="5" r="2" fill="currentColor"/>
                  <circle cx="11" cy="5.6" r="1.5" fill="currentColor"/>
                  <path fill="currentColor" d="M1.4 12.6c.35-2.15 2.15-3.4 4.1-3.4s3.75 1.25 4.1 3.4H1.4zm7.3-1.15c.35-.2.85-.35 1.45-.35 1.45 0 2.7.85 3.15 2.5h-3.4c-.2-.85-.7-1.55-1.2-2.15z"/>
                </svg>
                <span v-if="recipientCount(reply) != null">{{ recipientCount(reply) }}</span>
              </button>
              <button
                type="button"
                class="annotation-open-thread"
                title="Open in thread"
                aria-label="Open in thread"
                @click.stop="openInThread(reply)"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M3 8h9.5M8.5 4.25 12.75 8 8.5 11.75" />
                </svg>
              </button>
            </template>
          </AnnotationFunction>
          <AnnotatedBody
            :message="reply"
            :render-parts="false"
            :options="options"
            :can-annotate="canAnnotate"
            :pin-controls="pinControls"
            :depth="depth + 1"
          />
          </div>
        </div>
      </div>
      <div
        v-else
        class="annotation-reply"
      >
        <div class="annotation-author">
          <UserDisplay
            :user="authorView(block.message).user"
            :display-name="authorView(block.message).displayName"
            :user-tag="authorView(block.message).userTag"
            :show-tag="authorView(block.message).showTag"
            :is-current-user="authorView(block.message).isCurrentUser"
            :is-bot="authorView(block.message).isBot"
            :is-imported="authorView(block.message).imported"
            name-class="annotation-author-name"
            tag-class="annotation-author-tag"
            variant="message"
            :title="authorView(block.message).title"
          />
          <span
            v-if="authorView(block.message).imported"
            class="imported-badge"
            :title="authorView(block.message).badgeTitle"
          >
            via <UserDisplay
              :display-name="authorView(block.message).importerTag"
              :user-tag="authorView(block.message).importerTag"
              :show-tag="false"
              variant="badge"
              size="xs"
            />
            <a
              v-if="authorView(block.message).sourceUrl"
              :href="authorView(block.message).sourceUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="import-source-link"
            >🔗</a>
          </span>
          <span class="annotation-author-actions">
            <button
              v-if="canInteract"
              type="button"
              class="annotation-recipients"
              :title="recipientsLabel(block.message)"
              :aria-label="recipientsLabel(block.message)"
              @click.stop="openRecipients(block.message)"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="5.5" cy="5" r="2" fill="currentColor"/>
                <circle cx="11" cy="5.6" r="1.5" fill="currentColor"/>
                <path fill="currentColor" d="M1.4 12.6c.35-2.15 2.15-3.4 4.1-3.4s3.75 1.25 4.1 3.4H1.4zm7.3-1.15c.35-.2.85-.35 1.45-.35 1.45 0 2.7.85 3.15 2.5h-3.4c-.2-.85-.7-1.55-1.2-2.15z"/>
              </svg>
              <span v-if="recipientCount(block.message) != null">{{ recipientCount(block.message) }}</span>
            </button>
            <button
              type="button"
              class="annotation-open-thread"
              title="Open in thread"
              aria-label="Open in thread"
              @click.stop="openInThread(block.message)"
            >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M3 8h9.5M8.5 4.25 12.75 8 8.5 11.75" />
            </svg>
          </button>
          </span>
        </div>
        <div class="annotation-text">
          <template v-if="isFunctionMessage(block.message)">
            <AnnotationFunction :message="block.message" />
            <AnnotatedBody
              :message="block.message"
              :render-parts="false"
              :options="options"
              :can-annotate="canAnnotate"
              :pin-controls="pinControls"
              :depth="depth + 1"
            />
          </template>
          <AnnotatedBody
            v-else-if="replyHasParts(block.message)"
            :message="block.message"
            :options="options"
            :can-annotate="canAnnotate"
            :pin-controls="pinControls"
            :depth="depth + 1"
          />
          <template v-else>
            <formatted-content :content="replyContent(block.message)" :options="options" />
            <AnnotatedBody
              :message="block.message"
              :render-parts="false"
              :options="options"
              :can-annotate="canAnnotate"
              :pin-controls="pinControls"
              :depth="depth + 1"
            />
          </template>
        </div>
      </div>
      </template>
      <p v-if="loadingReplies" class="annotation-loading annotation-loading--block" aria-live="polite">Loading replies</p>
      <p v-if="typingCue" class="annotation-typing" aria-live="polite">{{ typingCue }}</p>
      </template>
    </div>
    <div
      v-if="canDelete"
      class="annotation-toolbar"
      :class="{ 'is-visible': showToolbar }"
    >
      <button
        v-if="canDelete"
        type="button"
        class="annotation-delete"
        :class="{ 'is-confirm': confirming }"
        :disabled="deleting"
        :title="deleteLabel"
        :aria-label="deleteLabel"
        @click.stop="onDelete"
      >
        <svg v-if="confirming" viewBox="0 0 16 16" aria-hidden="true">
          <path fill="currentColor" d="M6.1 11.2 3.4 8.5l-1 1 3.7 3.7 7.5-7.5-1-1z" />
        </svg>
        <svg v-else viewBox="0 0 16 16" aria-hidden="true">
          <path fill="currentColor" d="M2.5 1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1H3v9a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V4h.5a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H10a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1H2.5zm3 4a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 .5-.5zM8 5a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7A.5.5 0 0 1 8 5zm3 .5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 1 0z" />
        </svg>
      </button>
    </div>
    <p v-if="deleteError" class="annotation-delete-error">{{ deleteError }}</p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useStore } from 'vuex'
import AnnotatedBody from './AnnotatedBody.vue'
import AnnotationFunction from './AnnotationFunction.vue'
import FormattedContent from './FormattedContent/index.vue'
import UserDisplay from './common/UserDisplay.vue'
import { contentText, getAuthorDisplayName, getAuthorUserTag, isAuthorBot, isCurrentUserAuthor } from '../utils/messageCompat.js'
import { continuationChain, continuationId, displayParts, previewLine } from '../utils/annotations.js'
import { conversationSpineRows, functionLabel, isFunctionMessage } from '../utils/functionMessage.js'
import { typingLabel } from '../utils/typingCues.js'
import { dismissMobileKeyboard } from '../utils/mobileKeyboard.js'
import { captureThreadSnapshot } from '../utils/threadNavigation.js'

const CHAIN_LIMIT = 100

const props = defineProps({
  annotationId: { type: String, required: true },
  options: { type: Object, default: () => ({}) },
  canAnnotate: { type: Boolean, default: false },
  pinControls: { type: Boolean, default: false },
  depth: { type: Number, default: 0 }
})

const store = useStore()
const router = useRouter()
const open = ref(!!store.state.messages.openAnnotationIds?.[props.annotationId])
const hover = ref(false)
const confirming = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const loadingReplies = ref(false)
const loadingContent = ref(false)
const openFunctionGroups = ref(new Set())

const unavailable = computed(() => !!store.state.messages.unavailableAnnotationIds?.[props.annotationId])
const annotation = computed(() => store.getters['messages/getMessage'](props.annotationId))
const currentUser = computed(() => store.getters['auth/user'])
const preview = computed(() => {
  const message = annotation.value
  if (!message) return ''
  if (isFunctionMessage(message)) {
    const parent = message.parent_id
      ? store.getters['messages/getMessage'](message.parent_id)
      : null
    return functionLabel(message, parent)
  }
  return previewLine(message.content)
})

function authorView(message) {
  const info = message?.import_info
  const imported = !!info
  const userTag = imported ? null : getAuthorUserTag(message)
  return {
    imported,
    displayName: imported ? info.display_name : getAuthorDisplayName(message),
    userTag,
    showTag: !imported && !!userTag,
    isCurrentUser: isCurrentUserAuthor(message, currentUser.value),
    isBot: isAuthorBot(message),
    user: imported ? null : message?.author || null,
    title: botTitle(message),
    badgeTitle: importedTitle(info),
    importerTag: info?.importer_user_tag,
    sourceUrl: info?.source_url || ''
  }
}

function botTitle(message) {
  if (!isAuthorBot(message)) return undefined
  const versionId = message?.author?.bot_version_id
  if (!versionId) return 'No version available'
  const versions = Array.isArray(message.author?.available_versions)
    ? message.author.available_versions
    : []
  const match = versions.find((version) => version && version.id === versionId)
  if (match?.label) return `Bot version: ${match.label}`
  const fallback = versions.find((version) => version && version.default === true)
  if (fallback?.label) return `Bot version: ${fallback.label}`
  return `Bot version: ${versionId}`
}

function importedTitle(info) {
  const importer = info?.importer_user_tag || 'user'
  const platform = typeof info?.source_platform === 'string' ? info.source_platform.trim() : ''
  return platform ? `Imported by ${importer} from ${platform}` : `Imported by ${importer}`
}
const replyChain = computed(() => {
  if (!open.value || !annotation.value) return []
  return continuationChain(
    annotation.value,
    (id) => store.getters['messages/getMessage'](id),
    CHAIN_LIMIT
  )
})

const replyBlocks = computed(() => conversationSpineRows(replyChain.value))

function blockKey(block) {
  if (block.kind === 'function-group') return `fn:${block.messages[0]?.id}`
  return block.message?.id
}

function groupOpen(block) {
  return openFunctionGroups.value.has(blockKey(block))
}

function toggleGroup(block) {
  const key = blockKey(block)
  const next = new Set(openFunctionGroups.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openFunctionGroups.value = next
}

// Cues arrive on the socket keyed by the message being replied to. A reply to
// this annotation, or to a reply already on this chain, is that message.
const typingCue = computed(() => {
  if (!open.value || !annotation.value) return ''
  const ids = [annotation.value.id, ...replyChain.value.map((message) => message.id)]
  const seen = new Set()
  const authors = []
  for (const id of ids) {
    for (const author of store.getters['typing/authorsAt'](id) || []) {
      const key = author?.uid
      if (!key || seen.has(key)) continue
      seen.add(key)
      authors.push(author)
    }
  }
  return typingLabel(authors)
})

let loadToken = 0
let contentToken = 0

watch(() => props.annotationId, (id) => {
  contentToken += 1
  const token = contentToken
  if (!id || unavailable.value || store.getters['messages/getMessage'](id)) {
    loadingContent.value = false
    return
  }
  loadingContent.value = true
  store.dispatch('messages/ensureAnnotations', [id]).finally(() => {
    if (token === contentToken) loadingContent.value = false
  })
}, { immediate: true })

function replyHasParts(message) {
  return !!displayParts(message)
}

function replyContent(message) {
  return contentText(message?.content)
}

async function walkReplyChain(token, { quiet = false } = {}) {
  const rootId = props.annotationId
  if (token !== loadToken || !open.value || !rootId) return
  if (!quiet) loadingReplies.value = true
  try {
    await store.dispatch('messages/loadDefaultOutgoingChain', rootId)
  } finally {
    if (token === loadToken) loadingReplies.value = false
  }
}

onBeforeUnmount(() => {
  if (props.annotationId) {
    store.commit('messages/SET_ANNOTATION_OPEN', { id: props.annotationId, open: false })
  }
})

watch(
  () => !!store.state.messages.openAnnotationIds?.[props.annotationId],
  (isOpen) => {
    if (isOpen !== open.value) open.value = isOpen
  }
)

function loadOpenChain() {
  loadToken += 1
  const token = loadToken
  walkReplyChain(token).catch((error) => {
    console.error('[annotation] reply chain load failed', error)
  })
}

watch(open, (isOpen) => {
  if (props.annotationId) {
    store.commit('messages/SET_ANNOTATION_OPEN', { id: props.annotationId, open: isOpen })
  }
  if (!isOpen) {
    loadToken += 1
    loadingReplies.value = false
    return
  }
  loadOpenChain()
})

if (open.value) loadOpenChain()

// A pinged recipient answers as the next reply. Pull that message in once its id
// is on the chain and its body is not loaded yet.
watch(() => {
  if (!open.value || !annotation.value) return ''
  const tail = replyChain.value.length ? replyChain.value[replyChain.value.length - 1] : annotation.value
  const next = continuationId(tail)
  if (next == null) return ''
  return store.getters['messages/getMessage'](next) ? '' : String(next)
}, (missing) => {
  if (!missing) return
  const token = loadToken
  walkReplyChain(token, { quiet: true }).catch((error) => {
    console.error('[annotation] reply chain load failed', error)
  })
})

// Mark the expanded annotation and its rendered continuation chain as read.
watch(() => {
  if (!open.value) return []
  const ids = []
  if (annotation.value?.id != null) ids.push(annotation.value.id)
  for (const reply of replyChain.value) {
    if (reply?.id != null) ids.push(reply.id)
  }
  return ids
}, (ids) => {
  if (ids.length === 0) return
  store.dispatch('messages/batchMarkAsRead', ids)
}, { immediate: true })
const canInteract = computed(() => store.getters['auth/canInteract'])
const canDelete = computed(() => store.getters['auth/canDeleteMessage'](annotation.value))

function recipientCount(message) {
  const raw = message?.recipients
  if (!Array.isArray(raw)) return null
  const seen = new Set()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const key = item.uid || item.user_tag
    if (key) seen.add(String(key))
  }
  return seen.size
}

function recipientsLabel(message) {
  const count = recipientCount(message)
  if (count == null) return 'Add recipients'
  return `Add recipients, ${count}`
}

function openRecipients(message) {
  const id = message?.id
  if (!id || !canInteract.value) return
  dismissMobileKeyboard()
  const existing = Array.isArray(message.recipients) ? message.recipients : []
  store.dispatch('navigation/showRecipientsModal', {
    isPublic: false,
    isAddMode: true,
    existingRecipients: existing,
    messageId: id
  })
}
const showToolbar = computed(() => (
  hover.value || confirming.value || deleting.value || props.pinControls
))
const deleteLabel = computed(() => {
  if (deleting.value) return 'Deleting annotation'
  return confirming.value ? 'Confirm delete' : 'Delete annotation'
})

function onPointerOver(event) {
  hover.value = event.target.closest('.annotation-card') === event.currentTarget
}

function toggle() {
  confirming.value = false
  open.value = !open.value
}

async function openInThread(message) {
  const id = message?.id
  if (!id) return
  const currentRoute = router.currentRoute.value
  const currentId = currentRoute.params?.id
  if (String(currentId) === String(id)) return
  const fromSnapshot = captureThreadSnapshot({
    path: currentRoute.fullPath,
    contextView: store.state.messages.contextView,
    openAnnotationIds: store.state.messages.openAnnotationIds,
    extraOpenAnnotationId: props.annotationId,
    historyPosition: typeof window !== 'undefined' ? window.history.state?.position : null
  })
  try {
    store.commit('messages/CLEAR_CONTEXT_VIEW')
    if (fromSnapshot) store.dispatch('navigation/pushThreadBackEntry', fromSnapshot)
    await router.push(`/messages/${id}`)
  } catch (error) {
    console.error('[annotation] open in thread failed', error)
  }
}

async function onDelete() {
  if (deleting.value) return
  if (!confirming.value) {
    confirming.value = true
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    await store.dispatch('messages/deleteMessage', {
      messageId: props.annotationId,
      deleteDescendants: false
    })
  } catch (err) {
    deleteError.value = err?.message || 'Could not delete annotation'
    confirming.value = false
  } finally {
    deleting.value = false
  }
}
</script>

<style scoped>
.annotation-card {
  position: relative;
  margin: 12px 0 10px;
  padding: 6px 8px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: transparent;
}

.annotation-card:has(.annotation-toolbar.is-visible) .annotation-toggle {
  padding-right: 28px;
}

.annotation-toggle {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.chevron {
  flex: none;
  width: 12px;
  height: 12px;
  align-self: center;
  transition: transform 0.18s ease;
}

.chevron.is-open {
  transform: rotate(90deg);
}

.annotation-label {
  flex: none;
  letter-spacing: 0.02em;
}

.annotation-preview {
  min-width: 0;
  overflow: hidden;
  color: var(--color-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.annotation-expanded {
  margin-top: 6px;
}

.annotation-author {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 11px;
  margin-bottom: 6px;
  color: var(--color-text);
  font-size: var(--font-size-xs);
  letter-spacing: 0.01em;
}

.annotation-author :deep(.annotation-author-name) {
  font-weight: 600;
}

.annotation-author :deep(.annotation-author-tag) {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
}

.imported-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 2px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--color-hover-overlay);
  color: var(--color-text-secondary);
  font-size: 0.75rem;
  font-weight: 400;
  cursor: help;
}

.import-source-link {
  font-size: 0.8rem;
  text-decoration: none;
  opacity: 0.7;
}

.import-source-link:hover {
  opacity: 1;
}

.annotation-author-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  align-self: center;
}

.annotation-recipients,
.annotation-open-thread {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 2px;
  height: 18px;
  min-width: 18px;
  padding: 0 2px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
}

.annotation-recipients svg,
.annotation-open-thread svg {
  width: 12px;
  height: 12px;
}

.annotation-recipients:hover,
.annotation-open-thread:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.annotation-reply {
  margin-top: 10px;
}

.annotation-fn-run-toggle {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.annotation-fn-run-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
  padding-left: 12px;
}

.annotation-loading {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  animation: annotation-replies-pulse 1.4s ease-in-out infinite;
}

.annotation-loading--block {
  margin: 8px 0 2px;
}

.annotation-typing {
  margin: 8px 0 2px;
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  font-style: italic;
  line-height: 1.4;
  animation: annotation-replies-pulse 1.4s ease-in-out infinite;
}

@keyframes annotation-replies-pulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .annotation-loading,
  .annotation-typing {
    animation: none;
  }
}

.annotation-text {
  font-size: calc(var(--message-font-size, 1.125rem) - 0.25rem);
}

.annotation-card .annotation-text :deep(.formatted-content) {
  color: var(--color-text);
  font-size: calc(var(--message-font-size, 1.125rem) - 0.25rem);
}

/* Message rules use a 32px margin. Inside an annotation that gap dwarfs the
   smaller type, so keep a hairline and only a few pixels of space around it.
   Paragraph margins collapse with the rule, so pull those in too. */
.annotation-text :deep(hr) {
  height: 1px;
  margin: 4px 0;
}

.annotation-text :deep(p:has(+ hr)) {
  margin-bottom: 4px;
}

.annotation-text :deep(.message-parts > .message-part:not(:last-child)) {
  margin-bottom: 2px;
}

.annotation-toolbar {
  position: absolute;
  top: 0;
  right: 0;
  margin-top: 3px;
  margin-left: 4px;
  margin-right: 4px;
  z-index: 6;
  display: inline-flex;
  align-items: center;
  padding: 1px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.18s ease;
}

.annotation-toolbar.is-visible {
  opacity: 1;
  pointer-events: auto;
}

.annotation-delete {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: background-color 0.18s ease, color 0.18s ease;
}

.annotation-delete svg {
  width: 11px;
  height: 11px;
}

.annotation-delete:hover:not(:disabled) {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.annotation-delete.is-confirm,
.annotation-delete.is-confirm:hover:not(:disabled) {
  color: #e05a5a;
}

.annotation-delete:disabled {
  opacity: 0.6;
  cursor: default;
}

.annotation-delete-error {
  margin: 4px 0 0;
  color: #e05a5a;
  font-size: var(--font-size-xs);
}
</style>
