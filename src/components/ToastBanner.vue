<template>
  <transition name="toast-fade">
    <div
      v-if="toast && toast.message"
      class="toast-banner"
      :class="`toast-${toast.type || 'success'}`"
      role="status"
      aria-live="polite"
    >
      <span class="toast-message">{{ toast.message }}</span>
      <button
        type="button"
        class="toast-dismiss"
        aria-label="Dismiss notification"
        @click="dismiss"
      >
        ×
      </button>
    </div>
  </transition>
</template>

<script setup>
import { computed } from 'vue'
import { useStore } from 'vuex'

const store = useStore()
const toast = computed(() => store.getters['ui/toast'])

const dismiss = () => {
  store.dispatch('ui/clearToast')
}
</script>

<style scoped>
.toast-banner {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 10060;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(480px, calc(100vw - 32px));
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--color-surface-elevated, #1f2428);
  color: var(--color-cream, #fffcef);
  border: 1px solid rgba(255, 252, 239, 0.18);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  font-size: 0.92rem;
  line-height: 1.35;
}

.toast-banner.toast-success {
  border-color: rgba(86, 180, 120, 0.55);
}

.toast-banner.toast-info {
  border-color: rgba(120, 170, 230, 0.55);
}

.toast-banner.toast-error {
  background: #3a1616;
  border-color: var(--color-error, #c44747);
}

.toast-message {
  flex: 1;
}

.toast-dismiss {
  flex-shrink: 0;
  background: transparent;
  border: none;
  color: inherit;
  opacity: 0.75;
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
  padding: 2px 4px;
}

.toast-dismiss:hover {
  opacity: 1;
}

.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
</style>
