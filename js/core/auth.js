// Store Supabase sessions and guard static pages using the profile role.
import { apiRequest, accessTokenKey, clearStoredSession } from "./api.js";
import { FRONTEND_ONLY } from "../config.js";

const roleKey = "attendance_user_role";
const profileKey = "attendance_user_profile";

function homeForRole(role) {
    const page = role === "owner"
        ? "owner-dashboard.html"
        : role === "teacher"
            ? "teacher-dashboard.html"
            : role === "student" || role === "user"
                ? "user-dashboard.html"
                : "dashboard.html";
    return new URL(`../../pages/${page}`, import.meta.url).href;
}

function activeStorage(rememberMe) {
    return rememberMe ? localStorage : sessionStorage;
}

export async function login(email, password, { rememberMe = true } = {}) {
    if (FRONTEND_ONLY) {
        const normalizedEmail = email.trim().toLowerCase();
        const role = normalizedEmail.includes("owner")
            ? "owner"
            : normalizedEmail.includes("teacher")
                ? "teacher"
                : normalizedEmail.includes("user") || normalizedEmail.includes("student")
                    ? "user"
                    : "admin";
        const profile = {
            id: "offline-user",
            role,
            email: normalizedEmail,
            full_name: role === "admin" ? "Offline Admin" : role === "teacher" ? "Offline Teacher" : role === "owner" ? "Offline Owner" : "Offline User"
        };

        clearStoredSession();
        const storage = activeStorage(rememberMe);
        storage.setItem(accessTokenKey, "offline-demo-token");
        storage.setItem(roleKey, role);
        storage.setItem(profileKey, JSON.stringify(profile));
        return profile;
    }

    const response = await apiRequest("/auth/login", {
        method: "POST",
        authenticated: false,
        body: JSON.stringify({ email, password, remember_me: rememberMe })
    });
    const session = response.data;
    const token = session?.access_token;
    const profile = session?.profile || session?.user?.profile;
    if (!token || !profile?.role) {
        throw new Error("The server returned an incomplete sign-in response.");
    }

    clearStoredSession();
    const storage = activeStorage(rememberMe);
    storage.setItem(accessTokenKey, token);
    storage.setItem(roleKey, profile.role);
    storage.setItem(profileKey, JSON.stringify(profile));
    return profile;
}

export async function logout() {
    try {
        await apiRequest("/auth/logout", { method: "POST" });
    } catch {
        // Clear local credentials even when the API is unreachable.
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
}

export function hasSession() {
    return Boolean(localStorage.getItem(accessTokenKey) || sessionStorage.getItem(accessTokenKey));
}

export function requireRole(allowedRoles = []) {
    const role = getRole();
    if (!hasSession() || !["admin", "owner", "teacher", "student", "user"].includes(role)) {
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
    if (hasSession() && ["admin", "owner", "teacher", "student", "user"].includes(getRole())) {
        window.location.replace(homeForRole(getRole()));
        return;
    }
    clearStoredSession();
    window.location.replace(new URL("../../login.html", import.meta.url).href);
}
