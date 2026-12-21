export const SERVER_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

export const API_BASE = `${SERVER_URL}/api`;
