import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let classes = [];
let openSessions = [];
let scheduledSessions = [];
let editingSession = null;
let loading = false;

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let scCleanupController = null;
let scTheme = "dark";

function isDarkSc() {
    return scTheme !== "light";
}

function updateScThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkSc();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyScTheme(theme) {
    scTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "session-class") {
        document.body.dataset.overviewTheme = scTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, scTheme);
    updateScThemeIcon();
}

function updateScBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "session-class") return;
    const rootText = (translate("navTakeAttendance") || "Take Attendance")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("sessionClassTitle") || "Session Class";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "sc-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "sc-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "sc-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceScTopbar(signal) {
    updateScBreadcrumb();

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
    if (langBtn && langBtn.dataset.scEnhanced !== "true") {
        langBtn.dataset.scEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="sc-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="sc-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "session-class") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyScTheme(isDarkSc() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateScThemeIcon();
}

function cleanupScChrome() {
    scCleanupController?.abort();
    scCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.scEnhanced;
}

function t(key) {
    return translate(key);
}

function formatLocalInput(date) {
    const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return shifted.toISOString().slice(0, 16);
}

function localDateTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function sessionClassId() {
    return document.getElementById("session-class-select").value;
}

function renderClassOptions(preferredId = sessionClassId()) {
    const select = document.getElementById("session-class-select");
    select.replaceChildren(new Option(t("selectClass"), ""));
    for (const classRecord of classes) {
        select.append(new Option(`${classRecord.name} · ${classRecord.subject}`, classRecord.id));
    }
    if (classes.some((item) => String(item.id) === String(preferredId))) select.value = String(preferredId);
    select.disabled = Boolean(editingSession);
    renderClassBlocker();
}

function renderClassBlocker() {
    const blocker = document.getElementById("session-class-blocker");
    const submit = document.getElementById("session-class-submit");
    if (editingSession) {
        blocker.hidden = true;
        submit.disabled = false;
        return;
    }
    const openSession = openSessions.find((item) => String(item.class_id) === String(sessionClassId()));
    if (!openSession) {
        blocker.hidden = true;
        blocker.replaceChildren();
        submit.disabled = false;
        return;
    }

    const expired = openSession.is_before_end === false;
    blocker.hidden = false;
    blocker.replaceChildren(document.createTextNode(t(expired ? "sessionClassExpiredBlock" : "sessionClassOpenBlock")));
    const link = document.createElement("a");
    link.href = `./take-attendance.html?session_id=${encodeURIComponent(openSession.id)}`;
    link.textContent = t("sessionClassTakeAttendance");
    blocker.append(" ", link);
    submit.disabled = true;
}

function sessionItem(session, { scheduled = false } = {}) {
    const item = document.createElement("article");
    item.className = "session-class-item";

    const details = document.createElement("div");
    details.className = "session-class-item-copy";
    const heading = document.createElement("strong");
    heading.textContent = session.class?.name || session.class_name || t("className");
    const times = document.createElement("span");
    times.textContent = `${localDateTime(session.start_time)} - ${new Date(session.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    const state = document.createElement("small");
    const isExpired = !scheduled && session.is_before_end === false;
    state.className = `session-class-state ${scheduled ? "is-scheduled" : isExpired ? "is-expired" : "is-open"}`;
    state.textContent = scheduled ? t("sessionScheduled")
        : isExpired ? t("sessionClassExpiredState") : t("sessionOpen");
    details.append(heading, times, state);

    const actions = document.createElement("div");
    actions.className = "session-class-item-actions";
    const attendanceLink = document.createElement("a");
    attendanceLink.className = "button sc-btn-primary";
    attendanceLink.href = `./take-attendance.html?session_id=${encodeURIComponent(session.id)}`;
    attendanceLink.textContent = t("sessionClassTakeAttendance");
    actions.append(attendanceLink);
    if (scheduled) {
        const editLink = document.createElement("a");
        editLink.className = "button sc-btn-dark";
        editLink.href = `./session-class.html?edit_session_id=${encodeURIComponent(session.id)}`;
        editLink.textContent = t("editSession");
        actions.append(editLink);
    }

    item.append(details, actions);
    return item;
}

function renderSessionList(targetId, list, { scheduled = false } = {}) {
    const target = document.getElementById(targetId);
    target.replaceChildren();
    if (!list.length) {
        const empty = document.createElement("div");
        empty.className = "sc-empty-state";
        empty.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>';
        const msg = document.createElement("p");
        msg.textContent = t(scheduled ? "sessionClassNoScheduledSessions" : "sessionClassNoOpenSessions");
        empty.append(msg);
        target.append(empty);
        return;
    }
    for (const session of list) target.append(sessionItem(session, { scheduled }));
}

function renderLists() {
    renderSessionList("session-class-open-list", openSessions);
    renderSessionList("session-class-scheduled-list", scheduledSessions, { scheduled: true });
    renderClassBlocker();
}

function initializeFormDefaults() {
    const now = new Date();
    document.getElementById("session-class-start").value = formatLocalInput(now);
    document.getElementById("session-class-end").value = formatLocalInput(new Date(now.getTime() + 60 * 60_000));
}

function setEditingSession(session) {
    editingSession = session;
    document.getElementById("session-class-form-title").textContent = t("editSession");
    document.getElementById("session-class-submit").textContent = t("updateSession");
    document.getElementById("session-class-start").value = formatLocalInput(new Date(session.start_time));
    document.getElementById("session-class-end").value = formatLocalInput(new Date(session.end_time));
    document.getElementById("session-class-late-minutes").value = session.late_after_minutes;
    document.querySelectorAll('input[name="session-method"]').forEach((input) => {
        input.checked = session.methods_enabled.includes(input.value);
    });
    document.getElementById("session-class-geofence").checked = session.require_geofence;
    renderClassOptions(session.class_id);
}

async function loadData() {
    if (loading) return;
    loading = true;
    try {
        const [classResponse, openResponse, scheduledResponse] = await Promise.all([
            apiRequest("/classes?limit=100"),
            apiRequest("/sessions?status=open&limit=100"),
            apiRequest("/sessions?status=scheduled&limit=100")
        ]);
        classes = classResponse.data.items || [];
        openSessions = openResponse.data.items || [];
        scheduledSessions = scheduledResponse.data.items || [];
        renderClassOptions(new URLSearchParams(window.location.search).get("class_id") || sessionClassId());
        renderLists();

        const editSessionId = new URLSearchParams(window.location.search).get("edit_session_id");
        if (editSessionId) {
            const response = await apiRequest(`/sessions/${encodeURIComponent(editSessionId)}`);
            if (response.data.status !== "scheduled") throw new Error(t("sessionClassOnlyEditScheduled"));
            setEditingSession(response.data);
        } else {
            initializeFormDefaults();
            if (new URLSearchParams(window.location.search).get("face") === "1") {
                document.querySelector('input[name="session-method"][value="face"]').checked = true;
            }
        }
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        loading = false;
    }
}

async function saveSession(event) {
    event.preventDefault();
    const classId = sessionClassId();
    const startValue = document.getElementById("session-class-start").value;
    const endValue = document.getElementById("session-class-end").value;
    const methods = [...document.querySelectorAll('input[name="session-method"]:checked')].map((input) => input.value);
    if (!classId) {
        showToast(t("selectClassFirst"), "error");
        return;
    }
    if (!startValue || !endValue || new Date(endValue) <= new Date(startValue)) {
        showToast(t("sessionTimeOrder"), "error");
        return;
    }
    if (!editingSession && new Date(startValue) > new Date()) {
        showToast(t("sessionStartInFuture"), "error");
        return;
    }
    if (!methods.length) {
        showToast(t("selectMethod"), "error");
        return;
    }
    const button = document.getElementById("session-class-submit");
    button.disabled = true;
    try {
        const sessionInput = {
            start_time: new Date(startValue).toISOString(),
            end_time: new Date(endValue).toISOString(),
            late_after_minutes: Number(document.getElementById("session-class-late-minutes").value),
            methods_enabled: methods,
            require_geofence: document.getElementById("session-class-geofence").checked
        };
        if (editingSession) {
            await apiRequest(`/sessions/${encodeURIComponent(editingSession.id)}`, {
                method: "PATCH",
                body: JSON.stringify(sessionInput)
            });
            window.location.assign(`./take-attendance.html?session_id=${encodeURIComponent(editingSession.id)}&updated=1`);
            return;
        }

        const created = await apiRequest("/sessions", {
            method: "POST",
            body: JSON.stringify({ class_id: classId, ...sessionInput })
        });
        await apiRequest(`/sessions/${encodeURIComponent(created.data.id)}/start`, {
            method: "POST",
            body: JSON.stringify({})
        });
        window.location.assign(`./take-attendance.html?session_id=${encodeURIComponent(created.data.id)}&started=1`);
    } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
    }
}

function init() {
    if (!initPage(["admin", "teacher"])) return;
    scCleanupController?.abort();
    scCleanupController = new AbortController();
    const { signal } = scCleanupController;

    applyScTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceScTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupScChrome, { once: true, signal });

    document.getElementById("session-class-form").addEventListener("submit", saveSession);
    document.getElementById("session-class-select").addEventListener("change", renderClassBlocker);
    document.getElementById("session-class-refresh").addEventListener("click", loadData);
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "session-class") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "session-class") return;
            updateScBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderClassOptions();
        renderLists();
        if (editingSession) {
            document.getElementById("session-class-form-title").textContent = t("editSession");
            document.getElementById("session-class-submit").textContent = t("updateSession");
        }
    }, { signal });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadData();
}

init();
