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

async function init() {
    if (!initPage(["admin", "owner"])) return;
    byId("audit-filters").addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadAudit();
    });
    byId("audit-retry").addEventListener("click", loadAudit);
    byId("audit-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadAudit(); });
    byId("audit-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadAudit(); });
    document.addEventListener("localechange", () => renderItems(currentItems));
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await loadAudit();
    } catch (error) {
        byId("audit-error-message").textContent = error.message;
        setState("error");
    }
}

init();
