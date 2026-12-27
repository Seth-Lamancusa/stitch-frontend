<template>
  <TabViewLayout>
    <div class="admin-reports-view">
      <nav class="admin-nav" aria-label="Admin">
        <router-link to="/admin/metrics">Metrics</router-link>
        <router-link to="/admin/admissions">Admissions</router-link>
        <router-link to="/admin/reports">Reports</router-link>
      </nav>

      <div class="page-header">
        <h1 class="page-title">Message reports</h1>
        <p class="page-description">
          Moderation queue for user and anonymous message reports. Each report keeps a snapshot of the message at the time it was filed.
        </p>
      </div>

      <div class="status-switch" role="group" aria-label="Report status filter">
        <button
          v-for="tab in STATUS_TABS"
          :key="tab.id"
          type="button"
          class="status-btn"
          :class="{ active: tab.id === selectedStatus }"
          :aria-pressed="tab.id === selectedStatus"
          @click="chooseStatus(tab.id)"
        >
          {{ tab.label }}
        </button>
      </div>

      <div v-if="error" class="error-message" role="alert">
        {{ error }}
      </div>

      <div v-if="loading && rows.length === 0" class="loading-state">
        <div class="loading-spinner"></div>
        <p>Loading reports…</p>
      </div>

      <div v-else-if="!error && rows.length === 0 && page === 0" class="empty-state">
        <p>No reports with this status.</p>
      </div>

      <div v-else-if="!error" class="reports-wrapper">
        <p v-if="rows.length" class="truncation">
          Showing {{ rangeStart }}–{{ rangeEnd }} of {{ total }}. Newest first.
        </p>

        <div class="reports-list">
          <article v-for="row in rows" :key="row.id" class="report-card">
            <header class="report-card-header">
              <div class="report-badges">
                <span class="reason-badge">{{ reasonLabel(row.reason) }}</span>
                <span class="status-badge" :class="`status-${row.status}`">{{ row.status }}</span>
              </div>
              <span class="report-time">{{ formatWhen(row.created_at) }}</span>
            </header>

            <div class="report-meta">
              <div>
                <strong>Reporter:</strong>
                <span v-if="row.reporter_tag">@{{ row.reporter_tag }}</span>
                <span v-else-if="row.reporter_uid">uid:{{ row.reporter_uid }}</span>
                <span v-else>
                  Anonymous<span v-if="row.reporter_email"> ({{ row.reporter_email }})</span>
                </span>
              </div>
              <div>
                <strong>Author:</strong>
                <span v-if="row.reported_author_tag">@{{ row.reported_author_tag }}</span>
                <span v-else-if="row.reported_author_uid">uid:{{ row.reported_author_uid }}</span>
                <span v-else>Unknown</span>
              </div>
              <div>
                <strong>Message:</strong>
                <router-link
                  v-if="row.message_exists"
                  :to="`/thread/${row.message_id}`"
                  class="message-link"
                >
                  {{ row.message_id }}
                </router-link>
                <span v-else class="deleted-badge">{{ row.message_id }} (deleted)</span>
              </div>
            </div>

            <div class="report-snapshot">
              <div v-if="row.snapshot?.subject" class="snapshot-subject">
                {{ row.snapshot.subject }}
              </div>
              <p class="snapshot-content">
                {{ row.snapshot?.content || '(No text content)' }}
              </p>
            </div>

            <div v-if="row.details" class="report-details">
              <strong>Reporter note:</strong> {{ row.details }}
            </div>

            <div class="report-triage">
              <label class="triage-status-label">
                <span>Status</span>
                <select
                  v-model="drafts[row.id].status"
                  class="triage-select"
                  :disabled="savingId === row.id"
                >
                  <option value="open">Open</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="actioned">Actioned</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </label>

              <label class="triage-note-label">
                <span>Resolution note</span>
                <textarea
                  v-model="drafts[row.id].resolution_note"
                  rows="2"
                  maxlength="2000"
                  class="triage-textarea"
                  placeholder="Optional internal note…"
                  :disabled="savingId === row.id"
                />
              </label>

              <div class="triage-actions">
                <button
                  type="button"
                  class="status-btn save-btn"
                  :disabled="savingId === row.id || !isDirty(row)"
                  @click="saveRow(row)"
                >
                  {{ savingId === row.id ? 'Saving…' : 'Save' }}
                </button>
                <span v-if="row.reviewed_at" class="reviewed-meta">
                  Last updated {{ formatWhen(row.reviewed_at) }}
                  <template v-if="row.reviewer_tag"> by @{{ row.reviewer_tag }}</template>
                </span>
                <span v-if="rowError && rowError.id === row.id" class="row-error" role="alert">
                  {{ rowError.message }}
                </span>
              </div>
            </div>
          </article>
        </div>

        <div v-if="page > 0 || hasNext" class="pager">
          <button type="button" class="status-btn" :disabled="page === 0 || loading" @click="go(page - 1)">
            Previous
          </button>
          <span>Page {{ page + 1 }} of {{ pageCount }}</span>
          <button type="button" class="status-btn" :disabled="!hasNext || loading" @click="go(page + 1)">
            Next
          </button>
        </div>
      </div>
    </div>
  </TabViewLayout>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useStore } from 'vuex';
import TabViewLayout from '../../components/layouts/TabViewLayout.vue';
import { getReports, updateReport } from '../../services/AdminService.js';

const STATUS_TABS = [
  { id: 'open', label: 'Open' },
  { id: 'reviewed', label: 'Reviewed' },
  { id: 'actioned', label: 'Actioned' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'all', label: 'All' },
];

const REASON_LABELS = {
  spam: 'Spam',
  harassment: 'Harassment / hate speech',
  violence: 'Violence / threats',
  illegal_csam: 'CSAM / illegal',
  privacy: 'Privacy / impersonation',
  other: 'Other',
};

const pageSize = 50;
const store = useStore();

const selectedStatus = ref('open');
const page = ref(0);
const rows = ref([]);
const total = ref(0);
const loading = ref(false);
const error = ref('');
const savingId = ref('');
const rowError = ref(null);
const drafts = reactive({});

const rangeStart = computed(() => (rows.value.length ? page.value * pageSize + 1 : 0));
const rangeEnd = computed(() => page.value * pageSize + rows.value.length);
const hasNext = computed(() => rangeEnd.value < total.value);
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

function reasonLabel(reason) {
  return REASON_LABELS[reason] || reason;
}

function formatWhen(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function syncDrafts(list) {
  for (const row of list) {
    drafts[row.id] = {
      status: row.status || 'open',
      resolution_note: row.resolution_note || '',
    };
  }
}

function isDirty(row) {
  const draft = drafts[row.id];
  if (!draft) return false;
  return (
    draft.status !== (row.status || 'open') ||
    draft.resolution_note.trim() !== (row.resolution_note || '').trim()
  );
}

async function load() {
  loading.value = true;
  error.value = '';
  rowError.value = null;
  try {
    const res = await getReports({
      status: selectedStatus.value,
      offset: page.value * pageSize,
      limit: pageSize,
    });
    rows.value = Array.isArray(res.rows) ? res.rows : [];
    total.value = Number.isFinite(res.total) ? res.total : rows.value.length;
    syncDrafts(rows.value);
  } catch (err) {
    error.value = err?.response?.data?.detail || err?.message || 'Failed to load reports.';
  } finally {
    loading.value = false;
  }
}

function chooseStatus(statusId) {
  if (selectedStatus.value === statusId) return;
  selectedStatus.value = statusId;
  page.value = 0;
  load();
}

function go(nextPage) {
  if (nextPage < 0) return;
  page.value = nextPage;
  load();
}

async function saveRow(row) {
  const draft = drafts[row.id];
  if (!draft || savingId.value) return;
  savingId.value = row.id;
  rowError.value = null;
  try {
    const updated = await updateReport(row.id, {
      status: draft.status,
      resolution_note: draft.resolution_note,
    });
    const idx = rows.value.findIndex((r) => r.id === row.id);
    if (idx !== -1) {
      if (selectedStatus.value !== 'all' && updated.status !== selectedStatus.value) {
        rows.value.splice(idx, 1);
        total.value = Math.max(0, total.value - 1);
      } else {
        rows.value[idx] = updated;
        drafts[row.id] = {
          status: updated.status || 'open',
          resolution_note: updated.resolution_note || '',
        };
      }
    }
    store.dispatch('ui/showToast', { message: 'Report updated.', type: 'success' });
  } catch (err) {
    rowError.value = {
      id: row.id,
      message: err?.response?.data?.detail || err?.message || 'Could not save report.',
    };
  } finally {
    savingId.value = '';
  }
}

onMounted(load);
</script>

<style scoped>
.admin-reports-view {
  max-width: 980px;
  margin: 0 auto;
  padding: 20px 16px 48px;
}

.admin-nav {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border, rgba(0, 0, 0, 0.1));
}

.admin-nav a {
  text-decoration: none;
  color: inherit;
  opacity: 0.7;
  font-weight: 500;
}

.admin-nav a.router-link-active {
  opacity: 1;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.page-header {
  margin-bottom: 16px;
}

.page-title {
  margin: 0 0 6px;
  font-size: 1.5rem;
}

.page-description {
  margin: 0;
  opacity: 0.78;
  font-size: 0.94rem;
}

.status-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}

.status-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.18));
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.88rem;
  cursor: pointer;
}

.status-btn.active {
  background: var(--color-accent, #2d6cdf);
  border-color: var(--color-accent, #2d6cdf);
  color: #ffffff;
  font-weight: 600;
}

.status-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.error-message {
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(196, 71, 71, 0.12);
  color: var(--color-error, #c44747);
  margin-bottom: 16px;
}

.loading-state,
.empty-state {
  padding: 32px 0;
  text-align: center;
  opacity: 0.75;
}

.truncation {
  font-size: 0.85rem;
  opacity: 0.72;
  margin: 0 0 12px;
}

.reports-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.report-card {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.14));
  background: var(--color-surface, transparent);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.report-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.report-badges {
  display: flex;
  align-items: center;
  gap: 8px;
}

.reason-badge,
.status-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
}

.reason-badge {
  background: rgba(196, 71, 71, 0.14);
  color: var(--color-error, #c44747);
}

.status-badge {
  text-transform: capitalize;
  background: rgba(0, 0, 0, 0.08);
}

.status-badge.status-open {
  background: rgba(217, 130, 43, 0.18);
  color: #a65c12;
}

.status-badge.status-actioned {
  background: rgba(61, 153, 112, 0.18);
  color: #267350;
}

.report-time {
  font-size: 0.82rem;
  opacity: 0.7;
}

.report-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 0.88rem;
}

.message-link {
  color: var(--color-accent, #2d6cdf);
  text-decoration: underline;
}

.deleted-badge {
  opacity: 0.65;
  font-style: italic;
}

.report-snapshot {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--color-surface-subtle, rgba(0, 0, 0, 0.04));
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.08));
}

.snapshot-subject {
  font-weight: 600;
  font-size: 0.9rem;
  margin-bottom: 4px;
}

.snapshot-content {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
}

.report-details {
  font-size: 0.88rem;
  line-height: 1.4;
}

.report-triage {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border, rgba(0, 0, 0, 0.08));
}

.triage-status-label,
.triage-note-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 600;
}

.triage-select,
.triage-textarea {
  font: inherit;
  font-size: 0.88rem;
  font-weight: 400;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.18));
  background: var(--color-input-bg, transparent);
  color: inherit;
}

.triage-select {
  max-width: 180px;
}

.triage-textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
}

.triage-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.save-btn {
  background: var(--color-accent, #2d6cdf);
  border-color: var(--color-accent, #2d6cdf);
  color: #ffffff;
  font-weight: 600;
}

.reviewed-meta {
  font-size: 0.8rem;
  opacity: 0.7;
}

.row-error {
  font-size: 0.82rem;
  color: var(--color-error, #c44747);
}

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin-top: 20px;
}
</style>
