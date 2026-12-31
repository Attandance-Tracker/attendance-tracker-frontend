// Store backend bearer sessions and guard static pages using the user's role.
import { apiRequest, accessTokenKey, refreshTokenKey, clearStoredSession } from "./api.js";

const roleKey = "attendance_user_role";
const profileKey = "attendance_user_profile";
const supportedRoles = ["admin", "teacher", "student"];

function homeForRole(role) {
    const page = role === "teacher"
        ? "teacher-dashboard.html"
        : role === "student"
            ? "user-dashboard.html"
            : "dashboard.html";
    return new URL(`../../pages/${page}`, import.meta.url).href;
}

function activeStorage(rememberMe) {
    return rememberMe ? localStorage : sessionStorage;
}

export async function login(username, password, { rememberMe = true } = {}) {
    const response = await apiRequest("/auth/login", {
        method: "POST",
        authenticated: false,
        body: JSON.stringify({ username: username.trim(), password })
    });
    const session = response.data;
    const user = session?.user;
    if (!session?.token || !session?.refresh_token || !user?.id || !user?.role) {
        throw new Error("The server returned an incomplete sign-in response.");
    }

    clearStoredSession();
    const storage = activeStorage(rememberMe);
    storage.setItem(accessTokenKey, session.token);
    storage.setItem(refreshTokenKey, session.refresh_token);
    storage.setItem(roleKey, user.role);
    storage.setItem(profileKey, JSON.stringify(user));
    return user;
}

export async function logout() {
    try {
        await apiRequest("/auth/logout", {
            method: "POST",
            body: JSON.stringify({ refresh_token: localStorage.getItem(refreshTokenKey) || sessionStorage.getItem(refreshTokenKey) || "" })
        });
    } catch {
        // Always discard local credentials, including when the API is offline.
    } finally {
        clearStoredSession();
        window.location.assign(new URL("../../login.html", import.meta.url).href);
    }
}

export function getRole() {
    return sessionStorage.getItem(roleKey) || localStorage.getItem(roleKey);
}

export function getProfile() {
    const serialized = sessionStorage.getItem(profileKey) || localStorage.getItem(profileKey) || "null";
    try {
        return JSON.parse(serialized);
    } catch {
        clearStoredSession();
        return null;
    }
}

export function saveProfile(profile) {
    const storage = localStorage.getItem(accessTokenKey) ? localStorage : sessionStorage;
    storage.setItem(profileKey, JSON.stringify(profile));
    window.dispatchEvent(new Event("attendance:profileupdated"));
}

export function hasSession() {
    return Boolean(localStorage.getItem(accessTokenKey) || sessionStorage.getItem(accessTokenKey));
}

export function requireRole(allowedRoles = []) {
    const role = getRole();
    if (!hasSession() || !supportedRoles.includes(role)) {
        clearStoredSession();
        window.location.replace(new URL("../../login.html", import.meta.url).href);
        return false;
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
        window.location.replace(homeForRole(role));
        return false;
    }
    return true;
}

export function redirectForCurrentSession() {
    if (hasSession() && supportedRoles.includes(getRole())) {
        window.location.replace(homeForRole(getRole()));
        return;
    }
    clearStoredSession();
    window.location.replace(new URL("../../login.html", import.meta.url).href);
}
