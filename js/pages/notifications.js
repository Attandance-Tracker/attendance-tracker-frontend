// Group the current user's notifications by day and support read/delete actions.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let page = 1;
let totalPages = 1;
let refreshTimer = null;
let loading = false;
let unreadCount = 0;

const OVERVIEW_THEME_KEY = "overview_theme";
let ntCleanupController = null;
let ntTheme = "dark";

function isDarkNt() {
    return ntTheme !== "light";
}

function updateNtThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkNt();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyNtTheme(theme) {
    ntTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "notifications") {
        document.body.dataset.overviewTheme = ntTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, ntTheme);
    updateNtThemeIcon();
}

function updateNtBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "notifications") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("navNotifications") || "Notifications";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "nt-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "nt-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "nt-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceNtTopbar(signal) {
    updateNtBreadcrumb();

    const bell = document.querySelector(".topbar-notifications");
    if (bell) {
        bell.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
    }

    const langBtn = document.getElementById("language-toggle");
    if (langBtn && langBtn.dataset.ntEnhanced !== "true") {
        langBtn.dataset.ntEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="nt-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="nt-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "notifications") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyNtTheme(isDarkNt() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateNtThemeIcon();
}

function cleanupNtChrome() {
    ntCleanupController?.abort();
    ntCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.ntEnhanced;
}

function t(key) {
    return translate(key);
}

function makeElement(tag, text = "", className = "") {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function displayDate(value) {
    const date = new Date(value);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return t("today");
    if (date.toDateString() === yesterday.toDateString()) return t("yesterday");
    return date.toLocaleDateString();
}

function renderNotifications(items) {
    const target = document.getElementById("notifications-groups");
    target.replaceChildren();
    const groups = new Map();
    for (const item of items) {
        const label = displayDate(item.created_at);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(item);
    }
    for (const [label, groupItems] of groups) {
        const section = makeElement("section", "", "notification-day");
        section.append(makeElement("h3", label, "notification-day-heading"));
        for (const item of groupItems) {
            const card = makeElement("article", "", `notification-record${item.is_read ? "" : " is-unread"}`);
            const details = makeElement("div", "", "notification-details");
            details.append(makeElement("h4", item.title), makeElement("p", item.body));
            const time = makeElement("time", new Date(item.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
            time.dateTime = item.created_at;
            const actions = makeElement("div", "", "notification-actions");
            if (!item.is_read) {
                const readButton = makeElement("button", t("notificationsMarkRead"), "button button-quiet button-small");
                readButton.type = "button";
                readButton.addEventListener("click", () => updateNotification(item.id, "read", readButton));
                actions.append(readButton);
            }
            const deleteButton = makeElement("button", t("delete"), "button button-quiet button-small");
            deleteButton.type = "button";
            deleteButton.addEventListener("click", () => updateNotification(item.id, "delete", deleteButton));
            actions.append(deleteButton);
            details.append(time, actions);
            card.append(details);
            section.append(card);
        }
        target.append(section);
    }
}

async function loadNotifications({ silent = false } = {}) {
    if (loading) return;
    loading = true;
    if (!silent) {
        document.getElementById("notifications-loading").hidden = false;
        document.getElementById("notifications-error").hidden = true;
    }
    try {
        const response = await apiRequest(`/notifications?page=${page}&limit=30`);
        const data = response.data;
        unreadCount = Number(data.unread_count) || 0;
        const bell = document.querySelector(".topbar-notifications");
        if (bell) bell.classList.toggle("is-read", unreadCount === 0);
        totalPages = Math.max(1, data.total_pages || 1);
        renderNotifications(data.items || []);
        document.getElementById("notifications-unread-count").textContent =
            `${t("notificationsUnread")}: ${data.unread_count || 0}`;
        document.getElementById("notifications-mark-all").disabled = (data.unread_count || 0) === 0;
        document.getElementById("notifications-empty").hidden = Boolean(data.items?.length);
        document.getElementById("notifications-pagination").hidden = totalPages <= 1;
        document.getElementById("notifications-page-label").textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        document.getElementById("notifications-previous").disabled = page <= 1;
        document.getElementById("notifications-next").disabled = page >= totalPages;
        document.getElementById("notifications-error").hidden = true;
    } catch (error) {
        if (!silent) {
            document.getElementById("notifications-error-message").textContent = error.message;
            document.getElementById("notifications-error").hidden = false;
        } else {
            console.error("Notification refresh failed:", error);
        }
    } finally {
        if (!silent) document.getElementById("notifications-loading").hidden = true;
        loading = false;
    }
}

async function updateNotification(id, action, button) {
    button.disabled = true;
    try {
        await apiRequest(`/notifications/${encodeURIComponent(id)}${action === "read" ? "/read" : ""}`, {
            method: action === "read" ? "PATCH" : "DELETE",
            ...(action === "read" ? { body: JSON.stringify({}) } : {})
        });
        window.dispatchEvent(new Event("notificationschanged"));
        await loadNotifications();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

async function markAllRead() {
    const button = document.getElementById("notifications-mark-all");
    button.disabled = true;
    try {
        await apiRequest("/notifications/read-all", { method: "PATCH", body: JSON.stringify({}) });
        window.dispatchEvent(new Event("notificationschanged"));
        showToast(t("notificationsMarkedAll"), "success");
        await loadNotifications();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = unreadCount === 0;
    }
}

function init() {
    if (!initPage(["admin", "teacher", "student"])) return;
    ntCleanupController?.abort();
    ntCleanupController = new AbortController();
    const { signal } = ntCleanupController;

    applyNtTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceNtTopbar(signal);

    document.getElementById("notifications-retry").addEventListener("click", loadNotifications);
    document.getElementById("notifications-mark-all").addEventListener("click", markAllRead);
    document.getElementById("notifications-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadNotifications(); });
    document.getElementById("notifications-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadNotifications(); });
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "notifications") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "notifications") return;
            updateNtBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        loadNotifications();
    }, { signal });
    const cleanupNotifications = () => {
        cleanupNtChrome();
        window.clearInterval(refreshTimer);
    };
    window.addEventListener("pagehide", cleanupNotifications, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupNotifications, { once: true });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadNotifications();
    refreshTimer = window.setInterval(() => loadNotifications({ silent: true }), 30_000);
}

init();
