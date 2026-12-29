export function cloneContextView(contextView) {
  if (!contextView || typeof contextView !== 'object') return null;
  const anchorId = contextView.anchorId;
  const ids = Array.isArray(contextView.ids) ? contextView.ids : null;
  if (!anchorId || !ids || ids.length === 0) return null;
  return { anchorId, ids: [...ids] };
}

export function normalizeOpenAnnotationIds(openAnnotationIds) {
  const seen = new Set();
  const result = [];
  const add = (id) => {
    if (id == null) return;
    const key = String(id).trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(key);
  };

  if (Array.isArray(openAnnotationIds)) {
    for (const id of openAnnotationIds) add(id);
  } else if (openAnnotationIds && typeof openAnnotationIds === 'object') {
    for (const [id, isOpen] of Object.entries(openAnnotationIds)) {
      if (isOpen) add(id);
    }
  }
  return result;
}

export function captureThreadSnapshot({
  path,
  contextView = null,
  openAnnotationIds = null,
  extraOpenAnnotationId = null,
  historyPosition = null,
} = {}) {
  if (typeof path !== 'string' || !path) return null;
  const openIds = normalizeOpenAnnotationIds(openAnnotationIds);
  if (extraOpenAnnotationId != null) {
    const extra = String(extraOpenAnnotationId).trim();
    if (extra && !openIds.includes(extra)) openIds.push(extra);
  }
  return {
    path,
    contextView: cloneContextView(contextView),
    openAnnotationIds: openIds,
    historyPosition: Number.isInteger(historyPosition) ? historyPosition : null,
  };
}

export function pushThreadBackEntry(stack, entry) {
  const list = Array.isArray(stack) ? stack : [];
  if (!entry || typeof entry.path !== 'string' || !entry.path) return [...list];
  return [...list, entry];
}

export function popThreadBackEntry(stack) {
  if (!Array.isArray(stack) || stack.length === 0) {
    return { entry: null, stack: [] };
  }
  return {
    entry: stack[stack.length - 1],
    stack: stack.slice(0, -1),
  };
}

export function syncStackOnPopstate(stack, targetPosition) {
  if (!Array.isArray(stack)) return [];
  if (!Number.isInteger(targetPosition)) return [...stack];
  return stack.filter(
    (entry) => !Number.isInteger(entry?.historyPosition) || entry.historyPosition < targetPosition
  );
}
