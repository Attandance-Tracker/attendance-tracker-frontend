// Shared dark glass topbar chrome & theme sync for restyled role pages.
import { apiRequest } from "../core/api.js";
import { getRole } from "../core/auth.js";
import { translate } from "../core/i18n.js";

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";

let activeController = null;
let currentTheme = "dark";

function isDark() {
    return currentTheme !== "light";
}

function updateThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDark();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyTheme(pageKey, theme) {
    currentTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === pageKey) {
        document.body.dataset.overviewTheme = currentTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, currentTheme);
    updateThemeIcon();
}

function titleCase(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

function updateBreadcrumb(pageKey, rootKey, rootFallback, currentKey, currentFallback) {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== pageKey) return;
    const rawRoot = rootKey ? translate(rootKey) : "";
    const rootText = rawRoot && rawRoot !== rootKey ? titleCase(rawRoot) : rootFallback;
    const rawCurrent = currentKey ? translate(currentKey) : "";
    const currentText = rawCurrent && rawCurrent !== currentKey ? rawCurrent : currentFallback;

    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "dk-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "dk-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "dk-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

export function initDarkChrome({
    pageKey,
    rootKey = "overviewEyebrow",
    rootFallback = "School Overview",
    currentKey = "",
    currentFallback = "Dashboard",
    onSearch = null
}) {
    activeController?.abort();
    activeController = new AbortController();
    const { signal } = activeController;

    applyTheme(pageKey, sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    updateBreadcrumb(pageKey, rootKey, rootFallback, currentKey, currentFallback);

    const bell = document.querySelector(".topbar-notifications");
    if (bell) {
        bell.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
        const badge = document.createElement("span");
        badge.className = "topbar-notification-badge";
        badge.hidden = true;
        badge.setAttribute("aria-hidden", "true");
        bell.append(badge);
        apiRequest("/notifications")
            .then((res) => {
                const unread = Number(res?.data?.unread_count ?? res?.data?.unread ?? (Array.isArray(res?.data?.items) ? res.data.items.filter((n) => !n.is_read).length : 0));
                const count = Number.isFinite(unread) ? Math.max(0, unread) : 0;
                badge.textContent = count > 99 ? "99+" : String(count);
                badge.hidden = count === 0;
                bell.setAttribute("aria-label", count ? `Notifications, ${count} unread` : "Notifications");
                bell.classList.toggle("is-read", count === 0);
            })
            .catch(() => {
                bell.classList.add("is-read");
            });
    }

    const langBtn = document.getElementById("language-toggle");
    if (langBtn && langBtn.dataset.dkEnhanced !== "true") {
        langBtn.dataset.dkEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="dk-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="dk-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== pageKey) return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyTheme(pageKey, isDark() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateThemeIcon();

    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== pageKey) return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== pageKey) return;
            updateBreadcrumb(pageKey, rootKey, rootFallback, currentKey, currentFallback);
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
    }, { signal });

    window.addEventListener(CLEANUP_EVENT, () => {
        activeController?.abort();
        activeController = null;
        delete document.body.dataset.overviewTheme;
        const lb = document.getElementById("language-toggle");
        if (lb) delete lb.dataset.dkEnhanced;
    }, { once: true, signal });
}
