// Load and save the signed-in profile and password through backend routes.
import { initPage } from "../core/page.js";
import { apiRequest } from "../core/api.js";
import { saveProfile } from "../core/auth.js";
import { showToast } from "../core/toast.js";

const profileForm = document.getElementById("profile-form");
const passwordForm = document.getElementById("change-password-form");
const profileButton = document.getElementById("profile-submit");
const passwordButton = document.getElementById("change-password-submit");
const profileStatus = document.getElementById("profile-status");
const passwordStatus = document.getElementById("password-status");

function setBusy(button, busy, label) {
    button.disabled = busy;
    button.classList.toggle("is-loading", busy);
    if (busy) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
    button.lastElementChild.textContent = busy ? label : button.dataset.idleLabel;
}

async function loadProfile() {
    const response = await apiRequest("/auth/me");
    const profile = response.data.profile || response.data.user?.profile;
    if (!profile?.id) throw new Error("Your account profile could not be loaded.");

    profileForm.elements.full_name.value = profile.full_name || "";
    profileForm.elements.email.value = profile.email || "";
    profileForm.elements.phone.value = profile.phone || "";
    profileForm.elements.language.value = profile.language || "en";
    profileForm.elements.role.value = profile.role || "";
    profileForm.elements.student_code.value = profile.student_code || "Not assigned";
    saveProfile(profile);
    const topbarUser = document.querySelector(".topbar-user");
    if (topbarUser) topbarUser.textContent = profile.full_name || profile.email;
}

async function updateProfile(event) {
    event.preventDefault();
    profileStatus.textContent = "";
    setBusy(profileButton, true, "Saving...");
    try {
        const storedProfile = JSON.parse(sessionStorage.getItem("attendance_user_profile")
            || localStorage.getItem("attendance_user_profile") || "null");
        const response = await apiRequest(`/users/${encodeURIComponent(storedProfile.id)}`, {
            method: "PUT",
            body: JSON.stringify({
                full_name: profileForm.elements.full_name.value.trim(),
                phone: profileForm.elements.phone.value.trim() || null,
                language: profileForm.elements.language.value
            })
        });
        saveProfile(response.data);
        profileStatus.textContent = "Profile saved.";
        const topbarUser = document.querySelector(".topbar-user");
        if (topbarUser) topbarUser.textContent = response.data.full_name;
        showToast("Profile updated.", "success");
    } catch (error) {
        profileStatus.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        setBusy(profileButton, false, "");
    }
}

async function changePassword(event) {
    event.preventDefault();
    passwordStatus.textContent = "";
    const newPassword = passwordForm.elements.new_password.value;
    if (newPassword !== passwordForm.elements.confirm_password.value) {
        passwordStatus.textContent = "The new passwords do not match.";
        passwordForm.elements.confirm_password.focus();
        return;
    }

    setBusy(passwordButton, true, "Updating...");
    try {
        const response = await apiRequest("/auth/change-password", {
            method: "PUT",
            body: JSON.stringify({
                current_password: passwordForm.elements.current_password.value,
                new_password: newPassword
            })
        });
        passwordForm.reset();
        passwordStatus.textContent = response.data.message;
        showToast(response.data.message, "success");
    } catch (error) {
        passwordStatus.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        setBusy(passwordButton, false, "");
    }
}

async function init() {
    if (!initPage(["admin", "owner", "teacher", "student"])) return;
    profileButton.dataset.idleLabel = "Save profile";
    passwordButton.dataset.idleLabel = "Update password";
    profileForm?.addEventListener("submit", updateProfile);
    passwordForm?.addEventListener("submit", changePassword);
    try {
        await loadProfile();
    } catch (error) {
        showToast(error.message, "error");
    }
}

init();

