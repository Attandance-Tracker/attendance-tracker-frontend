// Filter and expand administrator-only audit events.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";

let page = 1;
let totalPages = 1;
let loading = false;
let currentItems = [];

const byId = (id) => document.getElementById(id);
const t = (key) => translate(key);

function node(tag, value = "", className = "") {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
}

function setState(state) {
    byId("audit-loading").hidden = state !== "loading";
    byId("audit-error").hidden = state !== "error";
    byId("audit-empty").hidden = state !== "empty";
    byId("audit-pagination").hidden = state !== "data" || totalPages <= 1;
}

function appendValue(container, label, value) {
    const section = node("section", "", "audit-value-section");
    section.append(node("h4", label));
    const pre = node("pre", value === null || value === undefined ? t("notAvailable") : JSON.stringify(value, null, 2));
    section.append(pre);
    container.append(section);
}

function renderItems(items) {
    const target = byId("audit-event-list");
    target.replaceChildren();
    for (const item of items) {
        const details = node("details", "", "audit-event");
        const summary = node("summary", "", "audit-event-summary");
        const main = node("span", "", "audit-event-main");
        main.append(node("strong", item.action), node("span", `${item.entity}${item.entity_id ? ` · ${item.entity_id}` : ""}`, "audit-event-meta"));
        const actorName = item.actor?.full_name || item.actor?.email || t("systemActor");
        summary.append(main, node("span", `${actorName} · ${new Date(item.created_at).toLocaleString()}`, "audit-event-time"));
        details.append(summary);
        const values = node("div", "", "audit-event-values");
        const actor = node("p", `${t("auditActor")}: ${actorName}${item.actor?.role ? ` (${item.actor.role})` : ""}`);
        values.append(actor);
        if (item.reason) values.append(node("p", `${t("reason")}: ${item.reason}`));
        appendValue(values, t("oldValue"), item.old_value);
        appendValue(values, t("newValue"), item.new_value);
        details.append(values);
        target.append(details);
    }
}

function queryString() {
    const params = new URLSearchParams({ page: String(page), limit: "50" });
    const filters = [
        ["actor", "audit-actor"],
        ["action", "audit-action"],
        ["entity", "audit-entity"],
        ["from", "audit-from"],
        ["to", "audit-to"]
    ];
    for (const [key, id] of filters) {
        const value = byId(id).value.trim();
        if (value) params.set(key, value);
    }
    return params.toString();
}

async function loadAudit() {
    if (loading) return;
    loading = true;
    setState("loading");
    byId("audit-error-message").textContent = "";
    try {
        const response = await apiRequest(`/audit-logs?${queryString()}`);
        currentItems = response.data.items || [];
        totalPages = Math.max(1, response.data.total_pages || 1);
        renderItems(currentItems);
        byId("audit-page-label").textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        byId("audit-previous").disabled = page <= 1;
        byId("audit-next").disabled = page >= totalPages;
        setState(currentItems.length ? "data" : "empty");
    } catch (error) {
        byId("audit-error-message").textContent = error.message;
        setState("error");
    } finally {
        loading = false;
    }
}

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let alCleanupController = null;
let alTheme = "dark";

function isDarkAl() {
    return alTheme !== "light";
}

function updateAlThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkAl();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyAlTheme(theme) {
    alTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "audit-log") {
        document.body.dataset.overviewTheme = alTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, alTheme);
    updateAlThemeIcon();
}

function updateAlBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "audit-log") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("navAuditLog") || "Audit log";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "al-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "al-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "al-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceAlTopbar(signal) {
    updateAlBreadcrumb();

    const bell = document.querySelector(".topbar-notifications");
    if (bell) {
        bell.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
        apiRequest("/notifications")
            .then((res) => {
                const unread = res?.data?.unread_count ?? res?.data?.unread ?? (Array.isArray(res?.data?.items) ? res.data.items.filter((n) => !n.is_read).length : 0);
                bell.classList.toggle("is-read", unread === 0);
            })
            .catch(() => {
                bell.classList.add("is-read");
            });
    }

    const langBtn = document.getElementById("language-toggle");
    if (langBtn && langBtn.dataset.alEnhanced !== "true") {
        langBtn.dataset.alEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="al-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="al-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "audit-log") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyAlTheme(isDarkAl() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateAlThemeIcon();
}

function cleanupAlChrome() {
    alCleanupController?.abort();
    alCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.alEnhanced;
}

async function init() {
    if (!initPage(["admin", "owner"])) return;
    alCleanupController?.abort();
    alCleanupController = new AbortController();
    const { signal } = alCleanupController;

    applyAlTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceAlTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupAlChrome, { once: true, signal });

    byId("audit-filters").addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadAudit();
    });
    byId("audit-retry").addEventListener("click", loadAudit);
    byId("audit-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadAudit(); });
    byId("audit-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadAudit(); });
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "audit-log") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "audit-log") return;
            updateAlBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderItems(currentItems);
    }, { signal });
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await loadAudit();
    } catch (error) {
        byId("audit-error-message").textContent = error.message;
        setState("error");
    }
}

init();
