<template>
  <TabViewLayout>
    <div class="admin-metrics-view">
      <nav class="admin-nav" aria-label="Admin">
        <router-link to="/admin/metrics">Metrics</router-link>
        <router-link to="/admin/admissions">Admissions</router-link>
        <router-link to="/admin/reports">Reports</router-link>
      </nav>

      <div class="page-header">
        <h1 class="page-title">Beta Usage &amp; Spend Analytics</h1>
        <p class="page-description">
          Topology-based multi-bot, multiplayer, and LLM spend metrics. Hover any card or stat for its exact definition.
        </p>
      </div>

      <div class="filters">
        <div class="filter-row">
          <label for="admin-metrics-from">From</label>
          <input
            id="admin-metrics-from"
            v-model="fromDate"
            type="date"
            class="filter-input"
            aria-label="Start date YYYY-MM-DD"
          />
          <label for="admin-metrics-to">To</label>
          <input
            id="admin-metrics-to"
            v-model="toDate"
            type="date"
            class="filter-input"
            aria-label="End date YYYY-MM-DD"
          />
          <label for="admin-metrics-cohort">Cohort</label>
          <select
            id="admin-metrics-cohort"
            v-model="cohort"
            class="filter-select"
            aria-label="Cohort filter"
            @change="fetchData"
          >
            <option value="beta_testers">Beta testers</option>
            <option value="all_humans">All humans</option>
          </select>
          <button
            type="button"
            class="refresh-btn"
            :disabled="loading"
            aria-label="Refresh"
            @click="fetchData"
          >
            {{ loading ? 'Loading...' : 'Refresh' }}
          </button>
        </div>
      </div>

      <div v-if="error" class="error-message" role="alert">
        {{ error }}
      </div>

      <div v-if="loading && !overview" class="loading-state">
        <div class="loading-spinner"></div>
        <p>Loading analytics...</p>
      </div>

      <template v-else-if="overview">
        <!-- Headline KPI cards -->
        <section class="kpi-grid" aria-label="Headline metrics">
          <div class="kpi-card has-tip" tabindex="0">
            <div class="kpi-header">
              <span class="kpi-label">Active Users</span>
              <span class="tip-icon" aria-hidden="true">?</span>
            </div>
            <div class="kpi-value">{{ overview.baseline.active_users }}</div>
            <div class="kpi-sub">{{ cohort === 'beta_testers' ? 'Beta cohort' : 'All humans' }}</div>
            <div class="tip-bubble" role="tooltip">
              Distinct users in the selected cohort who authored at least one organic (non-import, non-part, non-tool) message in the date range.
            </div>
          </div>

          <div class="kpi-card has-tip" tabindex="0">
            <div class="kpi-header">
              <span class="kpi-label">Human Messages</span>
              <span class="tip-icon" aria-hidden="true">?</span>
            </div>
            <div class="kpi-value">{{ fmtInt(overview.baseline.human_messages) }}</div>
            <div class="kpi-sub">{{ fmtInt(overview.baseline.conversations) }} conversations</div>
            <div class="tip-bubble" role="tooltip">
              Total organic messages authored by users in the selected cohort, and distinct conversation trees (thread_root) they participated in.
            </div>
          </div>

          <div class="kpi-card has-tip" tabindex="0">
            <div class="kpi-header">
              <span class="kpi-label">Multi-Bot Threads</span>
              <span class="tip-icon" aria-hidden="true">?</span>
            </div>
            <div class="kpi-value">{{ fmtInt(overview.multi_bot.multi_bot_conversations) }}</div>
            <div class="kpi-sub">
              {{ fmtPct(overview.multi_bot.multi_bot_conversation_rate) }} of bot threads
              · {{ overview.multi_bot.users_with_multi_bot_conversation }} users
            </div>
            <div class="tip-bubble" role="tooltip">
              Cohort conversations where 2 or more distinct bots actually authored replies anywhere in the tree (covers both side-by-side and back-and-forth; excludes muted/inherited recipients).
            </div>
          </div>

          <div class="kpi-card has-tip" tabindex="0">
            <div class="kpi-header">
              <span class="kpi-label">Multi-Human Threads</span>
              <span class="tip-icon" aria-hidden="true">?</span>
            </div>
            <div class="kpi-value">{{ fmtInt(overview.multiplayer.multi_human_conversations) }}</div>
            <div class="kpi-sub">
              {{ fmtInt(overview.multiplayer.multi_human_ai_conversations) }} with AI
              · {{ overview.multiplayer.users_in_multi_human_conversations }} users
            </div>
            <div class="tip-bubble" role="tooltip">
              Cohort conversations where 2 or more distinct non-bot humans authored at least one organic message, plus how many of those also included at least one bot reply.
            </div>
          </div>

          <div class="kpi-card has-tip" tabindex="0">
            <div class="kpi-header">
              <span class="kpi-label">Est. LLM Spend</span>
              <span class="tip-icon" aria-hidden="true">?</span>
            </div>
            <div class="kpi-value">{{ fmtUsd(spendTotals.estimated_usd) }}</div>
            <div class="kpi-sub">
              {{ fmtInt(spendTotals.calls) }} calls · {{ fmtUsd(avgSpendPerActiveUser) }}/active user
            </div>
            <div class="tip-bubble" role="tooltip">
              Total LLM spend across all recorded provider calls in the window (exact billed USD from xAI &amp; OpenRouter; LiteLLM/fallback token pricing for Anthropic, OpenAI, Google, and DeepSeek). Per-active-user average uses spend attributed to users in the selected cohort.
            </div>
          </div>
        </section>

        <!-- Pillar 1 & Pillar 2 -->
        <div class="pillars-grid">
          <section class="panel">
            <h2 class="section-title">Pillar 1 — Multi-Bot Workflows</h2>
            <dl class="stat-list">
              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Multi-bot conversations (≥2 bots in tree)
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd>
                  <strong>{{ fmtInt(overview.multi_bot.multi_bot_conversations) }}</strong>
                  / {{ fmtInt(overview.multi_bot.bot_assisted_conversations) }}
                  ({{ fmtPct(overview.multi_bot.multi_bot_conversation_rate) }})
                </dd>
                <div class="tip-bubble" role="tooltip">
                  Conversations (distinct thread_root) in the cohort where ≥2 distinct bots authored messages anywhere in the thread, divided by all cohort conversations that had ≥1 bot reply.
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Parallel multi-bot prompts (≥2 direct bot replies)
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd>
                  <strong>{{ fmtInt(overview.multi_bot.parallel_multi_bot_prompts) }}</strong>
                  / {{ fmtInt(overview.multi_bot.prompted_human_messages) }}
                  ({{ fmtPct(overview.multi_bot.parallel_prompt_rate) }})
                </dd>
                <div class="tip-bubble" role="tooltip">
                  Cohort human messages that received direct reply children from ≥2 distinct bots (side-by-side prompting), divided by all cohort human messages that received ≥1 bot reply. Includes bots whose first reply child is a tool call.
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Avg responding bots per prompted message
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd><strong>{{ overview.multi_bot.avg_bots_per_prompted_message.toFixed(2) }}</strong></dd>
                <div class="tip-bubble" role="tooltip">
                  Average number of distinct bots that directly replied to a cohort human message, across all cohort human messages that got at least one bot reply.
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Bot-to-bot turns (Bot A → Bot B)
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd>
                  <strong>{{ fmtInt(overview.multi_bot.bot_to_bot_turns) }}</strong>
                  across {{ fmtInt(overview.multi_bot.bot_to_bot_conversations) }} threads
                  ({{ overview.multi_bot.users_with_bot_to_bot }} users)
                </dd>
                <div class="tip-bubble" role="tooltip">
                  Direct reply edges where one bot replies to a different bot (Bot A ≠ Bot B) within a cohort conversation. Excludes self-replies from --- thread splits and tool-call chains.
                </div>
              </div>
            </dl>

            <h3 class="subsection-title">Top Bot Pairings</h3>
            <div v-if="overview.multi_bot.top_bot_pairings.length === 0" class="empty-inline">
              No multi-bot pairings in this window.
            </div>
            <div v-else class="table-wrapper">
              <table class="metrics-table" aria-label="Top bot pairings">
                <thead>
                  <tr>
                    <th scope="col">Pair</th>
                    <th scope="col" class="num" title="Distinct cohort conversations where both bots authored at least one message">Threads</th>
                    <th scope="col" class="num" title="Human messages where both bots directly replied side-by-side">Parallel Prompts</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in overview.multi_bot.top_bot_pairings" :key="row.pair">
                    <td>{{ row.pair }}</td>
                    <td class="num">{{ fmtInt(row.threads) }}</td>
                    <td class="num">{{ fmtInt(row.parallel_prompts) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel">
            <h2 class="section-title">Pillar 2 — Multiplayer (Humans + AI)</h2>
            <dl class="stat-list">
              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Multi-human conversations (≥2 human authors)
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd><strong>{{ fmtInt(overview.multiplayer.multi_human_conversations) }}</strong></dd>
                <div class="tip-bubble" role="tooltip">
                  Cohort conversations where 2 or more distinct non-bot, non-managed human users authored at least one organic message (verified by reply/sender topology, not recipient lists).
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Multi-human + AI conversations
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd>
                  <strong>{{ fmtInt(overview.multiplayer.multi_human_ai_conversations) }}</strong>
                  ({{ fmtPct(overview.multiplayer.multi_human_ai_rate) }} of multi-human)
                </dd>
                <div class="tip-bubble" role="tooltip">
                  Subset of multi-human conversations where at least one bot also authored a message in the same thread.
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Avg humans per multi-human thread
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd><strong>{{ overview.multiplayer.avg_humans_per_multi_human_conversation.toFixed(2) }}</strong></dd>
                <div class="tip-bubble" role="tooltip">
                  Mean number of distinct human authors across all multi-human conversations in the window.
                </div>
              </div>

              <div class="stat-row has-tip" tabindex="0">
                <dt>
                  Users participating in multi-human threads
                  <span class="tip-icon" aria-hidden="true">?</span>
                </dt>
                <dd><strong>{{ fmtInt(overview.multiplayer.users_in_multi_human_conversations) }}</strong></dd>
                <div class="tip-bubble" role="tooltip">
                  Distinct users from the selected cohort who authored at least one message in a multi-human conversation.
                </div>
              </div>
            </dl>
          </section>
        </div>

        <!-- Per-User Breakdown -->
        <section class="panel">
          <h2 class="section-title">Per-User Breakdown</h2>
          <div v-if="userRows.length === 0" class="empty-inline">
            No active users in the selected cohort and date range.
          </div>
          <div v-else class="table-wrapper">
            <table class="metrics-table" aria-label="Per-user breakdown">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Cohort</th>
                  <th scope="col" class="num" title="Distinct UTC calendar days this user authored a message">Active Days</th>
                  <th scope="col" class="num" title="Organic messages authored by this user">Messages</th>
                  <th scope="col" class="num" title="Distinct conversation trees this user authored in">Threads</th>
                  <th scope="col" class="num" title="Threads with ≥2 distinct bot authors">Multi-Bot</th>
                  <th scope="col" class="num" title="Prompts by this user with ≥2 direct bot replies">Parallel</th>
                  <th scope="col" class="num" title="Threads with ≥2 distinct human authors">Multi-Human</th>
                  <th scope="col" class="num" title="Estimated USD for LLM calls triggered by this user (including ping prompts)">Est. Spend</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in userRows" :key="u.uid">
                  <td>
                    <span class="user-tag">{{ u.user_tag || u.uid }}</span>
                    <span v-if="u.last_active" class="muted-sub">
                      last {{ u.last_active.slice(0, 10) }}
                    </span>
                  </td>
                  <td>
                    <span v-if="u.is_admin" class="badge badge-admin">admin</span>
                    <span v-else-if="u.is_platform_tester" class="badge badge-tester">beta</span>
                    <span v-else class="badge">member</span>
                  </td>
                  <td class="num">{{ u.active_days }}</td>
                  <td class="num">{{ fmtInt(u.messages) }}</td>
                  <td class="num">{{ fmtInt(u.conversations) }}</td>
                  <td class="num">{{ fmtInt(u.multi_bot_threads) }}</td>
                  <td class="num">{{ fmtInt(u.parallel_prompts) }}</td>
                  <td class="num">{{ fmtInt(u.multi_human_threads) }}</td>
                  <td class="num">{{ fmtUsd(u.estimated_usd) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Spend by Bot / Model -->
        <section class="panel">
          <h2 class="section-title">LLM Spend by Bot &amp; Model</h2>
          <p v-if="spendTotals.unmapped_calls > 0" class="muted-note">
            {{ fmtInt(spendTotals.unmapped_calls) }} calls had unmapped models (tokens recorded; USD excluded from total).
          </p>
          <div v-if="spendByModel.length === 0" class="empty-inline">
            No LLM usage events recorded in this date range yet.
          </div>
          <div v-else class="table-wrapper">
            <table class="metrics-table" aria-label="LLM spend by model">
              <thead>
                <tr>
                  <th scope="col">Bot</th>
                  <th scope="col">Model</th>
                  <th scope="col" class="num" title="Total provider API calls recorded">Calls</th>
                  <th scope="col" class="num" title="Normalized non-cached input tokens">Input</th>
                  <th scope="col" class="num" title="Prompt cache read tokens">Cached</th>
                  <th scope="col" class="num" title="Total billable output tokens (including thinking/reasoning tokens; reasoning subset shown in parentheses)">Output (Reasoning)</th>
                  <th scope="col" class="num" title="Exact provider USD (xAI/OpenRouter) or computed from token pricing table">Est. USD</th>
                  <th scope="col" title="provider = exact billed cost from API; pricing_table = computed from LiteLLM/fallback rates; unmapped = no rate found">Source</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="m in spendByModel" :key="`${m.bot_id}-${m.provider}-${m.model}-${m.cost_source}`">
                  <td>{{ m.bot_id }}</td>
                  <td>
                    <span class="mono">{{ m.model }}</span>
                    <span class="muted-sub">{{ m.provider }}</span>
                  </td>
                  <td class="num">{{ fmtInt(m.calls) }}</td>
                  <td class="num">{{ fmtCompact(m.input_tokens) }}</td>
                  <td class="num">{{ fmtCompact(m.cached_input_tokens) }}</td>
                  <td class="num">
                    {{ fmtCompact(m.output_tokens) }}
                    <span v-if="m.reasoning_tokens > 0" class="muted-sub">
                      ({{ fmtCompact(m.reasoning_tokens) }})
                    </span>
                  </td>
                  <td class="num"><strong>{{ fmtUsd(m.estimated_usd) }}</strong></td>
                  <td><span class="badge">{{ m.cost_source }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </div>
  </TabViewLayout>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import TabViewLayout from '../../components/layouts/TabViewLayout.vue';
import { getMetricsOverview, getMetricsSpend } from '../../services/AdminService.js';

function isoDateUtc(daysOffset = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

const fromDate = ref(isoDateUtc(-29));
const toDate = ref(isoDateUtc(0));
const cohort = ref('beta_testers');

const overview = ref(null);
const spend = ref(null);
const loading = ref(false);
const error = ref('');

const spendTotals = computed(() => {
  return (
    spend.value?.totals || {
      calls: 0,
      estimated_usd: 0,
      unmapped_calls: 0,
      input_tokens: 0,
      cached_input_tokens: 0,
      output_tokens: 0,
      reasoning_tokens: 0,
    }
  );
});

const spendByModel = computed(() => spend.value?.by_model || []);

const spendByUserMap = computed(() => {
  const map = new Map();
  for (const row of spend.value?.by_user || []) {
    if (row.uid) map.set(row.uid, row.estimated_usd || 0);
  }
  return map;
});

const userRows = computed(() => {
  const users = overview.value?.per_user || [];
  return users.map((u) => ({
    ...u,
    estimated_usd: spendByUserMap.value.get(u.uid) || 0,
  }));
});

const avgSpendPerActiveUser = computed(() => {
  const active = overview.value?.baseline?.active_users || 0;
  if (!active) return 0;
  const cohortSpend = userRows.value.reduce((acc, u) => acc + (u.estimated_usd || 0), 0);
  return cohortSpend / active;
});

function fmtInt(n) {
  return Number(n || 0).toLocaleString();
}

function fmtPct(r) {
  return `${(Number(r || 0) * 100).toFixed(1)}%`;
}

function fmtUsd(v) {
  const num = Number(v || 0);
  if (num > 0 && num < 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toFixed(2)}`;
}

function fmtCompact(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

async function fetchData() {
  error.value = '';
  loading.value = true;
  try {
    const dateParams = {};
    if (fromDate.value) dateParams.from_date = fromDate.value;
    if (toDate.value) dateParams.to_date = toDate.value;

    const [overviewRes, spendRes] = await Promise.all([
      getMetricsOverview({ ...dateParams, cohort: cohort.value }),
      getMetricsSpend(dateParams),
    ]);
    overview.value = overviewRes;
    spend.value = spendRes;
  } catch (err) {
    const msg = err.response?.data?.detail || err.message || 'Failed to load analytics';
    error.value = msg;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.admin-metrics-view {
  padding: 8px 12px 24px;
  max-width: 1120px;
  margin: 0 auto;
  color: var(--color-text);
}

.admin-nav {
  display: flex;
  gap: 1rem;
  margin-bottom: 1rem;
  font-size: 0.875rem;
}

.admin-nav a {
  color: var(--color-text-secondary);
  text-decoration: none;
}

.admin-nav a.router-link-active {
  color: var(--color-text);
  font-weight: 600;
}

.page-header {
  margin-bottom: 1rem;
}

.page-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-text);
  margin: 0 0 0.25rem 0;
}

.page-description {
  font-size: 0.875rem;
  color: var(--color-text-secondary);
  margin: 0;
}

.filters {
  margin-bottom: 1.25rem;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.85rem;
}

.filter-row label {
  font-size: 0.85rem;
  color: var(--color-text-secondary);
}

.filter-input,
.filter-select {
  padding: 0.35rem 0.5rem;
  font-size: 0.85rem;
  background: var(--color-input-background, var(--color-surface-light, var(--color-surface)));
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 4px;
}

.refresh-btn {
  padding: 0.35rem 0.75rem;
  font-size: 0.85rem;
  cursor: pointer;
  background: var(--color-primary);
  color: var(--color-text-inverse, #fff);
  border: 1px solid var(--color-primary);
  border-radius: 4px;
}

.refresh-btn:hover:not(:disabled) {
  opacity: 0.9;
}

.refresh-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Unified surface styling for KPI cards and panels */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
  gap: 0.75rem;
  margin-bottom: 1.1rem;
}

.kpi-card,
.panel {
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.kpi-card {
  padding: 0.75rem 0.9rem;
}

.kpi-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
}

.kpi-label {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
}

.kpi-value {
  font-size: 1.45rem;
  font-weight: 700;
  color: var(--color-text);
  margin: 0.2rem 0;
  font-variant-numeric: tabular-nums;
}

.kpi-sub {
  font-size: 0.78rem;
  color: var(--color-text-secondary);
}

.pillars-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 0.9rem;
  margin-bottom: 0.9rem;
}

.panel {
  padding: 0.95rem 1rem;
  margin-bottom: 0.9rem;
}

.pillars-grid .panel {
  margin-bottom: 0;
}

.section-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text);
  margin: 0 0 0.65rem 0;
}

.subsection-title {
  font-size: 0.85rem;
  font-weight: 600;
  margin: 0.9rem 0 0.45rem 0;
  color: var(--color-text-secondary);
}

.stat-list {
  margin: 0;
}

.stat-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.75rem;
  padding: 0.42rem 0.35rem;
  margin: 0 -0.35rem;
  border-bottom: 1px solid var(--color-border);
  border-radius: 4px;
  font-size: 0.85rem;
}

.stat-row:hover,
.stat-row:focus-visible {
  background: var(--color-hover-overlay, rgba(128, 128, 128, 0.08));
  outline: none;
}

.stat-row dt {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--color-text-secondary);
}

.stat-row dd {
  margin: 0;
  text-align: right;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

/* Hoverable & focusable definition tooltips */
.has-tip {
  position: relative;
  cursor: help;
}

.has-tip:focus-visible {
  outline: 1px solid var(--color-primary);
  outline-offset: 2px;
}

.tip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 1px solid var(--color-border);
  font-size: 0.68rem;
  font-weight: 600;
  line-height: 1;
  color: var(--color-text-secondary);
  flex-shrink: 0;
}

.tip-bubble {
  position: absolute;
  left: 0;
  top: calc(100% + 6px);
  z-index: 40;
  width: min(300px, 80vw);
  padding: 0.55rem 0.7rem;
  border-radius: 6px;
  background: var(--color-surface-light, var(--color-surface));
  color: var(--color-text);
  border: 1px solid var(--color-border);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
  font-size: 0.78rem;
  line-height: 1.4;
  font-weight: 400;
  text-align: left;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 0.14s ease, visibility 0.14s ease;
}

.has-tip:hover > .tip-bubble,
.has-tip:focus-visible > .tip-bubble {
  opacity: 1;
  visibility: visible;
}

.table-wrapper {
  overflow-x: auto;
}

.metrics-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
  color: var(--color-text);
}

.metrics-table th,
.metrics-table td {
  padding: 0.48rem 0.6rem;
  text-align: left;
  border-bottom: 1px solid var(--color-border);
}

.metrics-table th {
  font-weight: 600;
  color: var(--color-text-secondary);
  background: var(--color-surface-light, var(--color-hover-overlay, transparent));
  white-space: nowrap;
}

.metrics-table th[title] {
  cursor: help;
  text-decoration: underline dotted var(--color-border);
  text-underline-offset: 3px;
}

.metrics-table th.num,
.metrics-table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.user-tag {
  font-weight: 500;
  color: var(--color-text);
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
}

.muted-sub {
  display: block;
  font-size: 0.72rem;
  color: var(--color-text-secondary);
}

.muted-note {
  font-size: 0.8rem;
  color: var(--color-text-secondary);
  margin: 0 0 0.5rem 0;
}

.badge {
  display: inline-block;
  padding: 0.12rem 0.45rem;
  border-radius: 999px;
  font-size: 0.72rem;
  background: var(--color-surface-light, var(--color-hover-overlay, rgba(128, 128, 128, 0.16)));
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.badge-tester {
  background: rgba(16, 185, 129, 0.14);
  color: var(--color-success, #10b981);
  border-color: rgba(16, 185, 129, 0.35);
}

.badge-admin {
  background: rgba(79, 140, 255, 0.14);
  color: var(--color-primary);
  border-color: rgba(79, 140, 255, 0.35);
}

.error-message {
  padding: 0.75rem;
  margin-bottom: 1rem;
  background: rgba(220, 38, 38, 0.14);
  color: var(--color-error, #ef4444);
  border: 1px solid var(--color-error, #ef4444);
  border-radius: 4px;
  font-size: 0.875rem;
}

.loading-state,
.empty-inline {
  padding: 1rem 0.5rem;
  text-align: center;
  color: var(--color-text-secondary);
  font-size: 0.85rem;
}

.loading-spinner {
  width: 24px;
  height: 24px;
  margin: 0 auto 0.5rem auto;
  border: 2px solid var(--color-border);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  animation: admin-metrics-spin 0.8s linear infinite;
}

@keyframes admin-metrics-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
