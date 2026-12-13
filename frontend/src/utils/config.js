// Dynamic backend URL: same-origin (/api via Nginx) in production; :3001 in local dev
// (VITE_API_URL overrides it in dev, e.g. VITE_API_URL=http://localhost:3011 for a second local stack)
export const API_BASE_URL = import.meta.env?.PROD
  ? ''
  : (import.meta.env?.VITE_API_URL
    || (typeof window !== 'undefined' && window.location?.hostname
      ? `http://${window.location.hostname}:3001`
      : 'http://localhost:3001'));
