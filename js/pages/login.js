// Submit login through the backend and provide accessible inline feedback.
import { login } from "../core/auth.js";

function populateFloatingTags() {
    const container = document.querySelector(".floating-tags");
    if (!container) return;

    const labels = ["WEP A", "WEP B", "WEP C", "SNAC"];
    for (let index = 0; index < 24; index += 1) {
        const tag = document.createElement("span");
        tag.className = "floating-tag floating-tag--generated";
        tag.textContent = labels[index % labels.length];
        if (labels[index % labels.length] === "SNAC") {
            tag.classList.add("floating-tag--snac");
        }

        const left = 3 + ((index * 37) % 94);
        const top = 5 + ((index * 29) % 88);
        const size = 58 + (index % 4) * 8;
        tag.style.left = `${left}%`;
        tag.style.top = `${top}%`;
        tag.style.width = `${size}px`;
        tag.style.height = `${size}px`;
        tag.style.animationDelay = `${-(index % 10) * 0.65}s, ${-(index % 7) * 0.45}s`;
        tag.style.animationDuration = `${7 + (index % 5)}s, ${2.8 + (index % 4) * 0.35}s`;
        container.appendChild(tag);
    }
}

function init() {
    populateFloatingTags();
    const form = document.getElementById("login-form");
    const submitButton = document.getElementById("login-submit");
    const passwordInput = document.getElementById("password");
    const passwordToggle = document.getElementById("toggle-password");
    const errorMessage = document.getElementById("login-error");

    const eyeOpenSvg = '<svg class="login-eye-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    const eyeOffSvg = '<svg class="login-eye-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-6.5 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="m1 1 22 22"/></svg>';

    passwordToggle?.addEventListener("click", () => {
        const showPassword = passwordInput.type === "password";
        passwordInput.type = showPassword ? "text" : "password";
        passwordToggle.innerHTML = showPassword ? eyeOffSvg : eyeOpenSvg;
        passwordToggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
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
                form.elements.username.value.trim(),
                form.elements.password.value,
                { rememberMe: form.elements.remember_me.checked }
            );
            const destination = profile.role === "teacher"
                ? "../../pages/teacher-dashboard.html"
                : profile.role === "student"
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
