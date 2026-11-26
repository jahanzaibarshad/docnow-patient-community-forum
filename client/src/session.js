export const SESSION_KEY = 'docnow_session_token';
export function readToken() {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}
export function saveToken(token) {
  try {
    localStorage.setItem(SESSION_KEY, token);
  } catch {
    throw new Error(
      'Browser storage is unavailable. Enable local storage to sign in.',
    );
  }
}
export function removeToken() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage may be disabled */
  }
}
