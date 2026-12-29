// Render the shared page header and connect theme and language toggles.
import { toggleTheme } from "../core/theme.js";
import { toggleLocale, translate } from "../core/i18n.js";

let languageLocaleHandler = null;

function createIcon(pathData, label) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "2");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.classList.add("topbar-icon");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData);
    icon.append(path);
    if (label) icon.setAttribute("data-icon", label);
    return icon;
}

function createFilledIcon(markup) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.setAttribute("fill", "currentColor");
    icon.classList.add("topbar-icon");
    icon.innerHTML = markup;
    return icon;
}

export function renderTopbar() {
    const topbar = document.getElementById("topbar");
    if (!topbar) return;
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
    notificationLink.append(createFilledIcon('<path d="M12 2.2a3.8 3.8 0 0 0-3.8 3.8c0 3.1-1.1 5.4-3.2 7.2-.6.5-1 1.1-1 1.8 0 1.2 1 2.2 2.2 2.2h11.6c1.2 0 2.2-1 2.2-2.2 0-.7-.4-1.3-1-1.8-2.1-1.8-3.2-4.1-3.2-7.2A3.8 3.8 0 0 0 12 2.2Z"/><path d="M9.2 18.2h5.6a3 3 0 0 1-5.6 0Z"/>'));
    const themeButton = document.createElement("button");
    themeButton.className = "button button-quiet topbar-icon-button";
    themeButton.id = "theme-toggle";
    themeButton.type = "button";
    themeButton.setAttribute("aria-label", "Theme");
    themeButton.title = "Theme";
    themeButton.append(createFilledIcon('<circle cx="12" cy="12" r="5"/><rect x="10.5" y="1" width="3" height="5" rx="1.5"/><rect x="10.5" y="18" width="3" height="5" rx="1.5"/><rect x="1" y="10.5" width="5" height="3" rx="1.5"/><rect x="18" y="10.5" width="5" height="3" rx="1.5"/><rect x="10.5" y="3" width="3" height="5" rx="1.5" transform="rotate(45 12 12)"/><rect x="10.5" y="16" width="3" height="5" rx="1.5" transform="rotate(45 12 12)"/><rect x="10.5" y="3" width="3" height="5" rx="1.5" transform="rotate(-45 12 12)"/><rect x="10.5" y="16" width="3" height="5" rx="1.5" transform="rotate(-45 12 12)"/>'));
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
    document.getElementById("language-toggle")?.addEventListener("click", () => {
        toggleLocale().catch((error) => console.error("Language change failed:", error));
    });
    if (languageLocaleHandler) document.removeEventListener("localechange", languageLocaleHandler);
    languageLocaleHandler = (event) => updateLanguageLabel(event.detail?.locale);
    document.addEventListener("localechange", languageLocaleHandler);
}
