// Shared API access: bearer authentication, response parsing, and errors.
import { API_BASE_URL } from "../config.js";

export const accessTokenKey = "attendance_access_token";
export const refreshTokenKey = "attendance_refresh_token";
const loginUrl = new URL("../../login.html", import.meta.url).href;
let refreshPromise = null;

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
        storage.removeItem(refreshTokenKey);
        storage.removeItem("attendance_user_role");
        storage.removeItem("attendance_user_profile");
    }
}

function getRefreshToken() {
    return localStorage.getItem(refreshTokenKey) || sessionStorage.getItem(refreshTokenKey);
}

function saveRefreshedTokens(session) {
    const storage = localStorage.getItem(refreshTokenKey) ? localStorage : sessionStorage;
    storage.setItem(accessTokenKey, session.token);
    storage.setItem(refreshTokenKey, session.refresh_token);
}

async function refreshSession() {
    if (refreshPromise) return refreshPromise;
    const refreshToken = getRefreshToken();
    if (!refreshToken) return false;
    refreshPromise = (async () => {
        const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ refresh_token: refreshToken })
        });
        const payload = await readResponse(response, null);
        const session = payload?.data;
        if (!response.ok || !payload?.success || !session?.token || !session?.refresh_token) return false;
        saveRefreshedTokens(session);
        return true;
    })();
    try {
        return await refreshPromise;
    } finally {
        refreshPromise = null;
    }
}

function isMultipartBody(body) {
    return (typeof FormData !== "undefined" && body instanceof FormData)
        || (typeof Blob !== "undefined" && body instanceof Blob)
        || (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams);
}

async function readResponse(response, responseType) {
    if (response.status === 204) return null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
        try {
            return await response.json();
        } catch {
            return null;
        }
    }
    if (responseType === "text") return response.text();
    if (responseType === "blob") return response.blob();
    if (contentType.startsWith("text/")) return response.text();
    return null;
}

function errorMessage(payload, status) {
    if (typeof payload === "string" && payload) return payload;
    if (typeof payload?.error === "string" && payload.error) return payload.error;
    if (payload?.error?.message) return payload.error.message;
    const details = payload?.error?.details || payload?.details;
    if (Array.isArray(details) && details[0]?.message) {
        return details[0].message;
    }
    if (typeof payload?.message === "string" && payload.message) return payload.message;
    return status ? `The request failed (${status}).` : "The request could not be completed.";
}

export async function apiRequest(path, options = {}) {
    const {
        authenticated = true,
        headers: suppliedHeaders = {},
        onResponse,
        responseType,
        refreshAttempted = false,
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

    const payload = await readResponse(response, responseType);
    if (typeof onResponse === "function") {
        onResponse({ status: response.status, url: response.url, payload });
    }

    if (response.status === 401 && payload?.error?.code === "UNAUTHENTICATED" && authenticated && !refreshAttempted
        && !path.startsWith("/auth/refresh")) {
        try {
            if (await refreshSession()) return apiRequest(path, { ...options, refreshAttempted: true });
        } catch {
            // The normal 401 path below clears the expired session and redirects.
        }
    }
    if (response.status === 401 && !path.startsWith("/auth/login")) {
        clearStoredSession();
        window.location.replace(loginUrl);
    }
    if (!response.ok) {
        throw new ApiError(errorMessage(payload, response.status), response.status,
            payload?.error?.code || "REQUEST_FAILED", payload);
    }

    if (payload?.success === true && Object.hasOwn(payload, "data")) return payload;
    return { success: true, data: payload };
}
