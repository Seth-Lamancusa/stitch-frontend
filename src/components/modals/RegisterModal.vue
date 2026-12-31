<template>
  <Teleport to="body">
  <div v-if="isOpen" class="modal-overlay" @pointerdown="onOverlayPointerDown" @click.self="onOverlayClick">
    <div class="modal-container" @click.stop @pointerdown="onContainerPointerDown">
      <div class="modal-header">
        <h3>Create account</h3>
        <button class="close-button" @click.stop="onClose">×</button>
      </div>
      <form class="modal-form" @submit.prevent="submit">
      <div class="modal-content">
        <div class="panel">
          <label for="register-email">Email</label>
          <input v-model="email" type="email" placeholder="you@example.com" id="register-email" name="email" autocomplete="email" autocapitalize="off" spellcheck="false" />
          <p class="hint">Stitch is in closed beta. The email has to be admitted before you can create an account.</p>
          <label for="register-phone">Phone (optional)</label>
          <input v-model="phone" type="tel" placeholder="+1 555 123 4567" id="register-phone" name="tel" autocomplete="tel" inputmode="tel" />
          <label for="register-username">User Tag (required, unique)</label>
          <input 
            v-model="userTag" 
            type="text" 
            :placeholder="USER_TAG_HINT"
            :title="USER_TAG_HINT"
            id="register-username"
            name="username"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            :maxlength="USER_TAG_MAX"
            @input="onTagInput"
          />
          <p v-if="tagError" class="error">{{ tagError }}</p>
          <label for="register-nickname">Display name (required)</label>
          <input v-model="displayName" type="text" placeholder="Display name" id="register-nickname" name="nickname" autocomplete="nickname" />
          <label for="register-password">Password</label>
          <div class="password-field">
            <input :type="showPassword ? 'text' : 'password'" v-model="password" placeholder="8+ chars, letter, number" id="register-password" name="new-password" autocomplete="new-password" />
            <button type="button" class="eye-toggle" @click="showPassword = !showPassword" :aria-pressed="showPassword ? 'true' : 'false'" :title="showPassword ? 'Hide password' : 'Show password'">
              {{ showPassword ? '🙈' : '👁️' }}
            </button>
          </div>
          <div class="notify">
            <div class="notify-label">Notify me of new direct messages at:</div>
            <div class="notify-buttons">
              <button type="button" :class="['chip', { selected: notify.email }]" @click="selectNotify('email')">Email</button>
              <button type="button" :class="['chip', { selected: notify.phone, disabled: !phone }]" :disabled="!phone" @click="selectNotify('phone')">Phone</button>
            </div>
            <p class="hint">Notifications are sent only to verified contacts (phone, email, webhook), and only after your email is verified.</p>
          </div>
          <p class="hint legal-note">
            By creating an account, you agree to the
            <a href="https://stitch.fyi/legal.html#terms" target="_blank" rel="noopener noreferrer">Beta Terms of Service</a>
            and
            <a href="https://stitch.fyi/legal.html#privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
          </p>
          <p v-if="error" class="error">{{ error }}</p>
        </div>
      </div>
      <div class="modal-footer">
        <label class="private-toggle">
          <input type="checkbox" v-model="isPrivate" />
          <span>Private account</span>
        </label>
        <button class="primary" :disabled="busy || !canSubmit" :aria-busy="busy ? 'true' : 'false'" type="submit">{{ busy ? 'Creating account…' : 'Create account' }}</button>
      </div>
      </form>
    </div>
  </div>
  </Teleport>
</template>

<script setup>
import { ref, watch, computed } from 'vue'
import { useAuthentication } from '@/composables/useAuthentication'
import { USER_TAG_HINT, USER_TAG_MAX, canonicalUserTag, sanitizeUserTagInput, userTagError } from '@/utils/userTag'

const props = defineProps({ isOpen: { type: Boolean, default: false } })
const emit = defineEmits(['close','success'])

const email = ref('')
const phone = ref('')
const endpoint = ref('')
const userTag = ref('')
const displayName = ref('')
const password = ref('')
const showPassword = ref(false)
const busy = ref(false)
const error = ref('')
const notify = ref({ email: true, phone: false, endpoint: false })
const tagError = ref('')
const isPrivate = ref(false)
const verifyToken = ref('')

const { registerWithPassword } = useAuthentication()

// Overlay click guard: prevent close when pointer starts inside and ends outside
const startedInsideModal = ref(false)
const onContainerPointerDown = () => { startedInsideModal.value = true }
const onOverlayPointerDown = () => { startedInsideModal.value = false }
const onOverlayClick = () => {
  if (startedInsideModal.value) { startedInsideModal.value = false; return }
  onClose()
}

watch(() => props.isOpen, (open) => {
  if (open) {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
    email.value = (params?.get('email') || '').trim()
    phone.value = ''
    endpoint.value = ''
    userTag.value = sanitizeUserTagInput(params?.get('username') || params?.get('tag') || '')
    displayName.value = ''
    password.value = ''
    showPassword.value = false
    busy.value = false
    error.value = ''
    notify.value = { email: true, phone: false, endpoint: false }
    tagError.value = userTag.value ? userTagError(userTag.value) : ''
    isPrivate.value = false
    verifyToken.value = (params?.get('verify_token') || '').trim()
  }
}, { immediate: true })

const onClose = () => emit('close')

const canSubmit = computed(() => {
  const hasEmailPw = !!email.value && !!password.value
  const hasTag = !!(userTag.value || '').trim()
  const hasDisplay = !!(displayName.value || '').trim()
  return hasEmailPw && hasTag && hasDisplay && !tagError.value
})

const validateTag = () => {
  tagError.value = userTagError(userTag.value)
  return !tagError.value
}

const submit = async () => {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (!email.value || !password.value) throw new Error('Email and password required')
    if (!validateTag()) throw new Error(tagError.value)
    if (!(displayName.value || '').trim()) throw new Error('Display name required')
    await registerWithPassword({
      email: email.value,
      password: password.value,
      user_tag: canonicalUserTag(userTag.value),
      display_name: (displayName.value || '').trim(),
      phone: phone.value || undefined,
      endpoint: endpoint.value || undefined,
      notify: notify.value,
      private: !!isPrivate.value,
      verify_token: verifyToken.value || undefined
    })
    emit('success')
    emit('close')
  } catch (e) {
    const code = e && e.message
    if (code === 'user_tag_conflict' || code === 'user_tag_in_use') {
      tagError.value = 'That tag is already taken'
      error.value = ''
    } else if (code === 'email_not_allowed') {
      error.value = "This email isn't admitted yet. If you already have an account, log in. Otherwise join the waitlist at stitch.fyi/join."
    } else if (code === 'invalid_email') {
      error.value = 'Enter a valid email address'
    } else if (code === 'email_conflict') {
      error.value = 'That email is already in use'
    } else if (code === 'phone_conflict') {
      error.value = 'That phone number is already in use'
    } else if (code === 'registration_incomplete') {
      error.value = "We couldn't finish creating your account. Please try again."
    } else if (code === 'multiple_emails_not_allowed') {
      error.value = 'Only one email is allowed per account'
    } else if (code === 'multiple_phones_not_allowed') {
      error.value = 'Only one phone number is allowed per account'
    } else if (code === 'multiple_endpoints_not_allowed') {
      error.value = 'Only one endpoint is allowed per account'
    } else {
      error.value = code || 'Registration failed'
    }
  } finally {
    busy.value = false
  }
}

const selectNotify = (channel) => {
  if (channel === 'phone' && !phone.value) return
  notify.value[channel] = !notify.value[channel]
}

const onTagInput = () => {
  userTag.value = sanitizeUserTagInput(userTag.value)
  validateTag()
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0; left: 0; width: 100%; height: 100%;
  background-color: rgba(0,0,0,0.75);
  display: flex; justify-content: center; align-items: center;
  z-index: 1000;
  inset: 0;
  backdrop-filter: blur(2px);
}
.modal-container {
  background-color: var(--color-surface);
  border-radius: var(--radius-md);
  width: 90%; max-width: 500px; height: 70vh; max-height: 70vh;
  box-shadow: 0 10px 30px rgba(0,0,0,0.3);
  border: 1px solid var(--color-border);
  overflow: hidden; animation: modal-appear var(--transition-normal);
  display: flex; flex-direction: column;
}
.modal-form { display: flex; flex-direction: column; flex: 1; min-height: 0; }
@keyframes modal-appear { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
.modal-header { padding: var(--space-md) var(--space-lg); border-bottom: 1px solid var(--color-border); display: flex; justify-content: space-between; align-items: center; flex-shrink: 0; }
.modal-header h3 { margin: 0; font-size: var(--font-size-lg); color: var(--color-text); font-weight: 600; }
.close-button { background: none; border: none; font-size: var(--font-size-xl); cursor: pointer; color: var(--color-text-secondary); padding: 4px; border-radius: var(--radius-sm); transition: all var(--transition-fast); height: 24px; width: 24px; display: flex; align-items: center; justify-content: center; }
.close-button:hover { color: var(--color-text); background-color: var(--color-hover-overlay); }
.modal-content { padding: var(--space-lg); flex: 1; overflow-y: auto; min-height: 0; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
.modal-footer { padding: var(--space-md) var(--space-lg); border-top: 1px solid var(--color-border); display: flex; justify-content: flex-end; align-items: center; gap: var(--space-md); flex-shrink: 0; }
.private-toggle { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; font-size: var(--font-size-xs); color: var(--color-text); cursor: pointer; }
.private-toggle input { width: 16px; height: 16px; margin: 0; accent-color: var(--color-primary); flex-shrink: 0; }
.panel { display: flex; flex-direction: column; gap: var(--space-sm); min-width: 0; }
label { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.panel input { width: 100%; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); font-size: var(--font-size-sm); background: var(--color-surface); color: var(--color-text); }
.password-field { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; min-width: 0; }
.password-field input { min-width: 0; }
.eye-toggle { margin-left: 6px; background: transparent; border: 1px solid var(--color-border); color: var(--color-text-secondary); border-radius: var(--radius-sm); cursor: pointer; padding: 6px 8px; font-size: 14px; }
.eye-toggle:hover { background: var(--color-hover-overlay); color: var(--color-text); }
.primary { background: var(--color-primary); color: var(--color-text-inverse); border: none; padding: 8px 12px; border-radius: var(--radius-sm); cursor: pointer; }
.primary:disabled { opacity: 0.5; cursor: not-allowed; }
.error { color: var(--color-error); margin-top: var(--space-sm); font-size: var(--font-size-sm); overflow-wrap: anywhere; }
.hint { color: var(--color-text-secondary); margin-top: 0; font-size: var(--font-size-xs); overflow-wrap: anywhere; }
.legal-note a { color: var(--color-text); text-decoration: underline; }
.notify { display: flex; flex-direction: column; gap: var(--space-xs); margin-top: 0; }
.notify-label { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.notify-buttons { display: flex; gap: var(--space-xs); flex-wrap: wrap; }
.chip { border: 1px solid var(--color-border); background: transparent; color: var(--color-text); padding: 6px 10px; border-radius: 16px; cursor: pointer; font-size: var(--font-size-xs); }
.chip.selected { background: var(--color-primary); color: var(--color-text-inverse); border-color: var(--color-primary); }
.chip.disabled { opacity: 0.5; cursor: not-allowed; }
.none-link { background: none; border: none; color: var(--color-text-secondary); text-decoration: underline; font-size: var(--font-size-xs); width: fit-content; padding: 0; cursor: pointer; }
.hr { margin-top: 0; margin-bottom: 12px; border: none; border-top: 1px solid var(--color-border); }

@media (max-width: 768px) {
  .modal-overlay {
    align-items: stretch;
    justify-content: stretch;
    height: 100dvh;
    max-height: 100dvh;
    box-sizing: border-box;
    padding:
      env(safe-area-inset-top, 0px)
      env(safe-area-inset-right, 0px)
      env(safe-area-inset-bottom, 0px)
      env(safe-area-inset-left, 0px);
  }
  .modal-container {
    width: 100%;
    max-width: none;
    height: auto;
    max-height: none;
    flex: 1 1 auto;
    min-height: 0;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  .modal-header { padding: 8px 12px 8px 16px; }
  .close-button { width: 44px; height: 44px; font-size: 28px; }
  .modal-content { padding: 16px; }
  label, .hint, .notify-label { font-size: var(--font-size-sm); line-height: 1.4; }
  .panel input {
    min-height: 44px;
    padding: 10px 12px;
    font-size: 16px;
  }
  .eye-toggle { min-width: 44px; min-height: 44px; margin-left: 8px; font-size: 18px; }
  .chip { min-height: 40px; padding: 8px 14px; font-size: var(--font-size-sm); }
  .modal-footer {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 12px 16px 16px;
  }
  .private-toggle { margin-right: 0; min-height: 44px; font-size: 16px; }
  .private-toggle input { width: 22px; height: 22px; }
  .primary { width: 100%; min-height: 48px; font-size: 16px; }
}
</style>


