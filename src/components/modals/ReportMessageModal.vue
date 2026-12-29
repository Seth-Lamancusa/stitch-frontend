<template>
  <div v-if="message" class="report-modal-overlay" @click.self="closeModal">
    <div class="report-modal" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
      <div class="report-modal-header">
        <h3 id="report-modal-title">Report message</h3>
        <button type="button" class="report-close-button" aria-label="Close" @click="closeModal">×</button>
      </div>

      <form class="report-modal-body" @submit.prevent="submit">
        <div class="report-preview">
          <div class="report-preview-author">{{ authorLabel }}</div>
          <p class="report-preview-snippet">{{ snippet }}</p>
        </div>

        <fieldset class="report-reasons">
          <legend class="report-label">Why are you reporting this message?</legend>
          <label
            v-for="opt in REASONS"
            :key="opt.id"
            class="report-reason-option"
            :class="{ selected: reason === opt.id }"
          >
            <input
              v-model="reason"
              type="radio"
              name="report-reason"
              :value="opt.id"
              :disabled="submitting"
            />
            <span class="report-reason-text">
              <strong>{{ opt.label }}</strong>
              <span class="report-reason-desc">{{ opt.description }}</span>
            </span>
          </label>
        </fieldset>

        <div class="report-field">
          <label for="report-details" class="report-label">
            Details
            <span v-if="reason === 'other'" class="report-required">(required)</span>
            <span v-else class="report-optional">(optional)</span>
          </label>
          <textarea
            id="report-details"
            v-model="details"
            rows="3"
            maxlength="1000"
            class="report-textarea"
            :placeholder="reason === 'other' ? 'Please describe the issue…' : 'Add any helpful context…'"
            :disabled="submitting"
          />
          <div class="report-char-count">{{ details.length }} / 1000</div>
        </div>

        <div v-if="!isSignedIn" class="report-field">
          <label for="report-contact-email" class="report-label">
            Contact email <span class="report-optional">(optional, for follow-up)</span>
          </label>
          <input
            id="report-contact-email"
            v-model="contactEmail"
            type="email"
            maxlength="254"
            class="report-input"
            placeholder="you@example.com"
            :disabled="submitting"
          />
        </div>

        <p v-if="error" class="report-error" role="alert">{{ error }}</p>

        <div class="report-modal-footer">
          <button type="button" class="report-cancel-btn" :disabled="submitting" @click="closeModal">
            Cancel
          </button>
          <button type="submit" class="report-submit-btn" :disabled="!canSubmit || submitting">
            {{ submitting ? 'Submitting…' : 'Submit report' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useStore } from 'vuex'
import MessageService from '../../services/MessageService.js'
import { contentText, getAuthorDisplayName, getAuthorUserTag } from '../../utils/messageCompat.js'

const REASONS = [
  { id: 'spam', label: 'Spam', description: 'Unsolicited promotion, bots, or repetitive junk' },
  { id: 'harassment', label: 'Harassment or hate speech', description: 'Abuse, slurs, or targeted attacks' },
  { id: 'violence', label: 'Violence or threats', description: 'Violent threats, incitement, or self-harm' },
  { id: 'illegal_csam', label: 'CSAM or illegal content', description: 'Child exploitation or other illegal material' },
  { id: 'privacy', label: 'Privacy or impersonation', description: 'Personal info exposed or impersonating someone' },
  { id: 'other', label: 'Other', description: 'Something else that violates Stitch terms' },
]

const store = useStore()

const message = computed(() => store.getters['ui/reportModalMessage'])
const isSignedIn = computed(() => Boolean(store.getters['auth/currentUser']?.uid))

const reason = ref('')
const details = ref('')
const contactEmail = ref('')
const submitting = ref(false)
const error = ref('')

const authorLabel = computed(() => {
  if (!message.value) return ''
  const tag = getAuthorUserTag(message.value)
  if (tag) return `@${tag}`
  return getAuthorDisplayName(message.value) || 'Unknown author'
})

const snippet = computed(() => {
  if (!message.value) return ''
  const text = (contentText(message.value) || '').trim()
  if (!text) return '(No text content)'
  return text.length > 220 ? `${text.slice(0, 220)}…` : text
})

const canSubmit = computed(() => {
  if (!reason.value) return false
  if (reason.value === 'other' && !details.value.trim()) return false
  return true
})

watch(message, () => {
  reason.value = ''
  details.value = ''
  contactEmail.value = ''
  error.value = ''
  submitting.value = false
})

const closeModal = () => {
  if (submitting.value) return
  store.dispatch('ui/closeReportModal')
}

const submit = async () => {
  if (!message.value || !canSubmit.value || submitting.value) return
  submitting.value = true
  error.value = ''
  try {
    const res = await MessageService.reportMessage(message.value.id, {
      reason: reason.value,
      details: details.value,
      contactEmail: isSignedIn.value ? null : contactEmail.value,
    })
    store.dispatch('ui/closeReportModal')
    store.dispatch('ui/showToast', {
      message: res?.already_reported
        ? 'You have already reported this message.'
        : 'Report submitted. Thank you for helping keep Stitch safe.',
      type: res?.already_reported ? 'info' : 'success',
    })
  } catch (err) {
    const status = err?.response?.status
    const detail = err?.response?.data?.detail
    if (status === 429) {
      error.value = 'Too many reports submitted recently. Please try again later.'
    } else if (status === 404) {
      error.value = 'This message is no longer available.'
    } else if (typeof detail === 'string' && detail.trim()) {
      error.value = detail
    } else {
      error.value = 'Could not submit report. Please try again.'
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.report-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 10040;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.55);
}

.report-modal {
  width: 100%;
  max-width: 480px;
  max-height: 90vh;
  overflow-y: auto;
  border-radius: 12px;
  background: var(--color-surface, #ffffff);
  color: var(--color-text, #1c1f23);
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.12));
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.25);
}

.report-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border, rgba(0, 0, 0, 0.1));
}

.report-modal-header h3 {
  margin: 0;
  font-size: 1.05rem;
}

.report-close-button {
  background: transparent;
  border: none;
  color: inherit;
  font-size: 1.35rem;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
  opacity: 0.7;
}

.report-close-button:hover {
  opacity: 1;
}

.report-modal-body {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.report-preview {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--color-surface-subtle, rgba(0, 0, 0, 0.04));
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.08));
}

.report-preview-author {
  font-size: 0.82rem;
  font-weight: 600;
  opacity: 0.8;
  margin-bottom: 4px;
}

.report-preview-snippet {
  margin: 0;
  font-size: 0.88rem;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-word;
}

.report-reasons {
  border: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.report-label {
  display: block;
  font-size: 0.86rem;
  font-weight: 600;
  margin-bottom: 6px;
}

.report-required {
  font-weight: 500;
  color: var(--color-error, #c44747);
}

.report-optional {
  font-weight: 400;
  opacity: 0.7;
}

.report-reason-option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.12));
  cursor: pointer;
}

.report-reason-option.selected {
  border-color: var(--color-accent, #2d6cdf);
  background: rgba(45, 108, 223, 0.06);
}

.report-reason-option input {
  margin-top: 3px;
}

.report-reason-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 0.88rem;
}

.report-reason-desc {
  font-size: 0.8rem;
  opacity: 0.72;
}

.report-field {
  display: flex;
  flex-direction: column;
}

.report-textarea,
.report-input {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.18));
  background: var(--color-input-bg, transparent);
  color: inherit;
  font: inherit;
  font-size: 0.9rem;
}

.report-textarea {
  resize: vertical;
  min-height: 68px;
}

@media (max-width: 768px) {
  .report-textarea,
  .report-input {
    font-size: 16px;
  }
}

.report-char-count {
  align-self: flex-end;
  font-size: 0.75rem;
  opacity: 0.65;
  margin-top: 4px;
}

.report-error {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(196, 71, 71, 0.12);
  color: var(--color-error, #c44747);
  font-size: 0.86rem;
}

.report-modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 6px;
}

.report-cancel-btn,
.report-submit-btn {
  padding: 8px 14px;
  border-radius: 8px;
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
}

.report-cancel-btn {
  background: transparent;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.18));
  color: inherit;
}

.report-submit-btn {
  background: var(--color-error, #c44747);
  border: 1px solid transparent;
  color: #ffffff;
  font-weight: 600;
}

.report-submit-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
