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
    document.getElementById("notifications-retry").addEventListener("click", loadNotifications);
    document.getElementById("notifications-mark-all").addEventListener("click", markAllRead);
    document.getElementById("notifications-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadNotifications(); });
    document.getElementById("notifications-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadNotifications(); });
    document.addEventListener("localechange", () => loadNotifications());
    const cleanupNotifications = () => window.clearInterval(refreshTimer);
    window.addEventListener("pagehide", cleanupNotifications, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupNotifications, { once: true });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadNotifications();
    refreshTimer = window.setInterval(() => loadNotifications({ silent: true }), 30_000);
}

init();
