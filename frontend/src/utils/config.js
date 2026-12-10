// Dynamic backend URL: same-origin (/api via Nginx) in production; :3001 in local dev
export const API_BASE_URL = import.meta.env?.PROD
  ? ''
  : (typeof window !== 'undefined' && window.location?.hostname
      ? `http://${window.location.hostname}:3001`
      : 'http://localhost:3001');
