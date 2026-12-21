import axios from 'axios';
import { SERVER_URL, API_BASE } from '../config';

export const API_URL = API_BASE;
export const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || SERVER_URL)
  .trim()
  .replace(/\/+$/, '');

const api = axios.create({
  baseURL: API_BASE,
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('auction_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getMediaUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${SOCKET_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function getErrorMessage(err, fallback = 'Something went wrong') {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.errors?.[0]?.message ||
    err?.message ||
    fallback
  );
}

export default api;
