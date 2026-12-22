// Submit the one-time recovery token through the backend without storing it.
import { apiRequest } from "../core/api.js";

const form = document.getElementById("reset-password-form");
const submitButton = document.getElementById("reset-submit");
const message = document.getElementById("reset-message");
const fragment = new URLSearchParams(window.location.hash.slice(1));
const accessToken = fragment.get("access_token");
const recoveryType = fragment.get("type");
const recoveryError = fragment.get("error_description");

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("field-error", isError);
    message.hidden = false;
}

if (recoveryError) {
    showMessage("This reset link is invalid or expired. Request a new one.", true);
} else if (recoveryType !== "recovery" || !accessToken) {
    showMessage("Open the password reset link from your email, or request a new link.", true);
} else {
    form.hidden = false;
}

if (accessToken) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}

form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.hidden = true;
    const password = form.elements.new_password.value;
    if (password !== form.elements.confirm_password.value) {
        showMessage("The passwords do not match.", true);
        form.elements.confirm_password.focus();
        return;
    }

    submitButton.disabled = true;
    submitButton.classList.add("is-loading");
    submitButton.setAttribute("aria-busy", "true");
    try {
        const response = await apiRequest("/auth/reset-password", {
            method: "POST",
            authenticated: false,
            body: JSON.stringify({ access_token: accessToken, new_password: password })
        });
        form.hidden = true;
        showMessage(response.data.message);
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        submitButton.disabled = false;
        submitButton.classList.remove("is-loading");
        submitButton.removeAttribute("aria-busy");
    }
});
