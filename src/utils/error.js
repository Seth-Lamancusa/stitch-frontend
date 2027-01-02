export function normalizeError(input, fallbackMessage) {
  if (!input) return { code: null, message: fallbackMessage || 'An error occurred' };
  if (typeof input === 'string') {
    const mapped = mapCodeToMessage(input);
    return { code: mapped ? input : null, message: mapped || input };
  }
  // HTTP style error (including AxiosError, which is instanceof Error)
  if (input.response) {
    const status = input.response?.status;
    const serverDetail = input.response?.data?.detail;
    const serverCode = input.response?.data?.code || (typeof serverDetail === 'string' && mapCodeToMessage(serverDetail) ? serverDetail : null) || input.code || null;
    const mapped = mapCodeToMessage(serverCode) || mapCodeToMessage(serverDetail);
    const serverMessage = mapped || serverDetail || input.response?.data?.message || input.message;
    const code = serverCode || (status ? `HTTP_${status}` : null);
    const message = serverMessage || fallbackMessage || 'An error occurred';
    return { code, message };
  }
  if (input instanceof Error) {
    return { code: input.message || null, message: mapCodeToMessage(input.message) || input.message || fallbackMessage || 'An error occurred' };
  }
  const serverCode = input.code || null;
  const message = mapCodeToMessage(serverCode) || input.message || fallbackMessage || 'An error occurred';
  return { code: serverCode, message };
}

export function isRecipientNotAllowedError(error) {
  if (!error) return false;
  if (typeof error === 'string') return error === 'recipient_not_allowed';
  const detail = error.response?.data?.detail;
  const code = error.response?.data?.code || error.code;
  return detail === 'recipient_not_allowed' || code === 'recipient_not_allowed' || error.message === 'recipient_not_allowed';
}

export function recipientNotAllowedToast(context = 'send') {
  if (context === 'add') {
    return {
      title: 'Private recipient',
      message: 'You need an accepted connection to add this private account unless they are already on the message.',
      duration: 6000,
    };
  }
  return {
    title: 'Private recipient',
    message: 'You need an accepted connection to message this private account, unless they are already on the parent message.',
    duration: 6000,
  };
}

function mapCodeToMessage(code) {
  if (!code || typeof code !== 'string') return null;
  const mapping = {
    user_tag_conflict: 'That tag is already taken',
    user_tag_in_use: 'That tag is already taken',
    email_conflict: 'That email is already in use',
    phone_conflict: 'That phone number is already in use',
    multiple_emails_not_allowed: 'Only one email is allowed per account',
    multiple_phones_not_allowed: 'Only one phone number is allowed per account',
    multiple_endpoints_not_allowed: 'Only one endpoint is allowed per account',
    recipient_not_allowed: 'You need an accepted connection to message this private account, unless they are already on the parent message.',
  };
  return mapping[code] || null;
}


