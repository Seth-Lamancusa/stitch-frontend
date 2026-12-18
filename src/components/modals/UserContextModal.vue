<template>
  <div v-if="isVisible" class="modal-overlay" @click.stop.self="closeModal">
    <div class="user-context-modal" @click.stop>
      <div class="modal-header">
        <h3>Context</h3>
        <div class="header-actions">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="openPicker"
          >
            + Add message
          </button>
          <button
            type="button"
            class="close-button"
            :disabled="busy"
            aria-label="Close"
            @click.stop="closeModal"
          >
            ×
          </button>
        </div>
      </div>

      <div class="modal-body">
        <p class="intro">Drag to reorder. Click any item to view full chain.</p>
        <div v-if="error && !showPicker" class="error-message">{{ error }}</div>

        <div v-if="loading" class="empty-state">Loading context…</div>
        <div v-else-if="!items.length" class="empty-state">
          No context messages yet.
        </div>
        <div v-else class="context-list">
          <div
            v-for="(item, idx) in items"
            :key="item.message_id"
            class="item-card"
            :class="{
              dragging: dragIndex === idx,
              'drag-over': dragOverIndex === idx && dragIndex !== idx
            }"
            draggable="true"
            @dragstart="onDragStart(idx)"
            @dragover.prevent="onDragOver(idx)"
            @dragleave="onDragLeave(idx)"
            @drop.prevent="onDrop(idx)"
            @dragend="onDragEnd"
          >
            <span class="drag-handle" title="Drag to reorder">⋮⋮</span>

            <div class="item-main">
              <MessagePreview
                :message="item.message"
                compact
                @navigate="() => openItem(item)"
              />
            </div>

            <div class="item-controls">
              <button
                type="button"
                class="chain-btn"
                :class="{ active: item.include_chain }"
                :disabled="busy"
                title="Toggle including default_outgoing continuation"
                @click="toggleChain(item)"
              >
                {{ chainLabel(item) }}
              </button>
              <button
                type="button"
                class="remove-btn"
                :disabled="busy"
                title="Remove"
                @click="removeItem(item)"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <SystemContextModal
      :isVisible="showPicker"
      :saving="busy"
      :error="pickerError"
      title="Add to context"
      description="Choose a saved message to add to your context."
      @close="showPicker = false"
      @select="addItem"
    />
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import MessagePreview from '../MessagePreview.vue';
import SystemContextModal from './SystemContextModal.vue';
import UserService from '@/services/UserService';

const props = defineProps({
  isVisible: { type: Boolean, default: false }
});

const emit = defineEmits(['close', 'navigate-walk', 'updated']);

const items = ref([]);
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const showPicker = ref(false);
const pickerError = ref('');

const dragIndex = ref(null);
const dragOverIndex = ref(null);

const applyResponse = (data) => {
  const next = Array.isArray(data?.items) ? data.items : [];
  items.value = next;
  emit('updated', next.length);
};

const errorText = (err, fallback) => {
  const detail = err?.response?.data?.detail || err?.message;
  if (detail === 'already_in_context') return 'That message is already in your context.';
  if (detail === 'context_message_not_visible') return 'That message is not visible from this account.';
  if (detail === 'user_context_full') return 'Context list is full.';
  return fallback;
};

const loadContext = async () => {
  loading.value = true;
  error.value = '';
  try {
    const data = await UserService.getUserContext({ expandChains: false });
    applyResponse(data);
  } catch (err) {
    error.value = errorText(err, 'Could not load context.');
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.isVisible,
  (open) => {
    if (open) {
      loadContext();
    } else {
      showPicker.value = false;
    }
  },
  { immediate: true }
);

const closeModal = () => {
  if (busy.value) return;
  emit('close');
};

const openPicker = () => {
  pickerError.value = '';
  showPicker.value = true;
};

const chainLabel = (item) => {
  if (!item.include_chain) return 'Single';
  const count = Array.isArray(item.chain_ids) && item.chain_ids.length
    ? item.chain_ids.length
    : 1;
  return `Chain · ${count}`;
};

const addItem = async (messageId) => {
  if (!messageId || busy.value) return;
  busy.value = true;
  pickerError.value = '';
  try {
    const data = await UserService.addUserContext(messageId, {
      includeChain: false,
      expandChains: false
    });
    applyResponse(data);
    showPicker.value = false;
  } catch (err) {
    pickerError.value = errorText(err, 'Could not add message.');
  } finally {
    busy.value = false;
  }
};

const toggleChain = async (item) => {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const data = await UserService.updateUserContextItem(item.message_id, {
      includeChain: !item.include_chain,
      expandChains: false
    });
    applyResponse(data);
  } catch (err) {
    error.value = errorText(err, 'Could not update chain setting.');
  } finally {
    busy.value = false;
  }
};

const removeItem = async (item) => {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const data = await UserService.removeUserContext(item.message_id, {
      expandChains: false
    });
    applyResponse(data);
  } catch (err) {
    error.value = errorText(err, 'Could not remove message.');
  } finally {
    busy.value = false;
  }
};

const onDragStart = (idx) => {
  dragIndex.value = idx;
};

const onDragOver = (idx) => {
  if (dragIndex.value !== null && dragIndex.value !== idx) {
    dragOverIndex.value = idx;
  }
};

const onDragLeave = (idx) => {
  if (dragOverIndex.value === idx) {
    dragOverIndex.value = null;
  }
};

const onDrop = async (idx) => {
  const from = dragIndex.value;
  dragIndex.value = null;
  dragOverIndex.value = null;
  if (from === null || from === idx || busy.value) return;

  const previous = [...items.value];
  const reordered = [...items.value];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(idx, 0, moved);
  items.value = reordered;

  busy.value = true;
  error.value = '';
  try {
    const data = await UserService.reorderUserContext(
      reordered.map((entry) => entry.message_id),
      { expandChains: false }
    );
    applyResponse(data);
  } catch (err) {
    items.value = previous;
    error.value = errorText(err, 'Could not reorder context.');
  } finally {
    busy.value = false;
  }
};

const onDragEnd = () => {
  dragIndex.value = null;
  dragOverIndex.value = null;
};

const openItem = (item) => {
  const walkIds = Array.isArray(item.chain_ids) && item.chain_ids.length
    ? item.chain_ids
    : [item.message_id];
  emit('navigate-walk', {
    anchorId: walkIds[0],
    ids: walkIds
  });
};
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.72);
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 24px 16px;
  z-index: calc(var(--z-index-modal, 1000) + 1);
}

.user-context-modal {
  background-color: var(--color-surface);
  border-radius: 10px;
  width: 100%;
  max-width: 720px;
  max-height: 84vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
  border: 1px solid var(--color-border);
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 26px;
  border-bottom: 1px solid var(--color-border);
}

.modal-header h3 {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  color: var(--color-text);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.close-button {
  background: none;
  border: none;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  color: var(--color-text-secondary);
  padding: 4px 8px;
  border-radius: 6px;
}

.close-button:hover:not(:disabled) {
  color: var(--color-text);
  background: var(--color-surface-hover);
}

.close-button:disabled {
  cursor: default;
  opacity: 0.45;
}

.btn {
  border: 1px solid var(--color-border-light);
  background: var(--color-surface-light);
  color: var(--color-text);
  font-size: 14px;
  font-weight: 500;
  padding: 8px 14px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.14s, border-color 0.14s;
}

.btn-primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-inverse);
}

.btn-primary:hover:not(:disabled) {
  background: var(--color-primary-dark);
  border-color: var(--color-primary-dark);
}

.btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.modal-body {
  padding: 24px 28px 30px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  scrollbar-width: thin;
  scrollbar-color: var(--color-scrollbar-thumb) var(--color-scrollbar-track);
}

.modal-body::-webkit-scrollbar {
  width: 8px;
}

.modal-body::-webkit-scrollbar-track {
  background: var(--color-scrollbar-track);
}

.modal-body::-webkit-scrollbar-thumb {
  background-color: var(--color-scrollbar-thumb);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
}

.modal-body::-webkit-scrollbar-thumb:hover {
  background-color: var(--color-scrollbar-thumb-hover);
}

.intro {
  margin: 0 0 4px;
  font-size: 14px;
  color: var(--color-text-secondary);
}

.error-message {
  color: var(--color-error, #c44747);
  font-size: 13.5px;
}

.empty-state {
  text-align: center;
  padding: 48px 24px;
  border: 1px dashed var(--color-border-light);
  border-radius: 8px;
  color: var(--color-text-secondary);
  font-size: 14.5px;
}

.context-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.item-card {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 18px 20px;
  background: var(--color-surface-dark);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  transition: border-color 0.14s, background 0.14s;
}

.item-card:hover {
  border-color: var(--color-border-hover);
}

.item-card.dragging {
  opacity: 0.4;
  border-style: dashed;
}

.item-card.drag-over {
  border-color: var(--color-accent-light);
}

.drag-handle {
  color: var(--color-text-disabled);
  cursor: grab;
  user-select: none;
  font-size: 16px;
  padding: 6px 2px 0;
  opacity: 0.6;
}

.item-card:hover .drag-handle {
  opacity: 1;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  padding-top: 2px;
}

.chain-btn {
  font-size: 13px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--color-border-light);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.14s;
}

.chain-btn:hover:not(:disabled) {
  border-color: var(--color-border-hover);
  color: var(--color-text);
}

.chain-btn.active {
  background: var(--color-primary-light);
  border-color: rgba(89, 137, 88, 0.6);
  color: var(--color-accent-light);
  font-weight: 500;
}

.remove-btn {
  background: none;
  border: none;
  color: var(--color-text-disabled);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 6px;
  opacity: 0.65;
}

.remove-btn:hover:not(:disabled) {
  opacity: 1;
  color: #f09e9e;
  background: rgba(196, 71, 71, 0.14);
}
</style>
