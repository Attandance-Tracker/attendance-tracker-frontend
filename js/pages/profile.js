// Profile screen actions and account data.
import { initPage } from "../core/page.js";
import { initDarkChrome } from "../components/dark-chrome.js";
import { apiRequest } from "../core/api.js";
import { logout, saveProfile } from "../core/auth.js";
import { showToast } from "../core/toast.js";

const profileForm = document.getElementById("profile-form");
const profileStatus = document.getElementById("profile-status");
let avatarObjectUrl = null;
let editingProfile = false;
let currentProfile = null;

function initials(name = "") {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "U";
}

function roleTitle(role = "") {
    const normalized = String(role).toLowerCase();
    const labels = { admin: "System Administrator", teacher: "Teacher", student: "Student", owner: "Owner", user: "Student" };
    return labels[normalized] || (normalized ? `${normalized[0].toUpperCase()}${normalized.slice(1)}` : "Account");
}

function renderProfileSummary(profile) {
    currentProfile = profile;
    const displayName = profile.full_name || profile.username || profile.email || "School account";
    const role = String(profile.role || "account");
    const active = profile.is_active !== false;
    document.getElementById("profile-hero-name").textContent = displayName;
    document.getElementById("profile-role-badge").textContent = role[0].toUpperCase() + role.slice(1);
    document.getElementById("profile-summary-meta").textContent = `${roleTitle(role)} | Account ID ${profile.username || profile.id || "—"} | ${active ? "Active" : "Inactive"}`;
    document.getElementById("profile-hero-initial").textContent = initials(displayName).slice(0, 1);
    document.getElementById("profile-security-email").textContent = profile.email || "Not provided";
    document.getElementById("profile-security-role").textContent = roleTitle(role);
    const status = document.getElementById("profile-security-status");
    status.textContent = active ? "Active" : "Inactive";
    status.classList.toggle("is-inactive", !active);
}

async function loadAvatar(available) {
    const image = document.getElementById("profile-avatar-preview");
    const remove = document.getElementById("remove-profile-avatar");
    if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
    avatarObjectUrl = null;
    image.hidden = true;
    image.removeAttribute("src");
    remove.hidden = !available;
    document.getElementById("profile-hero-initial").hidden = false;
    if (!available) return;
    try {
        const response = await apiRequest("/auth/me/avatar", { responseType: "blob" });
        avatarObjectUrl = URL.createObjectURL(response.data);
        image.onload = () => {
            image.hidden = false;
            document.getElementById("profile-hero-initial").hidden = true;
        };
        image.onerror = () => {
            image.hidden = true;
            document.getElementById("profile-hero-initial").hidden = false;
            remove.hidden = true;
        };
        image.src = avatarObjectUrl;
    } catch (error) {
        if (error.status !== 404) showToast(error.message, "error");
        remove.hidden = true;
    }
}

function setEditing(enabled) {
    editingProfile = enabled;
    profileForm.elements.full_name.readOnly = !enabled;
    profileForm.elements.phone.readOnly = !enabled;
    profileForm.elements.language.disabled = !enabled;
    document.getElementById("save-profile").hidden = !enabled;
    document.getElementById("profile-details-card").hidden = !enabled;
    document.getElementById("profile-edit-toggle").querySelector("span").textContent = enabled ? "Cancel" : "Edit Profile";
}

async function loadProfile() {
    profileStatus.textContent = "Loading account details...";
    profileStatus.classList.remove("field-error");
    try {
        const response = await apiRequest("/auth/me");
        const profile = response.data.user;
        if (!profile?.id || !profile.username || !profile.role) {
            throw new Error("The server returned incomplete account details.");
        }
        profileForm.elements.username.value = profile.username;
        profileForm.elements.email.value = profile.email || "";
        profileForm.elements.role.value = roleTitle(profile.role);
        profileForm.elements.full_name.value = profile.full_name || "";
        profileForm.elements.phone.value = profile.phone || "";
        profileForm.elements.language.value = profile.language || "en";
        renderProfileSummary(profile);
        saveProfile(profile);
        await loadAvatar(Boolean(profile.avatar_url));
        setEditing(false);
        profileStatus.textContent = "Account details loaded.";
    } catch (error) {
        profileStatus.textContent = error.message;
        profileStatus.classList.add("field-error");
        showToast(error.message, "error");
    }
}

function exportProfile() {
    if (!currentProfile) {
        showToast("Account details are still loading.", "warning");
        return;
    }
    const exported = {
        full_name: currentProfile.full_name || "",
        username: currentProfile.username || "",
        email: currentProfile.email || "",
        role: currentProfile.role || "",
        phone: currentProfile.phone || "",
        language: currentProfile.language || "en",
        account_status: currentProfile.is_active === false ? "inactive" : "active"
    };
    const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `${(currentProfile.username || "account").replace(/[^a-z0-9_-]/gi, "_")}-profile.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

function init() {
    if (!initPage(["admin", "teacher", "student"])) return;
    initDarkChrome({
        pageKey: "profile",
        rootKey: "overviewEyebrow",
        rootFallback: "School Overview",
        currentKey: "navProfile",
        currentFallback: "Profile"
    });

    profileForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = document.getElementById("save-profile");
        button.disabled = true;
        profileStatus.textContent = "Saving profile...";
        profileStatus.classList.remove("field-error");
        try {
            const response = await apiRequest("/auth/me", {
                method: "PATCH",
                body: JSON.stringify({
                    full_name: profileForm.elements.full_name.value.trim(),
                    phone: profileForm.elements.phone.value.trim(),
                    language: profileForm.elements.language.value
                })
            });
            const profile = { ...currentProfile, ...response.data.user };
            profileForm.elements.full_name.value = profile.full_name || "";
            profileForm.elements.phone.value = profile.phone || "";
            renderProfileSummary(profile);
            saveProfile(profile);
            profileStatus.textContent = "Profile saved.";
            showToast("Profile saved.", "success");
            setEditing(false);
        } catch (error) {
            profileStatus.textContent = error.message;
            profileStatus.classList.add("field-error");
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    });

    const passwordForm = document.getElementById("password-form");
    passwordForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = document.getElementById("password-status");
        const button = document.getElementById("save-password");
        if (passwordForm.elements.new_password.value !== passwordForm.elements.confirm_password.value) {
            status.textContent = "The new passwords do not match.";
            status.classList.add("field-error");
            return;
        }
        button.disabled = true;
        status.textContent = "Changing password...";
        status.classList.remove("field-error");
        try {
            await apiRequest("/auth/me/password", {
                method: "PUT",
                body: JSON.stringify({
                    current_password: passwordForm.elements.current_password.value,
                    new_password: passwordForm.elements.new_password.value
                })
            });
            passwordForm.reset();
            status.textContent = "Password changed. Sign in again with the new password.";
            showToast("Password changed. Please sign in again.", "success");
            window.setTimeout(() => window.location.assign(new URL("../../login.html", import.meta.url)), 900);
        } catch (error) {
            status.textContent = error.message;
            status.classList.add("field-error");
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    });

    const uploadAvatar = async () => {
        const button = document.getElementById("profile-avatar-upload-trigger");
        const fileInput = document.getElementById("profile-avatar-file");
        const file = fileInput.files?.[0];
        if (!file) {
            showToast("Choose a PNG, JPG, or WebP image first.", "warning");
            return;
        }
        if (!new Set(["image/png", "image/jpeg", "image/webp"]).has(file.type) || file.size < 1 || file.size > 2 * 1024 * 1024) {
            showToast("Choose a PNG, JPG, or WebP image up to 2 MB.", "error");
            fileInput.value = "";
            return;
        }
        button.disabled = true;
        try {
            await apiRequest("/auth/me/avatar", { method: "PUT", body: file });
            if (currentProfile) {
                currentProfile.avatar_url = "/auth/me/avatar";
                saveProfile(currentProfile);
            }
            await loadAvatar(true);
            showToast("Profile photo updated.", "success");
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
            fileInput.value = "";
        }
    };

    document.getElementById("profile-avatar-upload-trigger").addEventListener("click", () => {
        document.getElementById("profile-avatar-file").click();
    });
    document.getElementById("profile-avatar-file").addEventListener("change", uploadAvatar);
    document.getElementById("profile-export").addEventListener("click", exportProfile);
    document.getElementById("remove-profile-avatar").addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            await apiRequest("/auth/me/avatar", { method: "DELETE" });
            if (currentProfile) {
                currentProfile.avatar_url = null;
                saveProfile(currentProfile);
            }
            await loadAvatar(false);
            showToast("Profile photo removed.", "success");
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    });
    document.getElementById("profile-edit-toggle").addEventListener("click", async () => {
        if (editingProfile) {
            await loadProfile();
            return;
        }
        setEditing(true);
        document.getElementById("profile-details-card").scrollIntoView({ behavior: "smooth", block: "center" });
        profileForm.elements.full_name.focus();
    });
    document.querySelectorAll(".password-visibility-toggle").forEach((toggle) => {
        toggle.addEventListener("click", () => {
            const input = document.getElementById(toggle.dataset.passwordTarget);
            const showing = input.type === "text";
            input.type = showing ? "password" : "text";
            toggle.setAttribute("aria-label", `${showing ? "Show" : "Hide"} ${toggle.dataset.passwordTarget.replaceAll("-", " ")}`);
        });
    });
    document.getElementById("profile-logout").addEventListener("click", logout);

    const cleanupAvatar = () => {
        if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
        avatarObjectUrl = null;
    };
    window.addEventListener("pagehide", cleanupAvatar, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupAvatar, { once: true });
    loadProfile();
}

init();
