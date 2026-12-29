// Read the signed-in account from the backend authentication endpoint.
import { initPage } from "../core/page.js";
import { apiRequest } from "../core/api.js";
import { saveProfile } from "../core/auth.js";
import { showToast } from "../core/toast.js";

const profileForm = document.getElementById("profile-form");
const profileStatus = document.getElementById("profile-status");
let avatarObjectUrl = null;

async function loadAvatar(available) {
    const image = document.getElementById("profile-avatar-preview");
    const remove = document.getElementById("remove-profile-avatar");
    if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
    avatarObjectUrl = null;
    image.hidden = true;
    remove.hidden = !available;
    if (!available) return;
    try {
        const response = await apiRequest("/auth/me/avatar", { responseType: "blob" });
        avatarObjectUrl = URL.createObjectURL(response.data);
        image.src = avatarObjectUrl;
        image.hidden = false;
    } catch (error) {
        if (error.status !== 404) showToast(error.message, "error");
        remove.hidden = true;
    }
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
        profileForm.elements.role.value = profile.role;
        profileForm.elements.full_name.value = profile.full_name || "";
        profileForm.elements.phone.value = profile.phone || "";
        profileForm.elements.language.value = profile.language || "en";
        saveProfile(profile);
        await loadAvatar(Boolean(profile.avatar_url));
        profileStatus.textContent = "Account details loaded.";
    } catch (error) {
        profileStatus.textContent = error.message;
        profileStatus.classList.add("field-error");
    }
}

function init() {
    if (!initPage(["admin", "teacher", "student"])) return;
    profileForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = document.getElementById("save-profile");
        button.disabled = true;
        profileStatus.textContent = "Saving profile...";
        try {
            const response = await apiRequest("/auth/me", {
                method: "PATCH",
                body: JSON.stringify({
                    full_name: profileForm.elements.full_name.value.trim(),
                    phone: profileForm.elements.phone.value.trim(),
                    language: profileForm.elements.language.value
                })
            });
            const profile = response.data.user;
            profileForm.elements.full_name.value = profile.full_name || "";
            profileForm.elements.phone.value = profile.phone || "";
            saveProfile(profile);
            profileStatus.textContent = "Profile saved.";
            showToast("Profile saved.", "success");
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
    document.getElementById("upload-profile-avatar").addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const file = document.getElementById("profile-avatar-file").files?.[0];
        if (!file) {
            showToast("Choose a PNG, JPG, or WebP image first.", "warning");
            return;
        }
        if (!new Set(["image/png", "image/jpeg", "image/webp"]).has(file.type) || file.size < 1 || file.size > 2 * 1024 * 1024) {
            showToast("Choose a PNG, JPG, or WebP image up to 2 MB.", "error");
            return;
        }
        button.disabled = true;
        try {
            await apiRequest("/auth/me/avatar", { method: "PUT", body: file });
            await loadAvatar(true);
            showToast("Profile photo updated.", "success");
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    });
    document.getElementById("remove-profile-avatar").addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            await apiRequest("/auth/me/avatar", { method: "DELETE" });
            await loadAvatar(false);
            showToast("Profile photo removed.", "success");
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    });
    const cleanupAvatar = () => {
        if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
        avatarObjectUrl = null;
    };
    window.addEventListener("pagehide", cleanupAvatar, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupAvatar, { once: true });
    loadProfile();
}

init();
