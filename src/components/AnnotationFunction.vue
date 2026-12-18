<template>
  <div class="annotation-function">
    <div class="annotation-function-head">
      <button
        type="button"
        class="annotation-function-toggle"
        :aria-expanded="open ? 'true' : 'false'"
        @click.stop="open = !open"
      >
        <svg class="chevron" :class="{ 'is-open': open }" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5 L11 8 L6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="annotation-function-label">
          <span class="kind">{{ kind }}<template v-if="displayName">:</template></span>
          <span v-if="displayName" class="name"> {{ displayName }}</span>
          <span v-if="authorLabel" class="author">{{ authorLabel }}</span>
        </span>
      </button>
      <span v-if="$slots.actions" class="annotation-function-actions">
        <slot name="actions" />
      </span>
    </div>
    <pre
      v-show="open"
      ref="codeRef"
      class="annotation-function-code"
      :class="{ fades: codeFades }"
      role="button"
      tabindex="0"
      :aria-label="`Show full ${label}`"
      @click.stop="showModal = true"
      @keydown.enter.prevent="showModal = true"
      @keydown.space.prevent="showModal = true"
    >{{ code }}</pre>
    <teleport to="body">
      <div v-if="showModal" class="annotation-function-modal-overlay" @click.self="showModal = false">
        <div class="annotation-function-modal" role="dialog" aria-modal="true" :aria-label="label">
          <div class="annotation-function-modal-header">
            <h3>{{ label }}</h3>
            <button type="button" class="annotation-function-modal-close" aria-label="Close" @click="showModal = false">✕</button>
          </div>
          <pre class="annotation-function-modal-body">{{ code }}</pre>
        </div>
      </div>
    </teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useStore } from 'vuex'
import { getAuthorDisplayName } from '../utils/messageCompat.js'
import {
  functionCallName,
  functionCode,
  functionKind,
  functionLabel,
  functionResponseName
} from '../utils/functionMessage.js'

const props = defineProps({
  message: { type: Object, required: true },
  showAuthor: { type: Boolean, default: false }
})

const store = useStore()
const open = ref(false)
const showModal = ref(false)
const codeFades = ref(false)
const codeRef = ref(null)

const parentMessage = computed(() => {
  const parentId = props.message?.parent_id
  if (!parentId) return null
  return store.getters['messages/getMessage'](parentId)
})

const kind = computed(() => functionKind(props.message))
const displayName = computed(() => (
  props.message?.type === 'function_invocation'
    ? functionCallName(props.message?.content)
    : functionResponseName(props.message, parentMessage.value)
))
const label = computed(() => functionLabel(props.message, parentMessage.value))
const code = computed(() => functionCode(props.message, parentMessage.value))

const authorLabel = computed(() => {
  if (!props.showAuthor) return ''
  const imported = props.message?.import_info?.display_name
  if (typeof imported === 'string' && imported.trim()) return imported.trim()
  if (!props.message?.author) return ''
  const name = getAuthorDisplayName(props.message)
  return name && name !== 'Unknown' ? name : ''
})

function updateFade() {
  const el = codeRef.value
  if (!el || !open.value) {
    codeFades.value = false
    return
  }
  codeFades.value = el.scrollHeight > el.clientHeight + 1
}

function onKeydown(event) {
  if (event.key === 'Escape' && showModal.value) showModal.value = false
}

watch([open, code], async () => {
  if (!open.value) return
  await nextTick()
  updateFade()
})

onMounted(() => {
  window.addEventListener('resize', updateFade)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateFade)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.annotation-function {
  min-width: 0;
  font-size: 0.9rem;
}

.annotation-function-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.annotation-function-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font: inherit;
  font-size: inherit;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.chevron {
  flex: none;
  width: 12px;
  height: 12px;
  transition: transform 0.18s ease;
}

.chevron.is-open {
  transform: rotate(90deg);
}

.annotation-function-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kind {
  color: var(--color-text-secondary);
}

.name {
  color: var(--color-text);
}

.author {
  margin-left: 8px;
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
}

.annotation-function-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
  margin-left: auto;
}

.annotation-function-code {
  margin: 4px 0 0 18px;
  background: var(--color-code-background, #252526);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.4;
  color: var(--color-code-text, #d4d4d4);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: calc(1.4em * 4 + 12px);
  overflow: hidden;
  cursor: pointer;
}

.annotation-function-code:hover {
  border-color: #555;
}

.annotation-function-code.fades {
  -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 1.6em), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 1.6em), transparent 100%);
}

.annotation-function-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  z-index: 1000;
}

.annotation-function-modal {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  width: min(720px, 100%);
  max-height: min(70vh, 640px);
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
}

.annotation-function-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px;
  border-bottom: 1px solid var(--color-border);
}

.annotation-function-modal-header h3 {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.annotation-function-modal-close {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
}

.annotation-function-modal-close:hover {
  background: var(--color-hover-overlay);
  color: var(--color-text);
}

.annotation-function-modal-body {
  overflow: auto;
  min-height: 0;
  margin: 0;
  padding: 16px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace;
  font-size: 13px;
  line-height: 1.45;
  color: var(--color-code-text, #d4d4d4);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
