// Request a Supabase password recovery email through the backend API.
import { apiRequest } from "../core/api.js";

const form = document.getElementById("forgot-password-form");
const submitButton = document.getElementById("forgot-submit");
const message = document.getElementById("forgot-message");

form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.hidden = true;
    message.classList.remove("field-error");
    submitButton.disabled = true;
    submitButton.classList.add("is-loading");
    submitButton.setAttribute("aria-busy", "true");

    try {
        const response = await apiRequest("/auth/forgot-password", {
            method: "POST",
            authenticated: false,
            body: JSON.stringify({ email: form.elements.email.value.trim() })
        });
        message.textContent = response.data.message;
        message.hidden = false;
    } catch (error) {
        message.textContent = error.message;
        message.classList.add("field-error");
        message.hidden = false;
    } finally {
        submitButton.disabled = false;
        submitButton.classList.remove("is-loading");
        submitButton.removeAttribute("aria-busy");
    }
});
