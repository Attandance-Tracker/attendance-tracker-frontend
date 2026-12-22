// Centralize backend fetches, bearer-token storage, and standard API errors.
import { API_BASE_URL, FRONTEND_ONLY } from "../config.js";

const accessTokenKey = "attendance_access_token";
const loginUrl = new URL("../../login.html", import.meta.url).href;

export class ApiError extends Error {
    constructor(message, status = 0, code = "REQUEST_FAILED", body = null) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.body = body;
    }
}

export function getStoredAccessToken() {
    return localStorage.getItem(accessTokenKey) || sessionStorage.getItem(accessTokenKey);
}

export function clearStoredSession() {
    for (const storage of [localStorage, sessionStorage]) {
        storage.removeItem(accessTokenKey);
        storage.removeItem("attendance_user_role");
        storage.removeItem("attendance_user_profile");
    }
}

function isMultipartBody(body) {
    return (typeof FormData !== "undefined" && body instanceof FormData)
        || (typeof Blob !== "undefined" && body instanceof Blob)
        || (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams);
}

function offlineResponse(path) {
    const route = path.split("?")[0];

    if (route === "/reports/dashboard") {
        const today = { rate: 0, present: 0, late: 0, absent: 0 };
        return {
            stats: {
                today,
                yesterday: { present: 0, late: 0, absent: 0 },
                rate_change: null,
                today_sessions: 0
            },
            trend: [],
            by_class: [],
            status_split: { present: 0, late: 0, absent: 0, excused: 0 },
            today_sessions: [],
            risk_students: [],
            top_absentees: [],
            recent_activity: []
        };
    }
    if (route === "/reports/student-dashboard") {
        return { classes: [], stats: {}, upcoming_sessions: [], recent_attendance: [] };
    }
    if (route === "/face/status" || route.endsWith("/face/status")) {
        return { registered: false, sample_count: 0 };
    }
    if (route === "/notifications") {
        return { items: [], total: 0, total_pages: 1, unread_count: 0 };
    }
    if (route === "/settings") {
        return {};
    }
    if (route === "/sessions" || route.includes("/roster")) {
        return { items: [], total: 0, total_pages: 1 };
    }
    return { items: [], total: 0, total_pages: 1 };
}

export async function apiRequest(path, options = {}) {
    const {
        authenticated = true,
        headers: suppliedHeaders = {},
        onResponse,
        ...fetchOptions
    } = options;
    const headers = new Headers(suppliedHeaders);

    if (fetchOptions.body && !headers.has("Content-Type") && !isMultipartBody(fetchOptions.body)) {
        headers.set("Content-Type", "application/json");
    }

    if (authenticated) {
        const token = getStoredAccessToken();
        if (token) headers.set("Authorization", `Bearer ${token}`);
    }

    if (FRONTEND_ONLY) {
        return { success: true, data: offlineResponse(path) };
    }

    let response;
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...fetchOptions,
            cache: fetchOptions.cache ?? "no-store",
            headers
        });
    } catch {
        throw new ApiError("Could not connect to the server. Check that the backend is running.", 0, "NETWORK_ERROR");
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        payload = null;
    }
    if (typeof onResponse === "function") {
        onResponse({ status: response.status, url: response.url, payload });
    }

    if (response.status === 401 && !path.startsWith("/auth/login")) {
        clearStoredSession();
        window.location.assign(loginUrl);
    }

    if (!response.ok || payload?.success !== true) {
        const failure = payload?.error || {};
        throw new ApiError(
            failure.message || "The request could not be completed.",
            response.status,
            failure.code || "REQUEST_FAILED",
            payload
        );
    }
    return payload;
}

export { accessTokenKey };
