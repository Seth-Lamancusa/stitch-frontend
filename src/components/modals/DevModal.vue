<script setup>
import { ref, onMounted, onUnmounted, watch, computed } from 'vue';
import { useStore } from 'vuex';
import { useAuthentication } from '@/composables/useAuthentication';
import ApiKeysService from '@/services/ApiKeysService';
import BotAdminService from '@/services/BotAdminService';

const props = defineProps({ isOpen: Boolean });
const emit = defineEmits(['close']);

const store = useStore();
const user = computed(() => store.getters['auth/user']);
const isApiAllowed = computed(() => store.getters['auth/isApiAllowed']);
const contactSupportHref = 'mailto:support@stitch.fyi?subject=Stitch%20API%20Access%20Request';
const docsHref = 'https://docs.stitch.fyi';
const { replaceEndpoint, verifySavedEndpoint } = useAuthentication();

const loading = ref(false);
const errorMessage = ref('');
const keys = ref([]);
const creating = ref(false);
const newKeyLabel = ref('');
const newKeyScopes = ref('');
const createdKeyToken = ref('');

function utcDateOffset(days) {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

const newKeyExpires = ref(utcDateOffset(90));
const minExpiryDate = computed(() => utcDateOffset(1));
const maxExpiryDate = computed(() => utcDateOffset(730));

function formatStamp(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 19).replace('T', ' ');
}

function isKeyExpired(iso) {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t <= Date.now();
}

function expiryErrorMessage(error) {
  const detail = error?.response?.data?.detail;
  if (detail === 'expires_at_in_past') return 'Expiration must be in the future.';
  if (detail === 'expires_at_too_far') return 'Expiration cannot be more than two years out.';
  if (detail === 'expires_at_invalid') return 'Expiration date is invalid.';
  return error?.message || 'Failed to create key';
}

// Webhook/endpoint state
const endpoint = ref('');
const endpointVerificationMessage = ref('');
const verifyingEndpoint = ref(false);
const savingEndpoint = ref(false);
const saveSucceeded = ref(false);
const verifySucceeded = ref(false);
const secretBusy = ref(false);
const secretError = ref('');
const generatedSecret = ref('');
const hasJustRevealedSecret = ref(false);
const secretCopied = ref(false);

let saveFlashTimer = null;
let verifyFlashTimer = null;
let copyFlashTimer = null;

const FLASH_MS = 1600;

function clearFlashTimers() {
  if (saveFlashTimer) clearTimeout(saveFlashTimer);
  if (verifyFlashTimer) clearTimeout(verifyFlashTimer);
  if (copyFlashTimer) clearTimeout(copyFlashTimer);
  saveFlashTimer = null;
  verifyFlashTimer = null;
  copyFlashTimer = null;
}

function flashSaveSuccess() {
  saveSucceeded.value = true;
  if (saveFlashTimer) clearTimeout(saveFlashTimer);
  saveFlashTimer = setTimeout(() => {
    saveSucceeded.value = false;
    saveFlashTimer = null;
  }, FLASH_MS);
}

function flashVerifySuccess() {
  verifySucceeded.value = true;
  if (verifyFlashTimer) clearTimeout(verifyFlashTimer);
  verifyFlashTimer = setTimeout(() => {
    verifySucceeded.value = false;
    verifyFlashTimer = null;
  }, FLASH_MS);
}

const saveButtonLabel = computed(() => {
  if (savingEndpoint.value) return 'Saving…';
  if (saveSucceeded.value) return 'Saved';
  return 'Save';
});

const verifyButtonLabel = computed(() => {
  if (verifyingEndpoint.value) return 'Verifying…';
  if (verifySucceeded.value) return 'Verified';
  return 'Verify';
});

// Tabs: 'account' | 'bots'
const activeTab = ref('account');

// Own account webhook test / pause / deliveries
const myNotify = ref(true);
const myPauseBusy = ref(false);
const myTesting = ref(false);
const myTestResult = ref(null);
const myDeliveries = ref([]);
const myDeliveriesLoading = ref(false);

async function loadMyEndpointExtras() {
  try {
    const status = await BotAdminService.getMyEndpoint();
    myNotify.value = status?.notify !== false;
  } catch (_) {}
  await loadMyDeliveries();
}

async function loadMyDeliveries() {
  try {
    myDeliveriesLoading.value = true;
    myDeliveries.value = await BotAdminService.listMyDeliveries(25);
  } catch (_) {
    myDeliveries.value = [];
  } finally {
    myDeliveriesLoading.value = false;
  }
}

async function toggleMyPause() {
  if (!hasSavedEndpoint.value || myPauseBusy.value) return;
  try {
    myPauseBusy.value = true;
    const res = await BotAdminService.updateMyEndpoint({ notify: !myNotify.value });
    myNotify.value = !!res?.notify;
  } catch (e) {
    endpointVerificationMessage.value = e?.response?.data?.detail || e?.message || 'Failed to update pause state';
  } finally {
    myPauseBusy.value = false;
  }
}

async function sendMyTestWebhook() {
  if (!hasSavedEndpoint.value || myTesting.value) return;
  try {
    myTesting.value = true;
    myTestResult.value = null;
    myTestResult.value = await BotAdminService.testMyEndpoint();
    await loadMyDeliveries();
  } catch (e) {
    myTestResult.value = {
      ok: false,
      outcome: 'error',
      error_snippet: e?.response?.data?.detail || e?.message || 'Test failed',
    };
  } finally {
    myTesting.value = false;
  }
}

// ---- Managed bots (manager-scoped, no session switch required) ----
const SELECTED_BOT_STORAGE_KEY = 'stitch:dev_modal:selected_bot_uid';
function readSavedBotUid() {
  try { return localStorage.getItem(SELECTED_BOT_STORAGE_KEY) || ''; } catch (_) { return ''; }
}
function saveSelectedBotUid(uid) {
  try {
    if (uid) localStorage.setItem(SELECTED_BOT_STORAGE_KEY, uid);
    else localStorage.removeItem(SELECTED_BOT_STORAGE_KEY);
  } catch (_) {}
}

const managedBots = ref([]);
const managedBotsLoading = ref(false);
const managedError = ref('');
const selectedBotUid = ref(readSavedBotUid());

// Add-a-bot form
const showAddBot = ref(false);
const newBotName = ref('');
const newBotTag = ref('');
const newBotEndpoint = ref('');
const newBotPrivate = ref(true);
const newBotGenSecret = ref(true);
const creatingBot = ref(false);
const createdBotBanner = ref(null); // { uid, user_tag, signing_secret, endpoint_verified, verification_error }

// Selected bot detail state
const botEndpoint = ref('');
const botEndpointStatus = ref({ verified: false, notify: true, has_signing_secret: false });
const botEndpointMsg = ref('');
const botSavingEndpoint = ref(false);
const botVerifying = ref(false);
const botTesting = ref(false);
const botTestResult = ref(null);
const botDeliveries = ref([]);
const botDeliveriesLoading = ref(false);
const botRevealedSecret = ref('');
const botKeys = ref([]);
const botKeysLoading = ref(false);
const botNewKeyLabel = ref('');
const botNewKeyScopes = ref('');
const botNewKeyExpires = ref(utcDateOffset(90));
const botCreatingKey = ref(false);
const botCreatedKeyToken = ref('');
const botConnections = ref({ accepted: [], incoming: [], outgoing: [] });
const botConnectionsLoading = ref(false);
const botConnectionsError = ref('');
const botConnectTargetUid = ref('');
const botConnectBusy = ref(false);
const botConnectNotice = ref('');
const deletingBot = ref(false);
const copiedTag = ref('');

const selectedBot = computed(() => managedBots.value.find(b => b.uid === selectedBotUid.value) || null);

async function copySimple(text, key) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copiedTag.value = key;
    setTimeout(() => { if (copiedTag.value === key) copiedTag.value = ''; }, FLASH_MS);
  } catch (_) {}
}

async function loadManagedBots() {
  try {
    managedBotsLoading.value = true;
    managedError.value = '';
    managedBots.value = await BotAdminService.listManagedUsers();
    if (managedBots.value.length) {
      if (!managedBots.value.some(b => b.uid === selectedBotUid.value)) {
        selectedBotUid.value = managedBots.value[0].uid;
      }
      saveSelectedBotUid(selectedBotUid.value);
      await loadSelectedBotDetails();
    } else {
      selectedBotUid.value = '';
      saveSelectedBotUid('');
      showAddBot.value = true;
    }
  } catch (e) {
    managedError.value = e?.response?.data?.detail || e?.message || 'Failed to load bots';
  } finally {
    managedBotsLoading.value = false;
  }
}

function resetSelectedBotState() {
  botEndpoint.value = '';
  botEndpointStatus.value = { verified: false, notify: true, has_signing_secret: false };
  botDeliveries.value = [];
  botKeys.value = [];
  botEndpointMsg.value = '';
  botTestResult.value = null;
  botRevealedSecret.value = '';
  botCreatedKeyToken.value = '';
  botConnections.value = { accepted: [], incoming: [], outgoing: [] };
  botConnectionsError.value = '';
  botConnectTargetUid.value = '';
  botConnectNotice.value = '';
  managedError.value = '';
}

async function selectBot(uid) {
  selectedBotUid.value = uid;
  saveSelectedBotUid(uid);
  resetSelectedBotState();
  await loadSelectedBotDetails();
}

async function loadSelectedBotDetails() {
  const uid = selectedBotUid.value;
  if (!uid) return;
  botConnectionsLoading.value = true;
  const [epRes, deliveriesRes, keysRes, connsRes] = await Promise.allSettled([
    BotAdminService.getManagedEndpoint(uid),
    BotAdminService.listManagedDeliveries(uid, 25),
    isApiAllowed.value ? BotAdminService.listManagedKeys(uid) : Promise.resolve([]),
    BotAdminService.listManagedConnections(uid),
  ]);
  if (selectedBotUid.value !== uid) return;
  botConnectionsLoading.value = false;

  const errors = [];
  if (epRes.status === 'fulfilled') {
    const ep = epRes.value;
    botEndpoint.value = ep?.url || '';
    botEndpointStatus.value = {
      verified: !!ep?.verified,
      notify: ep?.notify !== false,
      has_signing_secret: !!ep?.has_signing_secret,
    };
  } else {
    errors.push(epRes.reason?.response?.data?.detail || epRes.reason?.message || 'Failed to load bot endpoint');
  }

  if (deliveriesRes.status === 'fulfilled') {
    botDeliveries.value = deliveriesRes.value || [];
  } else {
    errors.push(deliveriesRes.reason?.response?.data?.detail || deliveriesRes.reason?.message || 'Failed to load deliveries');
  }

  if (keysRes.status === 'fulfilled') {
    botKeys.value = keysRes.value || [];
  } else {
    errors.push(keysRes.reason?.response?.data?.detail || keysRes.reason?.message || 'Failed to load API keys');
  }

  if (connsRes.status === 'fulfilled') {
    botConnections.value = connsRes.value || { accepted: [], incoming: [], outgoing: [] };
    botConnectionsError.value = '';
  } else {
    botConnectionsError.value = connsRes.reason?.response?.data?.detail || connsRes.reason?.message || 'Failed to load connections';
  }

  managedError.value = errors.join(' · ');
}

async function deleteSelectedBot() {
  const bot = selectedBot.value;
  if (!bot || deletingBot.value) return;
  const label = bot.user_tag ? `${bot.display_name} (@${bot.user_tag})` : bot.display_name || bot.uid;
  if (!window.confirm(`Permanently delete bot ${label}? This cannot be undone.`)) return;
  try {
    deletingBot.value = true;
    managedError.value = '';
    await BotAdminService.deleteManagedBot(bot.uid);
    if (createdBotBanner.value?.uid === bot.uid) {
      createdBotBanner.value = null;
    }
    selectedBotUid.value = '';
    resetSelectedBotState();
    await loadManagedBots();
  } catch (e) {
    managedError.value = e?.response?.data?.detail || e?.message || 'Failed to delete bot';
  } finally {
    deletingBot.value = false;
  }
}

async function createNewBot() {
  if (!newBotName.value.trim() || !newBotTag.value.trim() || creatingBot.value) return;
  try {
    creatingBot.value = true;
    managedError.value = '';
    createdBotBanner.value = null;
    const created = await BotAdminService.createManagedBot({
      display_name: newBotName.value,
      user_tag: newBotTag.value,
      endpoint_url: newBotEndpoint.value,
      private_account: newBotPrivate.value,
      is_bot: true,
      generate_signing_secret: newBotGenSecret.value,
    });
    createdBotBanner.value = created;
    newBotName.value = '';
    newBotTag.value = '';
    newBotEndpoint.value = '';
    showAddBot.value = false;
    await loadManagedBots();
    if (created?.uid) {
      await selectBot(created.uid);
    }
  } catch (e) {
    managedError.value = e?.response?.data?.detail || e?.message || 'Failed to create bot';
  } finally {
    creatingBot.value = false;
  }
}

async function saveBotEndpoint(generateSecret = false) {
  const uid = selectedBotUid.value;
  if (!uid || !botEndpoint.value.trim() || botSavingEndpoint.value) return;
  try {
    botSavingEndpoint.value = true;
    botEndpointMsg.value = '';
    const res = await BotAdminService.updateManagedEndpoint(uid, {
      url: botEndpoint.value.trim(),
      generate_signing_secret: generateSecret,
    });
    botEndpointStatus.value = {
      verified: !!res?.verified,
      notify: res?.notify !== false,
      has_signing_secret: !!res?.has_signing_secret,
    };
    if (res?.signing_secret) {
      botRevealedSecret.value = res.signing_secret;
    }
    botEndpointMsg.value = res?.verified
      ? 'Endpoint verified'
      : `Saved. Verification failed: ${res?.verification_error || 'nonce_mismatch'}`;
    botDeliveries.value = await BotAdminService.listManagedDeliveries(uid, 25);
  } catch (e) {
    botEndpointMsg.value = e?.response?.data?.detail || e?.message || 'Failed to update endpoint';
  } finally {
    botSavingEndpoint.value = false;
  }
}

async function toggleBotPause() {
  const uid = selectedBotUid.value;
  if (!uid || !botEndpoint.value.trim()) return;
  try {
    const res = await BotAdminService.updateManagedEndpoint(uid, {
      notify: !botEndpointStatus.value.notify,
    });
    botEndpointStatus.value.notify = !!res?.notify;
  } catch (e) {
    botEndpointMsg.value = e?.response?.data?.detail || e?.message || 'Failed to toggle pause';
  }
}

async function verifyBotEndpoint() {
  const uid = selectedBotUid.value;
  if (!uid || botVerifying.value) return;
  try {
    botVerifying.value = true;
    botEndpointMsg.value = '';
    const res = await BotAdminService.verifyManagedEndpoint(uid);
    botEndpointStatus.value.verified = !!res?.verified;
    botEndpointMsg.value = 'Endpoint verified';
  } catch (e) {
    botEndpointMsg.value = `Verification failed: ${e?.response?.data?.detail || e?.message || 'nonce_mismatch'}`;
  } finally {
    botVerifying.value = false;
    botDeliveries.value = await BotAdminService.listManagedDeliveries(uid, 25).catch(() => botDeliveries.value);
  }
}

async function sendBotTestWebhook() {
  const uid = selectedBotUid.value;
  if (!uid || botTesting.value) return;
  try {
    botTesting.value = true;
    botTestResult.value = null;
    botTestResult.value = await BotAdminService.testManagedEndpoint(uid);
    botDeliveries.value = await BotAdminService.listManagedDeliveries(uid, 25);
  } catch (e) {
    botTestResult.value = {
      ok: false,
      outcome: 'error',
      error_snippet: e?.response?.data?.detail || e?.message || 'Test failed',
    };
  } finally {
    botTesting.value = false;
  }
}

async function refreshBotDeliveries() {
  const uid = selectedBotUid.value;
  if (!uid) return;
  try {
    botDeliveriesLoading.value = true;
    botDeliveries.value = await BotAdminService.listManagedDeliveries(uid, 25);
  } finally {
    botDeliveriesLoading.value = false;
  }
}

async function createBotKey() {
  const uid = selectedBotUid.value;
  if (!uid || !isApiAllowed.value || botCreatingKey.value) return;
  try {
    botCreatingKey.value = true;
    managedError.value = '';
    botCreatedKeyToken.value = '';
    const res = await BotAdminService.createManagedKey(uid, {
      label: botNewKeyLabel.value.trim(),
      scopes_cap: botNewKeyScopes.value.trim() || undefined,
      expires_at: botNewKeyExpires.value || undefined,
    });
    botCreatedKeyToken.value = res?.api_key || '';
    botNewKeyLabel.value = '';
    botNewKeyScopes.value = '';
    botKeys.value = await BotAdminService.listManagedKeys(uid);
  } catch (e) {
    managedError.value = expiryErrorMessage(e);
  } finally {
    botCreatingKey.value = false;
  }
}

async function revokeBotKey(keyId) {
  const uid = selectedBotUid.value;
  if (!uid || !isApiAllowed.value) return;
  try {
    botKeysLoading.value = true;
    await BotAdminService.revokeManagedKey(uid, keyId);
    botKeys.value = await BotAdminService.listManagedKeys(uid);
  } catch (e) {
    managedError.value = e?.response?.data?.detail || e?.message || 'Failed to revoke key';
  } finally {
    botKeysLoading.value = false;
  }
}

async function refreshBotConnections() {
  const uid = selectedBotUid.value;
  if (!uid) return;
  try {
    botConnectionsLoading.value = true;
    botConnectionsError.value = '';
    const data = await BotAdminService.listManagedConnections(uid);
    if (selectedBotUid.value !== uid) return;
    botConnections.value = data;
  } catch (e) {
    botConnectionsError.value = e?.response?.data?.detail || e?.message || 'Failed to load connections';
  } finally {
    botConnectionsLoading.value = false;
  }
}

async function sendBotConnectionRequest() {
  const uid = selectedBotUid.value;
  const target = (botConnectTargetUid.value || '').trim();
  if (!uid || !target || botConnectBusy.value) return;
  try {
    botConnectBusy.value = true;
    botConnectionsError.value = '';
    botConnectNotice.value = '';
    const res = await BotAdminService.requestManagedConnection(uid, target);
    botConnectTargetUid.value = '';
    botConnectNotice.value = res?.status === 'accepted' ? 'Connected!' : 'Connection request sent.';
    await refreshBotConnections();
  } catch (e) {
    botConnectionsError.value = e?.response?.data?.detail || e?.message || 'Failed to send request';
  } finally {
    botConnectBusy.value = false;
  }
}

async function acceptBotConnection(otherUid) {
  const uid = selectedBotUid.value;
  if (!uid) return;
  try {
    botConnectionsError.value = '';
    botConnectNotice.value = '';
    await BotAdminService.acceptManagedConnection(uid, otherUid);
    await refreshBotConnections();
  } catch (e) {
    botConnectionsError.value = e?.response?.data?.detail || e?.message || 'Failed to accept connection';
  }
}

async function removeBotConnection(otherUid) {
  const uid = selectedBotUid.value;
  if (!uid) return;
  try {
    botConnectionsError.value = '';
    botConnectNotice.value = '';
    await BotAdminService.removeManagedConnection(uid, otherUid);
    await refreshBotConnections();
  } catch (e) {
    botConnectionsError.value = e?.response?.data?.detail || e?.message || 'Failed to remove connection';
  }
}

// Mobile detection (600px breakpoint)
const isMobile = ref(window.innerWidth <= 600);

const handleResize = () => {
  isMobile.value = window.innerWidth <= 600;
};

onMounted(() => {
  window.addEventListener('resize', handleResize);
  if (props.isOpen) {
    if (isApiAllowed.value) loadKeys();
    resetDevForm();
    loadMyEndpointExtras();
    if (!isManaged.value) loadManagedBots();
  }
});

onUnmounted(() => {
  window.removeEventListener('resize', handleResize);
  clearFlashTimers();
});

const isEmailVerified = computed(() => !!(user.value?.is_email_verified));
const isManaged = computed(() => !!(user.value && user.value.is_managed));
const isEndpointVerified = computed(() => !!((user.value?.contacts || []).some(c => c.type === 'endpoint' && c.verified)));
const hasSavedEndpoint = computed(() => !!((user.value?.contacts || []).find(c => c.type === 'endpoint')?.value));
const hasEndpointSigningSecret = computed(() => !!(user.value?.has_endpoint_signing_secret));
const originalEndpoint = computed(() => (user.value?.contacts || []).find(c => c.type === 'endpoint')?.value || '');
const endpointChanged = computed(() => {
  const current = (endpoint.value || '').trim();
  const original = (originalEndpoint.value || '').trim();
  return !!original && !!current && current !== original;
});
const hasSecretForCurrentEndpoint = computed(() => hasEndpointSigningSecret.value && !endpointChanged.value);

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return b64;
}

function generateStrongSecret(lengthBytes = 32) {
  const arr = new Uint8Array(lengthBytes);
  (window.crypto || window.msCrypto).getRandomValues(arr);
  return base64UrlEncode(arr);
}

const revealSecretOnce = (secret) => {
  generatedSecret.value = secret;
  hasJustRevealedSecret.value = true;
  secretCopied.value = false;
};

const dismissRevealedSecret = () => {
  generatedSecret.value = '';
  hasJustRevealedSecret.value = false;
  secretCopied.value = false;
};

const copyRevealedSecret = async () => {
  try {
    await navigator.clipboard.writeText(generatedSecret.value);
    secretCopied.value = true;
    if (copyFlashTimer) clearTimeout(copyFlashTimer);
    copyFlashTimer = setTimeout(() => {
      secretCopied.value = false;
      copyFlashTimer = null;
    }, FLASH_MS);
  } catch (e) {
    secretError.value = 'Failed to copy';
    setTimeout(() => { secretError.value = ''; }, 2000);
  }
};

async function loadKeys() {
  if (!isApiAllowed.value) {
    keys.value = [];
    return;
  }
  try {
    loading.value = true;
    errorMessage.value = '';
    keys.value = await ApiKeysService.listKeys();
  } catch (e) {
    errorMessage.value = e?.message || 'Failed to load API keys';
  } finally {
    loading.value = false;
  }
}

async function revoke(credId) {
  if (!isApiAllowed.value) return;
  try {
    loading.value = true;
    await ApiKeysService.revokeKey(credId);
    await loadKeys();
  } catch (e) {
    errorMessage.value = e?.message || 'Failed to revoke key';
  } finally {
    loading.value = false;
  }
}

watch(() => props.isOpen, (open) => {
  if (open) {
    resetDevForm();
    loadMyEndpointExtras();
    if (!isManaged.value) loadManagedBots();
    if (isApiAllowed.value) {
      loadKeys();
    } else {
      keys.value = [];
      createdKeyToken.value = '';
      errorMessage.value = '';
    }
  }
});

watch(isApiAllowed, (allowed) => {
  if (allowed && props.isOpen) {
    loadKeys();
    resetDevForm();
  } else if (!allowed) {
    keys.value = [];
    createdKeyToken.value = '';
    errorMessage.value = '';
  }
});

async function createKey() {
  if (!isApiAllowed.value) return;
  const expiresAt = (newKeyExpires.value || '').trim();
  if (expiresAt && (expiresAt < minExpiryDate.value || expiresAt > maxExpiryDate.value)) {
    errorMessage.value = 'Expiration must be between tomorrow and two years from today.';
    return;
  }
  try {
    creating.value = true;
    errorMessage.value = '';
    createdKeyToken.value = '';
    const res = await ApiKeysService.createKey({
      label: newKeyLabel.value.trim(),
      scopes_cap: newKeyScopes.value.trim() || undefined,
      expires_at: expiresAt || undefined,
    });
    createdKeyToken.value = res?.api_key || '';
    newKeyLabel.value = '';
    newKeyScopes.value = '';
    newKeyExpires.value = utcDateOffset(90);
    await loadKeys();
  } catch (e) {
    errorMessage.value = expiryErrorMessage(e);
  } finally {
    creating.value = false;
  }
}

function resetDevForm() {
  newKeyExpires.value = utcDateOffset(90);
  endpoint.value = (user.value?.contacts || []).find(c => c.type === 'endpoint')?.value || '';
  endpointVerificationMessage.value = '';
  generatedSecret.value = '';
  hasJustRevealedSecret.value = false;
  secretError.value = '';
  savingEndpoint.value = false;
  saveSucceeded.value = false;
  verifySucceeded.value = false;
  secretCopied.value = false;
  clearFlashTimers();
}

async function saveEndpoint() {
  try {
    const prevEndpoint = (user.value?.contacts || []).find(c => c.type === 'endpoint')?.value || '';
    const next = (endpoint.value || '').trim();
    if (next === prevEndpoint) {
      flashSaveSuccess();
      return;
    }
    savingEndpoint.value = true;
    saveSucceeded.value = false;
    let result = null;
    if (!next) {
      result = await store.dispatch('auth/updateProfile', { endpoint: null });
    } else {
      result = await replaceEndpoint(next);
    }
    resetDevForm();
    flashSaveSuccess();
    if (next) {
      const verified = result && (result.verified === true || result.endpoint_verified === true);
      if (verified) {
        endpointVerificationMessage.value = 'Endpoint verified';
        flashVerifySuccess();
      } else if (result && (result.verified === false || result.endpoint_verified === false)) {
        endpointVerificationMessage.value = result.verification_error
          ? `Saved. Verification failed: ${result.verification_error}`
          : 'Saved. Verification failed — click Verify to retry.';
      }
      await loadMyDeliveries();
    }
  } catch (e) {
    endpointVerificationMessage.value = e.message || 'Failed to update endpoint';
  } finally {
    savingEndpoint.value = false;
  }
}

async function verifyEndpointFlow() {
  endpointVerificationMessage.value = '';
  verifySucceeded.value = false;
  try {
    const next = (endpoint.value || '').trim();
    if (!next) {
      endpointVerificationMessage.value = 'Enter an endpoint URL first';
      return;
    }
    verifyingEndpoint.value = true;
    const saved = ((user.value?.contacts || []).find(c => c.type === 'endpoint')?.value || '').trim();
    if (next !== saved) {
      const result = await replaceEndpoint(next);
      if (!result.verified) {
        endpointVerificationMessage.value = result.verification_error
          ? `Saved. Verification failed: ${result.verification_error}`
          : 'Saved. Verification failed — click Verify to retry.';
        await loadMyDeliveries();
        return;
      }
    } else {
      await verifySavedEndpoint();
    }
    endpointVerificationMessage.value = 'Endpoint verified';
    flashVerifySuccess();
    await loadMyDeliveries();
  } catch (e) {
    endpointVerificationMessage.value = e?.response?.data?.detail || e.message || 'Failed to verify endpoint';
    await loadMyDeliveries();
  } finally {
    verifyingEndpoint.value = false;
  }
}

async function setOrRotateSigningSecret() {
  secretError.value = '';
  if (!endpoint.value || !endpoint.value.trim()) {
    secretError.value = 'Add and verify an endpoint first';
    return;
  }
  try {
    secretBusy.value = true;
    const newSecret = generateStrongSecret(32);
    const payload = { endpoint_signing_secret: newSecret };
    const originalEndpoint = (user.value?.contacts || []).find(c => c.type === 'endpoint')?.value || '';
    if (endpoint.value !== originalEndpoint) {
      payload.endpoint = endpoint.value.trim();
    }
    await store.dispatch('auth/updateProfile', payload);
    revealSecretOnce(newSecret);
  } catch (e) {
    secretError.value = e.message || 'Failed to update signing secret';
  } finally {
    secretBusy.value = false;
  }
}
</script>

<template>
  <transition name="fade">
    <div v-if="isOpen" class="modal-overlay" @click.self="emit('close')">
      <div class="modal-container">
        <div class="modal-header">
          <div class="header-copy">
            <h3>Developer tools</h3>
            <p class="header-subtitle">Webhooks, API keys, and bots for this account</p>
          </div>
          <div class="header-actions">
            <a
              :href="docsHref"
              target="_blank"
              rel="noopener noreferrer"
              class="btn primary docs-link"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
              </svg>
              <span>Developer Docs</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                <polyline points="15 3 21 3 21 9"></polyline>
                <line x1="10" y1="14" x2="21" y2="3"></line>
              </svg>
            </a>
            <button class="close-button" type="button" @click="emit('close')" aria-label="Close">×</button>
          </div>
        </div>

        <!-- Mobile warning -->
        <div v-if="isMobile" class="mobile-warning-container">
          <div class="mobile-warning">
            <div class="mobile-warning-content">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                <line x1="12" y1="18" x2="12.01" y2="18"></line>
              </svg>
              <h4>Desktop Required</h4>
              <p>Developer tools require a larger screen. Please access this section from a desktop or tablet device.</p>
            </div>
          </div>
        </div>

        <!-- Desktop content -->
        <div v-else class="desktop-content-wrapper">
          <!-- Unverified email banner -->
          <div v-if="user && !isEmailVerified && !(user && user.is_managed)" class="verify-banner">
            <span>Verify your email to unlock messaging &amp; notifications.</span>
            <a class="verify-link" href="#" @click.prevent="emit('close')">Verify now</a>
          </div>

          <div v-if="!isManaged" class="dev-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              class="dev-tab"
              :class="{ active: activeTab === 'account' }"
              :aria-selected="activeTab === 'account'"
              @click="activeTab = 'account'"
            >
              This account
            </button>
            <button
              type="button"
              role="tab"
              class="dev-tab"
              :class="{ active: activeTab === 'bots' }"
              :aria-selected="activeTab === 'bots'"
              @click="activeTab = 'bots'; loadManagedBots()"
            >
              My bots ({{ managedBots.length }})
            </button>
          </div>

          <div v-if="activeTab === 'account'" class="modal-content">
            <div v-if="errorMessage" class="error">{{ errorMessage }}</div>

            <section class="panel">
              <div class="panel-header">
                <h4>Webhook endpoint</h4>
                <p>Receive signed POSTs when events should be delivered to your service.</p>
              </div>

              <div class="field">
                <label for="endpointUrl">Endpoint URL</label>
                <div class="field-row">
                  <input id="endpointUrl" placeholder="https://bot.example.com/hook" v-model="endpoint" />
                  <span v-if="isEndpointVerified" class="status-badge ok">Verified</span>
                  <button
                    class="btn secondary btn-feedback"
                    :class="{ success: saveSucceeded }"
                    type="button"
                    :disabled="savingEndpoint"
                    @click="saveEndpoint"
                  >{{ saveButtonLabel }}</button>
                </div>
              </div>

              <div v-if="endpointChanged && hasEndpointSigningSecret" class="callout warning">
                <strong>Heads up:</strong> Saving replaces this URL and keeps your current signing secret.
                Rotate the secret below only if you want a new one.
              </div>

              <div class="field">
                <span class="field-label">Verification</span>
                <div class="field-row wrap">
                  <button
                    class="btn secondary btn-feedback"
                    :class="{ success: verifySucceeded }"
                    type="button"
                    @click="verifyEndpointFlow"
                    :disabled="verifyingEndpoint || !endpoint"
                  >{{ verifyButtonLabel }}</button>
                  <span class="field-hint inline">We POST a nonce to your endpoint; it must echo it back as JSON {nonce:"..."} or plaintext.</span>
                </div>
                <div class="verification-message" :class="{ ok: endpointVerificationMessage === 'Endpoint verified' }" v-if="endpointVerificationMessage">
                  {{ endpointVerificationMessage }}
                </div>
              </div>

              <div class="field">
                <span class="field-label">Signing secret</span>
                <div class="field-row">
                  <button class="btn primary" type="button" @click="setOrRotateSigningSecret" :disabled="secretBusy || !isEndpointVerified">
                    <span v-if="secretBusy" class="spinner small"></span>
                    {{ secretBusy ? 'Saving…' : (hasSavedEndpoint ? 'Rotate Secret' : 'Create Secret') }}
                  </button>
                  <span v-if="hasSecretForCurrentEndpoint" class="verified-badge" title="Signing secret exists for this endpoint">✓</span>
                  <span class="field-hint inline" v-if="!isEndpointVerified">Verify endpoint to enable</span>
                </div>
              </div>

              <div v-if="hasJustRevealedSecret" class="callout reveal">
                <div class="note">Copy your secret now (shown once):</div>
                <input readonly :value="generatedSecret" class="mono" />
                <div class="reveal-actions">
                  <button class="btn secondary" :class="{ success: secretCopied }" type="button" @click="copyRevealedSecret">
                    {{ secretCopied ? 'Copied' : 'Copy' }}
                  </button>
                  <button class="btn secondary" type="button" @click="dismissRevealedSecret">Dismiss</button>
                </div>
                <div class="field-hint">This value is write-only and cannot be viewed again after dismissal.</div>
                <div class="field-hint">Requests will include headers X-Stitch-Timestamp and X-Stitch-Signature.</div>
                <div class="error" v-if="secretError">{{ secretError }}</div>
              </div>

              <div v-if="hasSavedEndpoint" class="field">
                <span class="field-label">Delivery controls &amp; test</span>
                <div class="field-row wrap">
                  <button
                    class="btn secondary"
                    type="button"
                    :disabled="myTesting"
                    @click="sendMyTestWebhook"
                  >
                    {{ myTesting ? 'Sending test…' : 'Send test webhook' }}
                  </button>
                  <button
                    class="btn secondary"
                    type="button"
                    :disabled="myPauseBusy"
                    @click="toggleMyPause"
                  >
                    {{ myNotify ? 'Pause deliveries' : 'Resume deliveries' }}
                  </button>
                  <span v-if="!myNotify" class="status-badge paused">Paused</span>
                </div>
                <div v-if="myTestResult" class="test-result" :class="{ ok: myTestResult.ok }">
                  <strong>{{ myTestResult.ok ? 'Delivered' : 'Failed' }}</strong>
                  <span v-if="myTestResult.status_code"> · HTTP {{ myTestResult.status_code }}</span>
                  <span v-if="myTestResult.latency_ms != null"> · {{ myTestResult.latency_ms }}ms</span>
                  <span v-if="myTestResult.error_snippet"> — {{ myTestResult.error_snippet }}</span>
                </div>
              </div>

              <div v-if="hasSavedEndpoint || myDeliveries.length" class="field">
                <div class="deliveries-header">
                  <span class="field-label">Recent deliveries</span>
                  <button class="btn secondary btn-xs" type="button" :disabled="myDeliveriesLoading" @click="loadMyDeliveries">
                    {{ myDeliveriesLoading ? 'Refreshing…' : 'Refresh' }}
                  </button>
                </div>
                <div v-if="!myDeliveries.length" class="field-hint">No recent webhook deliveries recorded yet.</div>
                <div v-else class="deliveries-list">
                  <div v-for="d in myDeliveries" :key="d.id" class="delivery-row">
                    <span class="delivery-kind mono">{{ d.kind }}</span>
                    <span class="delivery-outcome" :class="d.outcome">{{ d.outcome }}</span>
                    <span class="mono">{{ d.status_code || '—' }}</span>
                    <span class="mono">{{ d.latency_ms != null ? `${d.latency_ms}ms` : '—' }}</span>
                    <span class="delivery-time mono">{{ formatStamp(d.created_at) }}</span>
                    <div v-if="d.error_snippet" class="delivery-err mono">{{ d.error_snippet }}</div>
                  </div>
                </div>
              </div>
            </section>

            <div class="api-section-wrapper" :class="{ 'blocked-state': !isApiAllowed }">
              <div class="modal-content-body" :class="{ 'is-blurred': !isApiAllowed }">
                <section class="panel">
                  <div class="panel-header">
                    <h4>API keys</h4>
                    <p v-if="!isManaged">Create keys for programmatic access. Pick an expiration, up to two years. New tokens are shown once.</p>
                    <p v-else>Create a key for this account. Leave scopes empty to inherit them from your manager. A cap you set stays within this account's scopes. Pick an expiration, up to two years. The secret is shown once.</p>
                  </div>
                  <div class="create-grid">
                    <div class="field">
                      <label for="newKeyLabel">Label</label>
                      <input id="newKeyLabel" placeholder="Optional label" v-model="newKeyLabel" />
                    </div>
                    <div class="field">
                      <label for="newKeyScopes">Scopes cap</label>
                      <input id="newKeyScopes" placeholder="e.g. messages.read messages.write" v-model="newKeyScopes" />
                      <div class="field-hint" v-if="isManaged">Leave empty to inherit your manager's scopes, limited to this account.</div>
                      <div class="field-hint" v-else>Leave empty to use default: messages.read messages.write</div>
                    </div>
                    <div class="field">
                      <label for="newKeyExpires">Expires</label>
                      <input id="newKeyExpires" type="date" v-model="newKeyExpires" :min="minExpiryDate" :max="maxExpiryDate" />
                      <div class="field-hint">Defaults to 90 days. The latest date is two years out.</div>
                    </div>
                  </div>
                  <div class="actions">
                    <button class="btn primary" type="button" :disabled="creating" @click="createKey">{{ creating ? 'Creating…' : 'Create Key' }}</button>
                  </div>
                  <div v-if="createdKeyToken" class="callout success">
                    <div class="note">Copy your new API key now. It will not be shown again.</div>
                    <div class="mono token">{{ createdKeyToken }}</div>
                  </div>
                </section>

                <div class="table-wrap">
                  <div class="table">
                    <div class="row header">
                      <div>Label</div>
                      <div>Scopes</div>
                      <div>Created</div>
                      <div>Last used</div>
                      <div>Expires</div>
                      <div></div>
                    </div>
                    <div v-if="loading" class="row empty"><div>Loading…</div></div>
                    <div v-else-if="!keys.length" class="row empty"><div>No active keys</div></div>
                    <div v-else v-for="k in keys" :key="k.cred_id" class="row">
                      <div>{{ k.label || '—' }}</div>
                      <div class="mono">{{ k.scopes_cap || '—' }}</div>
                      <div class="mono">{{ formatStamp(k.created_at) }}</div>
                      <div class="mono">{{ k.last_used_at ? formatStamp(k.last_used_at) : '—' }}</div>
                      <div class="mono" :class="{ expired: isKeyExpired(k.expires_at) }">
                        {{ formatStamp(k.expires_at) }}
                        <span v-if="isKeyExpired(k.expires_at)" class="expired-tag">Expired</span>
                      </div>
                      <div class="actions">
                        <button class="btn danger" type="button" :disabled="loading" @click="revoke(k.cred_id)">Revoke</button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div v-if="!isApiAllowed" class="blocked-overlay">
                <div class="blocked-card">
                  <h4>Partner access required</h4>
                  <p>API key tooling is limited to approved partners. Reach out to get added to the allowlist.</p>
                  <a :href="contactSupportHref" class="contact-support-btn">Contact for access</a>
                </div>
              </div>
            </div>
          </div>

          <!-- My Bots tab -->
          <div v-else class="modal-content">
            <div v-if="managedError" class="error">{{ managedError }}</div>

            <div v-if="createdBotBanner" class="callout reveal">
              <div class="note">Bot <strong>@{{ createdBotBanner.user_tag }}</strong> created (UID: <code class="mono">{{ createdBotBanner.uid }}</code>).</div>
              <div v-if="createdBotBanner.signing_secret" class="field">
                <div class="note">Copy your webhook signing secret now (shown once):</div>
                <input readonly :value="createdBotBanner.signing_secret" class="mono" />
                <div class="reveal-actions">
                  <button class="btn secondary" type="button" @click="copySimple(createdBotBanner.signing_secret, 'new_bot_secret')">
                    {{ copiedTag === 'new_bot_secret' ? 'Copied' : 'Copy secret' }}
                  </button>
                  <button class="btn secondary" type="button" @click="createdBotBanner = null">Dismiss</button>
                </div>
              </div>
              <div v-if="createdBotBanner.endpoint_verified === true" class="field-hint">Webhook endpoint verified.</div>
              <div v-else-if="createdBotBanner.endpoint_verified === false" class="field-hint">
                Webhook verification failed: {{ createdBotBanner.verification_error || 'nonce_mismatch' }}
              </div>
            </div>

            <section class="panel">
              <div class="panel-header bot-header-row">
                <div>
                  <h4>Managed bots</h4>
                  <p>Create and configure bots without switching your browser session. Managers can read private messages sent to their bots.</p>
                </div>
                <button class="btn primary" type="button" @click="showAddBot = !showAddBot">
                  {{ showAddBot ? 'Cancel' : '+ Add a bot' }}
                </button>
              </div>

              <div v-if="showAddBot" class="add-bot-form">
                <div class="create-grid">
                  <div class="field">
                    <label for="newBotName">Display name</label>
                    <input id="newBotName" v-model="newBotName" placeholder="e.g. Ruby" />
                  </div>
                  <div class="field">
                    <label for="newBotTag">Bot tag</label>
                    <input id="newBotTag" v-model="newBotTag" placeholder="e.g. ruby" />
                  </div>
                  <div class="field">
                    <label for="newBotEndpoint">Webhook URL (optional)</label>
                    <input id="newBotEndpoint" v-model="newBotEndpoint" placeholder="https://bot.example.com/messages" />
                  </div>
                </div>
                <div class="field-row wrap">
                  <label class="checkbox-label">
                    <input type="checkbox" v-model="newBotPrivate" />
                    Private bot (only managers &amp; accepted connections can message it)
                  </label>
                  <label class="checkbox-label">
                    <input type="checkbox" v-model="newBotGenSecret" />
                    Generate HMAC signing secret
                  </label>
                </div>
                <div class="actions">
                  <button
                    class="btn primary"
                    type="button"
                    :disabled="creatingBot || !newBotName.trim() || !newBotTag.trim()"
                    @click="createNewBot"
                  >
                    {{ creatingBot ? 'Creating…' : 'Create bot' }}
                  </button>
                </div>
              </div>

              <div v-if="managedBotsLoading" class="field-hint">Loading bots…</div>
              <div v-else-if="managedBots.length" class="bot-selector-row">
                <button
                  v-for="b in managedBots"
                  :key="b.uid"
                  type="button"
                  class="bot-chip"
                  :class="{ active: b.uid === selectedBotUid }"
                  @click="selectBot(b.uid)"
                >
                  <span>{{ b.display_name || b.user_tag }}</span>
                  <span class="mono">@{{ b.user_tag }}</span>
                </button>
              </div>
              <div v-else class="field-hint">No managed bots yet. Click "+ Add a bot" to create one.</div>
            </section>

            <section v-if="selectedBot" class="panel">
              <div class="panel-header bot-header-row">
                <div>
                  <h4>{{ selectedBot.display_name }} (@{{ selectedBot.user_tag }})</h4>
                  <div class="field-row wrap">
                    <span class="field-hint inline">UID: <code class="mono">{{ selectedBot.uid }}</code></span>
                    <button class="btn secondary btn-xs" type="button" @click="copySimple(selectedBot.uid, 'bot_uid')">
                      {{ copiedTag === 'bot_uid' ? 'Copied' : 'Copy UID' }}
                    </button>
                  </div>
                </div>
                <button
                  class="btn danger btn-xs"
                  type="button"
                  :disabled="deletingBot"
                  @click="deleteSelectedBot"
                >
                  {{ deletingBot ? 'Deleting…' : 'Delete bot' }}
                </button>
              </div>

              <div class="field">
                <label for="botEndpointUrl">Webhook URL</label>
                <div class="field-row">
                  <input id="botEndpointUrl" v-model="botEndpoint" placeholder="https://bot.example.com/messages" />
                  <span v-if="botEndpointStatus.verified" class="status-badge ok">Verified</span>
                  <span v-if="botEndpoint && !botEndpointStatus.notify" class="status-badge paused">Paused</span>
                  <button class="btn secondary" type="button" :disabled="botSavingEndpoint || !botEndpoint.trim()" @click="saveBotEndpoint(false)">
                    {{ botSavingEndpoint ? 'Saving…' : 'Save' }}
                  </button>
                </div>
              </div>

              <div class="field-row wrap">
                <button class="btn secondary" type="button" :disabled="botVerifying || !botEndpoint.trim()" @click="verifyBotEndpoint">
                  {{ botVerifying ? 'Verifying…' : 'Verify' }}
                </button>
                <button class="btn secondary" type="button" :disabled="botSavingEndpoint || !botEndpoint.trim()" @click="saveBotEndpoint(true)">
                  {{ botEndpointStatus.has_signing_secret ? 'Rotate secret' : 'Generate secret' }}
                </button>
                <button class="btn secondary" type="button" :disabled="botTesting || !botEndpoint.trim()" @click="sendBotTestWebhook">
                  {{ botTesting ? 'Sending test…' : 'Send test webhook' }}
                </button>
                <button class="btn secondary" type="button" :disabled="!botEndpoint.trim()" @click="toggleBotPause">
                  {{ botEndpointStatus.notify ? 'Pause bot' : 'Resume bot' }}
                </button>
              </div>

              <div v-if="botEndpointMsg" class="verification-message" :class="{ ok: botEndpointMsg === 'Endpoint verified' }">
                {{ botEndpointMsg }}
              </div>

              <div v-if="botTestResult" class="test-result" :class="{ ok: botTestResult.ok }">
                <strong>{{ botTestResult.ok ? 'Delivered' : 'Failed' }}</strong>
                <span v-if="botTestResult.status_code"> · HTTP {{ botTestResult.status_code }}</span>
                <span v-if="botTestResult.latency_ms != null"> · {{ botTestResult.latency_ms }}ms</span>
                <span v-if="botTestResult.error_snippet"> — {{ botTestResult.error_snippet }}</span>
              </div>

              <div v-if="botRevealedSecret" class="callout reveal">
                <div class="note">Copy signing secret now (shown once):</div>
                <input readonly :value="botRevealedSecret" class="mono" />
                <div class="reveal-actions">
                  <button class="btn secondary" type="button" @click="copySimple(botRevealedSecret, 'bot_secret')">
                    {{ copiedTag === 'bot_secret' ? 'Copied' : 'Copy' }}
                  </button>
                  <button class="btn secondary" type="button" @click="botRevealedSecret = ''">Dismiss</button>
                </div>
              </div>

              <div class="field" style="margin-top: 12px;">
                <div class="deliveries-header">
                  <span class="field-label">Recent deliveries</span>
                  <button class="btn secondary btn-xs" type="button" :disabled="botDeliveriesLoading" @click="refreshBotDeliveries">
                    {{ botDeliveriesLoading ? 'Refreshing…' : 'Refresh' }}
                  </button>
                </div>
                <div v-if="!botDeliveries.length" class="field-hint">No recent webhook deliveries recorded yet.</div>
                <div v-else class="deliveries-list">
                  <div v-for="d in botDeliveries" :key="d.id" class="delivery-row">
                    <span class="delivery-kind mono">{{ d.kind }}</span>
                    <span class="delivery-outcome" :class="d.outcome">{{ d.outcome }}</span>
                    <span class="mono">{{ d.status_code || '—' }}</span>
                    <span class="mono">{{ d.latency_ms != null ? `${d.latency_ms}ms` : '—' }}</span>
                    <span class="delivery-time mono">{{ formatStamp(d.created_at) }}</span>
                    <div v-if="d.error_snippet" class="delivery-err mono">{{ d.error_snippet }}</div>
                  </div>
                </div>
              </div>

              <div v-if="isApiAllowed" class="field" style="margin-top: 16px;">
                <span class="field-label">Bot API keys</span>
                <div class="create-grid">
                  <div class="field">
                    <label>Label</label>
                    <input v-model="botNewKeyLabel" placeholder="e.g. prod" />
                  </div>
                  <div class="field">
                    <label>Scopes cap</label>
                    <input v-model="botNewKeyScopes" placeholder="messages.read messages.write" />
                  </div>
                  <div class="field">
                    <label>Expires</label>
                    <input type="date" v-model="botNewKeyExpires" :min="minExpiryDate" :max="maxExpiryDate" />
                  </div>
                </div>
                <div class="actions">
                  <button class="btn primary" type="button" :disabled="botCreatingKey" @click="createBotKey">
                    {{ botCreatingKey ? 'Creating…' : 'Create bot API key' }}
                  </button>
                </div>
                <div v-if="botCreatedKeyToken" class="callout success">
                  <div class="note">Copy this bot API key now (shown once):</div>
                  <div class="mono token">{{ botCreatedKeyToken }}</div>
                  <div class="reveal-actions">
                    <button class="btn secondary" type="button" @click="copySimple(botCreatedKeyToken, 'bot_key')">
                      {{ copiedTag === 'bot_key' ? 'Copied' : 'Copy key' }}
                    </button>
                  </div>
                </div>
                <div v-if="botKeys.length" class="deliveries-list" style="margin-top: 8px;">
                  <div v-for="k in botKeys" :key="k.cred_id" class="delivery-row">
                    <span>{{ k.label || '—' }}</span>
                    <span class="mono">{{ k.scopes_cap || '—' }}</span>
                    <span class="mono">exp {{ formatStamp(k.expires_at) }}</span>
                    <button class="btn danger btn-xs" type="button" :disabled="botKeysLoading" @click="revokeBotKey(k.cred_id)">Revoke</button>
                  </div>
                </div>
              </div>

              <div class="field" style="margin-top: 16px;">
                <div class="deliveries-header">
                  <span class="field-label">Connections</span>
                  <button class="btn secondary btn-xs" type="button" :disabled="botConnectionsLoading" @click="refreshBotConnections">
                    {{ botConnectionsLoading ? 'Refreshing…' : 'Refresh' }}
                  </button>
                </div>
                <p class="field-hint">Private bots can only be messaged by their managers and accepted connections.</p>
                <div class="field-row" style="margin-top: 6px;">
                  <input
                    v-model="botConnectTargetUid"
                    type="text"
                    placeholder="Paste a user's UID to connect"
                    @keydown.enter.prevent="sendBotConnectionRequest"
                  />
                  <button
                    class="btn primary"
                    type="button"
                    :disabled="botConnectBusy || !botConnectTargetUid.trim()"
                    @click="sendBotConnectionRequest"
                  >
                    {{ botConnectBusy ? 'Sending…' : 'Connect' }}
                  </button>
                </div>
                <p v-if="botConnectNotice" class="connect-notice">{{ botConnectNotice }}</p>
                <p v-if="botConnectionsError" class="connect-error">{{ botConnectionsError }}</p>

                <div v-if="botConnectionsLoading" class="field-hint" style="margin-top: 8px;">Loading connections…</div>
                <div v-else class="connections-lists">
                  <div v-if="botConnections.incoming?.length" class="conn-group">
                    <div class="conn-group-title">Incoming requests</div>
                    <div v-for="c in botConnections.incoming" :key="c.uid" class="conn-row">
                      <span>{{ c.display_name || c.user_tag }} <code class="mono">@{{ c.user_tag }}</code></span>
                      <div class="conn-actions">
                        <button type="button" class="btn secondary btn-xs" @click="acceptBotConnection(c.uid)">Accept</button>
                        <button type="button" class="btn secondary btn-xs" @click="removeBotConnection(c.uid)">Decline</button>
                      </div>
                    </div>
                  </div>
                  <div v-if="botConnections.accepted?.length" class="conn-group">
                    <div class="conn-group-title">Connected</div>
                    <div v-for="c in botConnections.accepted" :key="c.uid" class="conn-row">
                      <span>{{ c.display_name || c.user_tag }} <code class="mono">@{{ c.user_tag }}</code></span>
                      <button type="button" class="btn secondary btn-xs" @click="removeBotConnection(c.uid)">Remove</button>
                    </div>
                  </div>
                  <div v-if="botConnections.outgoing?.length" class="conn-group">
                    <div class="conn-group-title">Pending outgoing</div>
                    <div v-for="c in botConnections.outgoing" :key="c.uid" class="conn-row">
                      <span>{{ c.display_name || c.user_tag }} <code class="mono">@{{ c.user_tag }}</code></span>
                      <button type="button" class="btn secondary btn-xs" @click="removeBotConnection(c.uid)">Cancel</button>
                    </div>
                  </div>
                  <div
                    v-if="!botConnections.incoming?.length && !botConnections.accepted?.length && !botConnections.outgoing?.length"
                    class="field-hint"
                  >
                    No connections yet.
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <div class="modal-footer">
          <div class="button-group">
            <button class="btn secondary" type="button" @click="emit('close')">Close</button>
          </div>
        </div>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active { transition: opacity var(--transition-fast); }
.fade-enter-from,
.fade-leave-to { opacity: 0; }

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--z-index-modal);
  backdrop-filter: blur(4px);
  padding: var(--space-lg);
}
.modal-container {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  width: min(960px, 100%);
  max-height: 88vh;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.45);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-md);
  padding: var(--space-lg) var(--space-xl);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  background: var(--color-surface-dark);
}
.header-copy h3 {
  margin: 0;
  color: var(--color-text);
  font-size: var(--font-size-xl);
  font-weight: 600;
  line-height: var(--line-height-tight);
}
.header-subtitle {
  margin: var(--space-xxs) 0 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
}
.header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-shrink: 0;
}
.docs-link {
  text-decoration: none;
  gap: 6px;
}
.docs-link:hover {
  color: #fff;
}
.close-button {
  background: none;
  border: none;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
  color: var(--color-text-secondary);
  height: 32px;
  width: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: var(--radius-md);
  flex-shrink: 0;
}
.close-button:hover {
  color: var(--color-text);
  background: var(--color-hover-overlay);
}
.desktop-content-wrapper {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.modal-content {
  padding: var(--space-lg) var(--space-xl);
  overflow-y: auto;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}
.api-section-wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.api-section-wrapper.blocked-state { overflow: hidden; }
.modal-content-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  transition: opacity var(--transition-normal), filter var(--transition-normal);
}
.modal-content-body.is-blurred {
  filter: grayscale(1);
  opacity: 0.4;
  pointer-events: none;
}
.blocked-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: var(--space-lg);
  z-index: 10;
  background: rgba(18, 18, 18, 0.45);
}
.blocked-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-lg);
  padding: var(--space-lg) var(--space-xl);
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
}
.blocked-overlay h4 {
  margin: 0;
  font-size: var(--font-size-lg);
  color: var(--color-text);
}
.blocked-overlay p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  line-height: var(--line-height-normal);
}
.blocked-overlay .contact-support-btn {
  align-self: center;
  background: var(--color-secondary);
  color: #fff;
  padding: var(--space-xs) var(--space-md);
  border-radius: var(--radius-md);
  text-decoration: none;
  font-weight: 600;
  font-size: var(--font-size-sm);
}
.blocked-overlay .contact-support-btn:hover { background: var(--color-secondary-dark); }

.panel {
  background: var(--color-surface-dark);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.panel-header h4 {
  margin: 0;
  font-size: var(--font-size-md);
  font-weight: 600;
  color: var(--color-text);
}
.panel-header p {
  margin: var(--space-xxs) 0 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
  line-height: var(--line-height-normal);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}
.field label,
.field-label {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-secondary);
}
.field input[type="date"] {
  color-scheme: dark;
}
.field input,
.callout input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--color-input-border);
  border-radius: var(--radius-md);
  background: var(--color-input-background);
  color: var(--color-text);
  font-size: var(--font-size-sm);
}
.field input:focus,
.callout input:focus {
  outline: none;
  border-color: var(--color-input-focus-border);
}
.field-row {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.field-row.wrap { flex-wrap: wrap; }
.field-row input { flex: 1; min-width: 0; }

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-xxs);
  border-radius: var(--radius-md);
  padding: 8px 14px;
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast), opacity var(--transition-fast);
}
.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn.primary {
  background: var(--color-secondary);
  color: #fff;
  border: 1px solid transparent;
  min-width: 7.5rem;
}
.btn.primary:hover:not(:disabled) { background: var(--color-secondary-dark); }
.btn.secondary {
  background: var(--color-surface-light);
  color: var(--color-text);
  border: 1px solid var(--color-border-light);
  min-width: 5.5rem;
}
.btn-feedback {
  min-width: 6.75rem;
}
.btn.secondary:hover:not(:disabled) { background: var(--color-hover-overlay); }
.btn.secondary.success {
  border-color: rgba(76, 175, 80, 0.45);
  color: var(--color-success);
  background: rgba(76, 175, 80, 0.12);
}
.btn.danger {
  background: transparent;
  color: var(--color-error);
  border: 1px solid var(--color-border-light);
  min-width: auto;
}
.btn.danger:hover:not(:disabled) {
  background: rgba(220, 53, 69, 0.1);
  border-color: var(--color-error);
}

.callout {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
}
.callout.warning {
  background: rgba(255, 152, 0, 0.1);
  border: 1px solid rgba(255, 152, 0, 0.35);
  color: var(--color-text-secondary);
}
.callout.success {
  background: rgba(76, 175, 80, 0.1);
  border: 1px solid rgba(76, 175, 80, 0.35);
}
.callout.reveal {
  background: var(--color-surface-light);
  border: 1px solid var(--color-border-light);
}
.callout .note {
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
}
.reveal-actions {
  display: flex;
  gap: var(--space-sm);
}

.status-badge {
  font-size: var(--font-size-xs);
  font-weight: 600;
  padding: 4px 8px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  flex-shrink: 0;
}
.status-badge.ok {
  background: rgba(76, 175, 80, 0.12);
  color: var(--color-success);
  border-color: rgba(76, 175, 80, 0.35);
}
.verified-badge {
  color: var(--color-success);
  font-size: var(--font-size-md);
}
.field-hint {
  font-size: var(--font-size-xs);
  color: var(--color-text-secondary);
  line-height: var(--line-height-normal);
}
.field-hint.inline { flex: 1; min-width: 180px; }
.verification-message {
  font-size: var(--font-size-xs);
  color: var(--color-text-secondary);
}
.verification-message.ok { color: var(--color-success); }
.error { color: var(--color-error); font-size: var(--font-size-sm); }

.spinner.small {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 1s linear infinite;
  display: inline-block;
}
@keyframes spin { to { transform: rotate(360deg); } }

.create-grid {
  display: grid;
  grid-template-columns: 1fr 1.2fr 0.9fr;
  gap: var(--space-md);
}
.actions { display: flex; }
.mono {
  font-family: var(--font-family-code);
  font-size: var(--font-size-xs);
}
.token { word-break: break-all; color: var(--color-text); }

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-dark);
}
.table {
  min-width: 820px;
  display: grid;
}
.row {
  display: grid;
  grid-template-columns: 1.1fr 1.2fr 0.9fr 0.9fr 1.1fr auto;
  align-items: center;
  gap: var(--space-md);
  padding: 12px var(--space-md);
  border-bottom: 1px solid var(--color-border);
  font-size: var(--font-size-sm);
}
.row:last-child { border-bottom: none; }
.row.header {
  font-weight: 600;
  font-size: var(--font-size-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
  background: var(--color-surface-light);
}
.row.empty {
  color: var(--color-text-secondary);
  grid-template-columns: 1fr;
}
.row:not(.header):not(.empty):hover {
  background: var(--color-hover-overlay);
}
.expired { color: var(--color-error); }
.expired-tag {
  display: block;
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.modal-footer {
  display: flex;
  padding: var(--space-md) var(--space-xl);
  border-top: 1px solid var(--color-border);
  flex-shrink: 0;
  background: var(--color-surface-dark);
}
.button-group {
  display: flex;
  gap: var(--space-md);
  margin-left: auto;
}

.mobile-warning-container {
  overflow-y: auto;
  flex: 1;
}
.mobile-warning {
  padding: var(--space-xxl) var(--space-lg);
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 280px;
}
.mobile-warning-content {
  text-align: center;
  max-width: 400px;
  color: var(--color-text);
}
.mobile-warning-content svg {
  margin: 0 auto 16px;
  opacity: 0.5;
}
.mobile-warning-content h4 {
  margin: 0 0 12px;
  font-size: var(--font-size-lg);
  font-weight: 600;
}
.mobile-warning-content p {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
  line-height: 1.5;
}

.verify-banner {
  background: rgba(255, 152, 0, 0.12);
  color: var(--color-text);
  border: 1px solid rgba(255, 152, 0, 0.35);
  border-radius: var(--radius-md);
  padding: var(--space-sm) var(--space-md);
  margin: var(--space-md) var(--space-xl) 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-md);
  font-size: var(--font-size-sm);
}
.verify-link {
  color: var(--color-link);
  text-decoration: none;
  font-weight: 600;
  white-space: nowrap;
}
.verify-link:hover { text-decoration: underline; }

.dev-tabs {
  display: flex;
  gap: 8px;
  padding: 10px var(--space-xl) 0;
  border-bottom: 1px solid var(--color-border);
}
.dev-tab {
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--color-text-secondary);
  padding: 8px 12px;
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
}
.dev-tab.active {
  color: var(--color-text-primary);
  border-bottom-color: var(--color-primary);
}
.status-badge.paused {
  background: rgba(245, 158, 11, 0.16);
  color: #fde68a;
  border: 1px solid rgba(245, 158, 11, 0.4);
}
.test-result {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  font-size: 12px;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fecaca;
}
.test-result.ok {
  background: rgba(34, 197, 94, 0.12);
  border-color: rgba(34, 197, 94, 0.35);
  color: #bbf7d0;
}
.deliveries-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.deliveries-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}
.delivery-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--color-border);
  font-size: 12px;
}
.delivery-outcome {
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 11px;
  background: rgba(239, 68, 68, 0.16);
  color: #fecaca;
}
.delivery-outcome.delivered {
  background: rgba(34, 197, 94, 0.16);
  color: #bbf7d0;
}
.delivery-outcome.paused {
  background: rgba(245, 158, 11, 0.16);
  color: #fde68a;
}
.delivery-time {
  margin-left: auto;
  color: var(--color-text-secondary);
}
.delivery-err {
  width: 100%;
  color: #fca5a5;
  font-size: 11px;
  word-break: break-word;
}
.bot-header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.add-bot-form {
  margin-bottom: 12px;
  padding: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: rgba(255, 255, 255, 0.02);
}
.add-bot-form .field-row {
  margin: 12px 0;
}
.checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-text-secondary);
  cursor: pointer;
}
.bot-selector-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.bot-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-primary);
  font-size: 12px;
  cursor: pointer;
}
.bot-chip.active {
  border-color: var(--color-primary);
  background: rgba(89, 137, 88, 0.16);
}
.btn.btn-xs {
  padding: 3px 8px;
  font-size: 11px;
}
.connect-notice {
  margin: 6px 0 0;
  font-size: 12px;
  color: #86efac;
}
.connect-error {
  margin: 6px 0 0;
  font-size: 12px;
  color: #fca5a5;
}
.connections-lists {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 10px;
}
.conn-group-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.conn-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--color-border);
  font-size: 12px;
}
.conn-actions {
  display: flex;
  gap: 6px;
}

@media (max-width: 600px) {
  .modal-header {
    align-items: center;
  }
  .verify-banner {
    flex-direction: column;
    align-items: flex-start;
    margin: var(--space-md);
  }
  .create-grid { grid-template-columns: 1fr; }
  .table { min-width: 720px; }
  .field-row { flex-direction: column; align-items: stretch; }
  .btn { width: 100%; }
  .header-actions .docs-link { width: auto; min-width: 0; padding: 6px 10px; }
}
</style>
