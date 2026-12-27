function plural(count, singular, pluralWord = `${singular}s`) {
  return count === 1 ? singular : pluralWord;
}

/**
 * Summarize the response from PATCH /v1/messages/public/batch so the UI
 * never hides partial or total permission failures.
 */
export function summarizeBatchPublicityResult(data, isPublic, totalRequested = 0) {
  const updated = Number(data?.updated_count ?? 0);
  const failed = Number(data?.failed_count ?? 0);
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  const total = updated + failed > 0 ? updated + failed : Number(totalRequested || 0);
  const permissionDenied = errors.filter(
    (entry) => typeof entry?.error === 'string' && /permission denied/i.test(entry.error)
  ).length;
  const targetLabel = isPublic ? 'public' : 'private';

  if (failed === 0) {
    return {
      status: 'ok',
      title: isPublic ? 'Conversation Made Public' : 'Conversation Made Private',
      message: `Updated ${updated} ${plural(updated, 'message')} to ${targetLabel}.`,
      detail: '',
      updated,
      failed,
      total,
      permissionDenied,
    };
  }

  const stillPublicNote = !isPublic ? ' and may still be public' : '';

  if (updated > 0) {
    const detail = permissionDenied > 0
      ? `Only the author (or a bot's manager) can change a message's visibility. Unchanged messages kept their previous visibility${stillPublicNote}.`
      : `Unchanged messages kept their previous visibility${stillPublicNote}.`;
    return {
      status: 'partial',
      title: 'Visibility Partially Updated',
      message: `Updated ${updated} of ${total} ${plural(total, 'message')} to ${targetLabel}. ${failed} ${plural(failed, 'message')} could not be changed.`,
      detail,
      updated,
      failed,
      total,
      permissionDenied,
    };
  }

  const detail = permissionDenied > 0
    ? `Only the author (or a bot's manager) can change a message's visibility.${!isPublic ? ' Messages in this conversation may still be public.' : ''}`
    : `Messages kept their previous visibility${stillPublicNote}.`;

  return {
    status: 'none',
    title: 'No Messages Updated',
    message: `Could not change visibility on any of the ${total} ${plural(total, 'message')} in this conversation.`,
    detail,
    updated,
    failed,
    total,
    permissionDenied,
  };
}
