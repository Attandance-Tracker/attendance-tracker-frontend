// Frontend-only/demo mode. Set this to false to reconnect to the API.
export const FRONTEND_ONLY = true;

// Retained for pages that display or construct API endpoints.
const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
export const API_BASE_URL = isLocalHost
    ? `http://${window.location.hostname}:3000/api`
    : `${window.location.origin}/api`;
