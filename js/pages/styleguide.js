// Let reviewers preview every component in the saved light or dark theme.
import { toggleTheme } from "../core/theme.js";

const themeButton = document.getElementById("styleguide-theme-toggle");
const themeColor = document.querySelector('meta[name="theme-color"]');

function updateThemeButton() {
    const darkMode = document.documentElement.dataset.theme === "dark";
    if (themeButton) {
        themeButton.textContent = darkMode ? "Switch to light mode" : "Switch to dark mode";
        themeButton.setAttribute("aria-pressed", String(darkMode));
    }
    themeColor?.setAttribute("content", darkMode ? "#0b1220" : "#f8fafc");
}

themeButton?.addEventListener("click", () => {
    toggleTheme();
    updateThemeButton();
});

updateThemeButton();
