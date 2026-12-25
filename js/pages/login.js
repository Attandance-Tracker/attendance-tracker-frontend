// Submit login through the backend and provide accessible inline feedback.
import { login } from "../core/auth.js";

function init() {
    const form = document.getElementById("login-form");
    const submitButton = document.getElementById("login-submit");
    const passwordInput = document.getElementById("password");
    const passwordToggle = document.getElementById("toggle-password");
    const errorMessage = document.getElementById("login-error");

    document.querySelectorAll("[data-demo-email]").forEach((button) => {
        button.addEventListener("click", () => {
            form.elements.email.value = button.dataset.demoEmail;
            form.elements.password.value = "password123";
            form.elements.email.focus();
        });
    });

    passwordToggle?.addEventListener("click", () => {
        const showPassword = passwordInput.type === "password";
        passwordInput.type = showPassword ? "text" : "password";
        passwordToggle.textContent = showPassword ? "Hide" : "Show";
        passwordToggle.setAttribute("aria-pressed", String(showPassword));
    });

    form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        errorMessage.hidden = true;
        errorMessage.textContent = "";
        submitButton.disabled = true;
        submitButton.classList.add("is-loading");
        submitButton.setAttribute("aria-busy", "true");

        try {
            const profile = await login(
                form.elements.email.value.trim(),
                form.elements.password.value,
                { rememberMe: form.elements.remember_me.checked }
            );
            const destination = profile.role === "owner"
                ? "../../pages/owner-dashboard.html"
                : profile.role === "teacher"
                    ? "../../pages/teacher-dashboard.html"
                    : profile.role === "student" || profile.role === "user"
                        ? "../../pages/user-dashboard.html"
                        : "../../pages/dashboard.html";
            window.location.assign(new URL(destination, import.meta.url).href);
        } catch (error) {
            errorMessage.textContent = error.message || "Sign-in failed. Check your details and try again.";
            errorMessage.hidden = false;
        } finally {
            submitButton.disabled = false;
            submitButton.classList.remove("is-loading");
            submitButton.removeAttribute("aria-busy");
        }
    });
}

init();
