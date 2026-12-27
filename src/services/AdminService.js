import apiClient from './apiClient';

/**
 * Admin-only API calls. Requires user to have admin scope; backend returns 403 otherwise.
 */

/**
 * @param {Object} [params]
 * @param {string} [params.from_date] - Start date YYYY-MM-DD (UTC)
 * @param {string} [params.to_date] - End date YYYY-MM-DD (UTC)
 * @param {'beta_testers'|'all_humans'} [params.cohort] - Cohort filter
 * @returns {Promise<Object>}
 */
export function getMetricsOverview(params = {}) {
  return apiClient
    .get('/admin/metrics/overview', { params })
    .then((res) => res.data || {});
}

/**
 * @param {Object} [params]
 * @param {string} [params.from_date] - Start date YYYY-MM-DD (UTC)
 * @param {string} [params.to_date] - End date YYYY-MM-DD (UTC)
 * @returns {Promise<Object>}
 */
export function getMetricsSpend(params = {}) {
  return apiClient
    .get('/admin/metrics/spend', { params })
    .then((res) => res.data || {});
}

/**
 * @param {string} listName - platform_waitlist, platform_beta, api_waitlist, or api_beta
 * @param {{ offset?: number, limit?: number }} [page]
 * @returns {Promise<{ list: string, total: number, offset: number, limit: number, rows: Array }>}
 */
export function getAdmissionList(listName, page = {}) {
  const offset = Number.isFinite(page.offset) ? page.offset : 0;
  const limit = Number.isFinite(page.limit) ? page.limit : 50;
  return apiClient
    .get('/admin/admissions', { params: { list: listName, offset, limit } })
    .then((res) => res.data || { list: listName, total: 0, offset, limit, rows: [] });
}

/**
 * Open the gate for one address on a beta list (`platform_beta` or `api_beta`).
 * Platform beta opens registration, marks as a platform tester, and emails a register link.
 * API beta grants API access (which also opens registration) and marks as an API tester.
 * @param {string} listName
 * @param {string} email
 * @returns {Promise<{ email: string, label: string|null, requested_at: string|null, note: string|null, registration_open: boolean, api_allowed: boolean }>}
 */
export function admitAdmission(listName, email) {
  return apiClient
    .post('/admin/admissions', { list: listName, email })
    .then((res) => res.data);
}

/**
 * List message moderation reports, newest first.
 * @param {{ status?: string, offset?: number, limit?: number }} [params]
 * @returns {Promise<{ total: number, offset: number, limit: number, rows: Array }>}
 */
export function getReports(params = {}) {
  const query = {
    status: params.status || 'open',
    offset: Number.isFinite(params.offset) ? params.offset : 0,
    limit: Number.isFinite(params.limit) ? params.limit : 50,
  };
  return apiClient
    .get('/admin/reports', { params: query })
    .then((res) => res.data || { total: 0, offset: 0, limit: 50, rows: [] });
}

/**
 * Update triage status and/or resolution note on a message report.
 * @param {string} reportId
 * @param {{ status?: string, resolution_note?: string }} payload
 * @returns {Promise<Object>}
 */
export function updateReport(reportId, payload) {
  return apiClient
    .patch(`/admin/reports/${encodeURIComponent(reportId)}`, payload)
    .then((res) => res.data);
}
