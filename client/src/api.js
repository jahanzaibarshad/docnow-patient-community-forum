import axios from 'axios';
const http = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
});
export async function api(path, { token, signal, method = 'GET', body } = {}) {
  try {
    const response = await http.request({
      url: path,
      method,
      data: body,
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    return response.data;
  } catch (failure) {
    if (axios.isCancel(failure)) {
      const error = new Error('Request cancelled.');
      error.name = 'AbortError';
      throw error;
    }
    const error = new Error(
      failure.response?.data?.message ||
        (failure.code === 'ECONNABORTED'
          ? 'Request timed out. Please try again.'
          : 'Cannot reach DocNow. Check your connection and try again.'),
    );
    error.status = failure.response?.status;
    throw error;
  }
}
