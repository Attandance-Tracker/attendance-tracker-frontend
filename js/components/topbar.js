// Render the shared page header and connect theme and language toggles.
import { toggleTheme } from "../core/theme.js";
import { toggleLocale, translate } from "../core/i18n.js";

let languageLocaleHandler = null;
let themeChangeHandler = null;

function ensureBoxicons() {
    if (window.customElements?.get("box-icon") || document.querySelector('script[src*="boxicons@2.1.4"]')) return;
    const script = document.createElement("script");
    script.src = "https://unpkg.com/boxicons@2.1.4/dist/boxicons.js";
    script.async = true;
    document.head.append(script);
}

function createBoxIcon(name) {
    const icon = document.createElement("box-icon");
    icon.setAttribute("type", "solid");
    icon.setAttribute("name", name);
    icon.setAttribute("color", "currentColor");
    icon.setAttribute("size", "24px");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.classList.add("topbar-icon");
    return icon;
}

export function renderTopbar() {
    const topbar = document.getElementById("topbar");
    if (!topbar) return;
    ensureBoxicons();
    const heading = document.querySelector(".page-heading h1")?.textContent?.trim() || "Attendance Tracker";
    topbar.replaceChildren();
    const pageName = document.createElement("div");
    pageName.className = "topbar-page-name";
    pageName.textContent = heading;
    const actions = document.createElement("div");
    actions.className = "topbar-actions";
    const notificationLink = document.createElement("a");
    notificationLink.className = "button button-quiet topbar-notifications topbar-icon-button";
    notificationLink.href = "./notifications.html";
    notificationLink.setAttribute("aria-label", translate("navNotifications"));
    notificationLink.title = translate("navNotifications");
    notificationLink.append(createBoxIcon("bell"));
    const themeButton = document.createElement("button");
    themeButton.className = "button button-quiet topbar-icon-button";
    themeButton.id = "theme-toggle";
    themeButton.type = "button";
    themeButton.setAttribute("aria-label", "Theme");
    themeButton.title = "Theme";
    const themeIcon = createBoxIcon(document.documentElement.dataset.theme === "dark" ? "moon" : "sun");
    themeButton.append(themeIcon);
    const languageButton = document.createElement("button");
    languageButton.className = "button button-quiet topbar-icon-button topbar-language";
    languageButton.id = "language-toggle";
    languageButton.type = "button";
    languageButton.setAttribute("aria-label", "EN / KH");
    languageButton.title = "EN / KH";
    const languageLabel = document.createElement("span");
    languageLabel.className = "topbar-language-label";
    languageButton.append(languageLabel);
    actions.append(notificationLink, themeButton, languageButton);
    topbar.append(pageName, actions);
    const updateLanguageLabel = (locale = localStorage.getItem("attendance_locale") || "en") => {
        languageLabel.textContent = locale === "km" ? "Kh" : "Eng";
    };
    updateLanguageLabel();
    document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
    if (themeChangeHandler) document.removeEventListener("themechange", themeChangeHandler);
    themeChangeHandler = (event) => {
        themeIcon.setAttribute("name", event.detail?.theme === "dark" ? "moon" : "sun");
    };
    document.addEventListener("themechange", themeChangeHandler);
    document.getElementById("language-toggle")?.addEventListener("click", () => {
        toggleLocale().catch((error) => console.error("Language change failed:", error));
    });
    if (languageLocaleHandler) document.removeEventListener("localechange", languageLocaleHandler);
    languageLocaleHandler = (event) => updateLanguageLabel(event.detail?.locale);
    document.addEventListener("localechange", languageLocaleHandler);
}
