import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let classes = [];
let openSessions = [];
let scheduledSessions = [];
let editingSession = null;
let loading = false;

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
    times.textContent = `${localDateTime(session.start_time)} · ${new Date(session.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    const state = document.createElement("small");
    state.className = "session-class-state";
    state.textContent = scheduled ? t("sessionScheduled")
        : session.is_before_end === false ? t("sessionClassExpiredState") : t("sessionOpen");
    details.append(heading, times, state);

    const actions = document.createElement("div");
    actions.className = "session-class-item-actions";
    const attendanceLink = document.createElement("a");
    attendanceLink.className = "button button-secondary";
    attendanceLink.href = `./take-attendance.html?session_id=${encodeURIComponent(session.id)}`;
    attendanceLink.textContent = t("sessionClassTakeAttendance");
    actions.append(attendanceLink);
    if (scheduled) {
        const editLink = document.createElement("a");
        editLink.className = "button button-quiet";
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
        const empty = document.createElement("p");
        empty.className = "field-hint session-class-empty";
        empty.textContent = t(scheduled ? "sessionClassNoScheduledSessions" : "sessionClassNoOpenSessions");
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
    document.getElementById("session-class-form").addEventListener("submit", saveSession);
    document.getElementById("session-class-select").addEventListener("change", renderClassBlocker);
    document.getElementById("session-class-refresh").addEventListener("click", loadData);
    document.addEventListener("localechange", () => {
        renderClassOptions();
        renderLists();
        if (editingSession) {
            document.getElementById("session-class-form-title").textContent = t("editSession");
            document.getElementById("session-class-submit").textContent = t("updateSession");
        }
    });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadData();
}

init();
