// Operate classroom sessions, manual marks, temporary codes, and QR check-in.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { listCameras } from "../core/camera.js";
import { createCameraPanel } from "../components/cameraPanel.js";

let classes = [];
let sessions = [];
let currentSession = null;
let draftByStudent = new Map();
let refreshTimer = null;
let codeTimer = null;
let qrTimer = null;
let activeScanner = null;
let codeExpiresAt = null;
let qrExpiresAt = null;
let reasonResolver = null;
let loading = false;
let qrRefreshing = false;
let studentScanInProgress = false;
let editingSessionId = null;
let studentQrCameraPanel = null;

function t(key) {
    return translate(key);
}

function statusLabel(status) {
    return ({ P: t("present"), T: t("late"), U: t("absent"), E: t("excused") })[status];
}

function makeElement(tag, value = "", className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
}

function clearTimers() {
    for (const timer of [refreshTimer, codeTimer, qrTimer]) if (timer) window.clearInterval(timer);
    refreshTimer = null;
    codeTimer = null;
    qrTimer = null;
}

function formatLocalInput(date) {
    const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return shifted.toISOString().slice(0, 16);
}

function showPageError(error) {
    const panel = document.getElementById("attendance-error-state");
    panel.hidden = false;
    document.getElementById("attendance-error-message").textContent = error.message;
    document.getElementById("attendance-page-state").hidden = true;
}

function renderSessionOptions() {
    const selectedClass = document.getElementById("class-select").value;
    const sessionSelect = document.getElementById("session-select");
    const previous = sessionSelect.value;
    sessionSelect.replaceChildren(new Option(t("selectSession"), ""));
    const visibleSessions = sessions.filter((session) => !selectedClass || session.class_id === selectedClass);
    for (const session of visibleSessions) {
        const label = `${session.class?.name || t("className")} · ${new Date(session.start_time).toLocaleString()} · ${t(session.status === "open" ? "sessionOpen" : "sessionScheduled")}`;
        sessionSelect.append(new Option(label, session.id));
    }
    if (visibleSessions.some((session) => session.id === previous)) sessionSelect.value = previous;
}

function renderClasses() {
    const select = document.getElementById("class-select");
    const previous = select.value;
    select.replaceChildren(new Option(t("selectClass"), ""));
    for (const classRecord of classes) {
        select.append(new Option(`${classRecord.name} · ${classRecord.subject}`, classRecord.id));
    }
    if (classes.some((item) => item.id === previous)) select.value = previous;
}

async function loadSetup() {
    if (loading) return;
    loading = true;
    document.getElementById("attendance-error-state").hidden = true;
    document.getElementById("attendance-page-state").hidden = false;
    try {
        const [classResponse, openResponse, scheduledResponse] = await Promise.all([
            apiRequest("/classes?limit=100"),
            apiRequest("/sessions?status=open&limit=100"),
            apiRequest("/sessions?status=scheduled&limit=100")
        ]);
        classes = classResponse.data.items || [];
        sessions = [
            ...(openResponse.data.items || []),
            ...(scheduledResponse.data.items || [])
        ];
        renderClasses();
        renderSessionOptions();
        document.getElementById("attendance-page-state").hidden = true;
        const requestedSessionId = new URLSearchParams(window.location.search).get("session_id");
        const requestedSession = sessions.find((session) => session.id === requestedSessionId);
        if (requestedSession) {
            document.getElementById("class-select").value = requestedSession.class_id;
            renderSessionOptions();
            document.getElementById("session-select").value = requestedSession.id;
            await loadSessionDetails(requestedSession.id);
            if (requestedSession.status === "open") startLiveRefresh();
        }
        if (currentSession && !sessions.some((item) => item.id === currentSession.id)) {
            currentSession = null;
            document.getElementById("session-content").hidden = true;
            document.getElementById("active-session-summary").hidden = true;
        }
    } catch (error) {
        showPageError(error);
    } finally {
        loading = false;
    }
}

function updateCounters(counts = {}) {
    document.getElementById("count-present").textContent = counts.P || 0;
    document.getElementById("count-late").textContent = counts.T || 0;
    document.getElementById("count-absent").textContent = counts.U || 0;
    document.getElementById("count-remaining").textContent = counts.remaining || 0;
}

function setUnsavedCount() {
    let changed = 0;
    for (const draft of draftByStudent.values()) {
        if (draft.status !== draft.originalStatus || draft.note !== draft.originalNote) changed += 1;
    }
    document.getElementById("unsaved-count").textContent = changed
        ? `${changed} ${t("unsavedChanges")}`
        : t("noChanges");
    document.getElementById("save-attendance").disabled = changed === 0;
}

function setDraftStatus(studentId, status) {
    const draft = draftByStudent.get(studentId);
    draft.status = status;
    renderManualRows();
    setUnsavedCount();
}

function renderManualRows() {
    if (!currentSession) return;
    const target = document.getElementById("attendance-students");
    const searchTerm = document.getElementById("attendance-search").value.trim().toLowerCase();
    const visible = (currentSession.students || []).filter((student) => {
        const searchText = `${student.full_name || ""} ${student.student_code || ""} ${student.email || ""}`.toLowerCase();
        return searchText.includes(searchTerm);
    });
    target.replaceChildren();
    if (!visible.length) {
        const row = makeElement("tr");
        const cell = makeElement("td", t("noStudentsFound"));
        cell.colSpan = 3;
        row.append(cell);
        target.append(row);
        return;
    }
    for (const student of visible) {
        const draft = draftByStudent.get(student.id);
        const row = makeElement("tr");
        const name = makeElement("td");
        const studentName = makeElement("strong", student.full_name || t("student"));
        const studentCode = makeElement("small", student.student_code || student.email || "");
        name.append(studentName, document.createElement("br"), studentCode);
        const statusCell = makeElement("td");
        const group = makeElement("div", "", "attendance-status-control");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", `${t("attendanceStatus")} ${student.full_name || ""}`);
        for (const status of ["P", "T", "U", "E"]) {
            const button = makeElement("button", status, "attendance-status-button");
            button.type = "button";
            button.title = statusLabel(status);
            button.setAttribute("aria-label", statusLabel(status));
            button.setAttribute("aria-pressed", String(draft.status === status));
            if (draft.status === status) button.classList.add("is-selected", `status-${status}`);
            button.addEventListener("click", () => setDraftStatus(student.id, status));
            group.append(button);
        }
        statusCell.append(group);
        const noteCell = makeElement("td");
        const note = document.createElement("input");
        note.type = "text";
        note.maxLength = 1000;
        note.value = draft.note || "";
        note.setAttribute("aria-label", `${t("note")} ${student.full_name || ""}`);
        note.addEventListener("input", () => {
            draft.note = note.value;
            setUnsavedCount();
        });
        noteCell.append(note);
        row.append(name, statusCell, noteCell);
        target.append(row);
    }
}

function renderCurrentSession() {
    const summary = document.getElementById("active-session-summary");
    const content = document.getElementById("session-content");
    if (!currentSession) {
        summary.hidden = true;
        content.hidden = true;
        return;
    }
    summary.hidden = false;
    content.hidden = false;
    document.getElementById("selected-session-title").textContent =
        `${currentSession.class?.name || t("className")} · ${currentSession.class?.subject || ""}`;
    document.getElementById("selected-session-meta").textContent =
        `${new Date(currentSession.start_time).toLocaleString()} – ${new Date(currentSession.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    summary.replaceChildren();
    if (currentSession.status === "scheduled") {
        const message = makeElement("span", t("sessionScheduledHelp"));
        const edit = makeElement("button", t("editSession"), "button button-secondary");
        edit.type = "button";
        edit.addEventListener("click", () => beginEditSession());
        const start = makeElement("button", t("startSession"), "button");
        start.type = "button";
        start.addEventListener("click", () => startSelectedSession());
        summary.append(message, edit, start);
        document.getElementById("close-session").disabled = true;
    } else {
        summary.append(makeElement("span", t("sessionOpen")));
        document.getElementById("close-session").disabled = false;
    }
    const isOpen = currentSession.status === "open";
    const enabled = new Set(currentSession.methods_enabled || []);
    document.querySelectorAll(".attendance-tabs [data-method]").forEach((button) => {
        const method = button.dataset.method;
        button.hidden = method === "scan" ? !enabled.has("qr") : !enabled.has(method);
        button.disabled = button.hidden || !isOpen;
    });
    updateCounters(currentSession.counts);
    renderManualRows();
    setUnsavedCount();
    if (!isOpen) {
        document.querySelectorAll(".attendance-panel").forEach((panel) => { panel.hidden = true; });
        return;
    }
    const firstEnabled = document.querySelector(".attendance-tabs [data-method]:not([hidden])");
    if (firstEnabled) activateTab(firstEnabled.dataset.method);
    else activateTab("manual");
}

function beginEditSession() {
    if (!currentSession || currentSession.status !== "scheduled") return;
    editingSessionId = currentSession.id;
    document.getElementById("class-select").value = currentSession.class_id;
    document.getElementById("session-start").value = formatLocalInput(new Date(currentSession.start_time));
    document.getElementById("session-end").value = formatLocalInput(new Date(currentSession.end_time));
    document.getElementById("late-minutes").value = currentSession.late_after_minutes;
    document.querySelectorAll('input[name="method"]').forEach((input) => {
        input.checked = currentSession.methods_enabled.includes(input.value);
    });
    document.getElementById("require-geofence").checked = currentSession.require_geofence;
    document.getElementById("create-start-session").textContent = t("updateSession");
    document.getElementById("new-session-form").scrollIntoView({ behavior: "smooth", block: "center" });
}

function initializeDrafts(detail) {
    draftByStudent = new Map();
    for (const student of detail.students || []) {
        const record = student.attendance;
        draftByStudent.set(student.id, {
            recordId: record?.id || null,
            status: record?.status || "",
            originalStatus: record?.status || "",
            note: record?.note || "",
            originalNote: record?.note || ""
        });
    }
}

async function loadSessionDetails(sessionId, { initial = true } = {}) {
    const response = await apiRequest(`/sessions/${encodeURIComponent(sessionId)}`);
    const previousId = currentSession?.id;
    currentSession = response.data;
    if (initial || previousId !== currentSession.id) {
        initializeDrafts(currentSession);
        document.getElementById("check-in-code").dataset.active = "";
        document.getElementById("check-in-code").textContent = "------";
        document.getElementById("session-qr").dataset.active = "";
        document.getElementById("session-qr").replaceChildren();
        if (codeTimer) window.clearInterval(codeTimer);
        if (qrTimer) window.clearInterval(qrTimer);
        codeTimer = null;
        qrTimer = null;
    }
    renderCurrentSession();
}

async function startSelectedSession() {
    if (!currentSession) return;
    try {
        await apiRequest(`/sessions/${currentSession.id}/start`, { method: "POST", body: JSON.stringify({}) });
        showToast(t("sessionStarted"), "success");
        await loadSetup();
        await loadSessionDetails(currentSession.id);
        startLiveRefresh();
    } catch (error) {
        showToast(error.message, "error");
    }
}

function startLiveRefresh() {
    if (refreshTimer) window.clearInterval(refreshTimer);
    if (currentSession?.status !== "open") return;
    refreshTimer = window.setInterval(async () => {
        try {
            const response = await apiRequest(`/sessions/${currentSession.id}`);
            currentSession = response.data;
            updateCounters(currentSession.counts);
            if (currentSession.status === "closed") {
                clearTimers();
                await loadSetup();
            }
        } catch (error) {
            console.error("Live attendance refresh failed:", error);
        }
    }, 5000);
}

function activateTab(method) {
    if (currentSession?.status !== "open") return;
    const tab = document.querySelector(`.attendance-tabs [data-method="${method}"]`);
    if (!tab || tab.hidden || tab.disabled) return;
    document.querySelectorAll(".attendance-tabs [data-method]").forEach((button) => {
        const active = button.dataset.method === method;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", String(active));
        button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll(".attendance-panel").forEach((panel) => {
        panel.hidden = panel.id !== `${method}-panel`;
    });
    if (method === "code" && !document.getElementById("check-in-code").dataset.active) generateCode();
    if (method === "qr" && !document.getElementById("session-qr").dataset.active) refreshQr();
}

async function saveNewRecords(records) {
    if (!records.length) return;
    await apiRequest("/attendance/manual", {
        method: "POST",
        body: JSON.stringify({ session_id: currentSession.id, records })
    });
}

function requestEditReason() {
    return new Promise((resolve) => {
        const dialog = document.getElementById("edit-reason-dialog");
        const form = document.getElementById("edit-reason-form");
        const input = document.getElementById("edit-reason");
        const error = document.getElementById("edit-reason-error");
        input.value = "";
        error.hidden = true;
        reasonResolver = resolve;
        form.onsubmit = (event) => {
            event.preventDefault();
            const reason = input.value.trim();
            if (reason.length < 3) {
                error.textContent = t("reasonRequired");
                error.hidden = false;
                return;
            }
            dialog.close();
            reasonResolver?.(reason);
            reasonResolver = null;
        };
        document.getElementById("cancel-edit-reason").onclick = () => {
            dialog.close();
            reasonResolver?.(null);
            reasonResolver = null;
        };
        dialog.addEventListener("cancel", () => {
            reasonResolver?.(null);
            reasonResolver = null;
        }, { once: true });
        dialog.showModal();
        input.focus();
    });
}

async function saveAttendance() {
    if (!currentSession) return;
    const newRecords = [];
    const updates = [];
    for (const [studentId, draft] of draftByStudent.entries()) {
        const changed = draft.status !== draft.originalStatus || draft.note !== draft.originalNote;
        if (!changed || !draft.status) continue;
        if (draft.recordId) updates.push({ studentId, draft });
        else newRecords.push({ student_id: studentId, status: draft.status, note: draft.note });
    }
    if (!newRecords.length && !updates.length) {
        showToast(t("chooseAttendanceFirst"), "warning");
        return;
    }
    const button = document.getElementById("save-attendance");
    button.disabled = true;
    try {
        const reason = updates.length ? await requestEditReason() : null;
        if (updates.length && !reason) return;
        await saveNewRecords(newRecords);
        await Promise.all(updates.map(({ studentId, draft }) => apiRequest(`/attendance/${draft.recordId}`, {
            method: "PUT",
            body: JSON.stringify({ status: draft.status, note: draft.note, reason })
        })));
        showToast(t("attendanceSaved"), "success");
        await loadSessionDetails(currentSession.id);
    } catch (error) {
        showToast(error.message, "error");
        try {
            await loadSessionDetails(currentSession.id);
        } catch (reloadError) {
            showToast(reloadError.message, "error");
        }
    } finally {
        button.disabled = false;
    }
}

function renderCountdown(targetId, expiresAt, expiredLabel) {
    const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    if (targetId === "code-countdown") {
        document.getElementById(targetId).textContent = seconds
            ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
            : expiredLabel;
    } else {
        document.getElementById(targetId).textContent = String(seconds);
    }
    return seconds;
}

async function generateCode() {
    if (!currentSession || currentSession.status !== "open") return;
    try {
        const response = await apiRequest(`/sessions/${currentSession.id}/generate-code`, {
            method: "POST",
            body: JSON.stringify({})
        });
        document.getElementById("check-in-code").textContent = response.data.code;
        document.getElementById("check-in-code").dataset.active = "true";
        codeExpiresAt = new Date(response.data.expires_at).getTime();
        if (codeTimer) window.clearInterval(codeTimer);
        codeTimer = window.setInterval(() => {
            const remaining = renderCountdown("code-countdown", codeExpiresAt, t("expired"));
            if (!remaining) document.getElementById("check-in-code").dataset.active = "";
        }, 1000);
    } catch (error) {
        showToast(error.message, "error");
    }
}

function drawQr(token) {
    const target = document.getElementById("session-qr");
    target.replaceChildren();
    if (!window.QRCode) {
        target.textContent = t("qrLibraryUnavailable");
        return;
    }
    new window.QRCode(target, {
        text: token,
        width: 240,
        height: 240,
        correctLevel: window.QRCode.CorrectLevel.M
    });
    target.dataset.active = "true";
}

async function refreshQr() {
    if (!currentSession || currentSession.status !== "open" || qrRefreshing) return;
    qrRefreshing = true;
    try {
        const response = await apiRequest(`/sessions/${currentSession.id}/rotate-qr`, {
            method: "POST",
            body: JSON.stringify({})
        });
        drawQr(response.data.token);
        qrExpiresAt = new Date(response.data.expires_at).getTime();
        if (qrTimer) window.clearInterval(qrTimer);
        qrTimer = window.setInterval(() => {
            const seconds = renderCountdown("qr-countdown", qrExpiresAt, t("expired"));
            if (seconds <= 1) refreshQr();
        }, 1000);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        qrRefreshing = false;
    }
}

function getLocationIfRequired() {
    if (!currentSession?.require_geofence) return Promise.resolve(null);
    if (!navigator.geolocation) return Promise.reject(new Error(t("locationUnavailable")));
    return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
            () => reject(new Error(t("locationPermissionRequired"))),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    });
}

async function stopScanner() {
    if (activeScanner) {
        try {
            await activeScanner.stop();
        } catch (error) {
            console.warn("Student QR scanner could not be stopped:", error);
        }
        activeScanner.clear();
        activeScanner = null;
    }
    studentScanInProgress = false;
    studentQrCameraPanel?.setInactive();
}

async function markStudentQr(token) {
    if (studentScanInProgress) return;
    studentScanInProgress = true;
    try {
        const location = await getLocationIfRequired();
        await apiRequest("/attendance/check-in/student-qr", {
            method: "POST",
            body: JSON.stringify({ session_id: currentSession.id, token, ...(location || {}) })
        });
        showToast(t("attendanceSaved"), "success");
        await stopScanner();
        await loadSessionDetails(currentSession.id);
    } catch (error) {
        studentScanInProgress = false;
        document.getElementById("scanner-message").textContent = error.message;
        showToast(error.message, "error");
    }
}

async function getStudentQrCameras() {
    await listCameras();
    return window.Html5Qrcode.getCameras();
}

async function startStudentScannerWithCamera(camera) {
    const message = document.getElementById("scanner-message");
    if (!window.Html5Qrcode) {
        message.textContent = t("qrLibraryUnavailable");
        return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
        message.textContent = t("cameraSecureContext");
        return;
    }
    try {
        activeScanner = new window.Html5Qrcode("student-qr-reader");
        await activeScanner.start(
            camera.deviceId,
            { fps: 8, qrbox: { width: 230, height: 230 } },
            markStudentQr,
            () => {}
        );
        studentQrCameraPanel.setActive(camera);
        message.textContent = t("cameraReady");
    } catch (error) {
        activeScanner?.clear();
        activeScanner = null;
        studentQrCameraPanel.setInactive();
        message.textContent = `${t("cameraCouldNotStart")} ${error.message || ""}`.trim();
    }
}

async function startStudentScanner() {
    if (activeScanner) return;
    try {
        await studentQrCameraPanel.refresh();
        const camera = studentQrCameraPanel.selectedCamera();
        if (!camera?.deviceId) throw new Error(t("cameraTestEmpty"));
        await startStudentScannerWithCamera(camera);
    } catch (error) {
        document.getElementById("scanner-message").textContent = error.message;
    }
}

async function switchStudentQrCamera(camera, { restart }) {
    if (!restart) return;
    await stopScanner();
    await startStudentScannerWithCamera(camera);
}

async function createAndStartSession(event) {
    event.preventDefault();
    const classId = document.getElementById("class-select").value;
    if (!classId) {
        showToast(t("selectClassFirst"), "error");
        return;
    }
    const methods = [...document.querySelectorAll('input[name="method"]:checked')].map((input) => input.value);
    if (!methods.length) {
        showToast(t("selectMethod"), "error");
        return;
    }
    const startValue = document.getElementById("session-start").value;
    const endValue = document.getElementById("session-end").value;
    if (!startValue || !endValue || new Date(endValue) <= new Date(startValue)) {
        showToast(t("sessionTimeOrder"), "error");
        return;
    }
    const button = document.getElementById("create-start-session");
    button.disabled = true;
    try {
        const sessionInput = {
            start_time: new Date(startValue).toISOString(),
            end_time: new Date(endValue).toISOString(),
            late_after_minutes: Number(document.getElementById("late-minutes").value),
            methods_enabled: methods,
            require_geofence: document.getElementById("require-geofence").checked
        };
        if (editingSessionId) {
            await apiRequest(`/sessions/${editingSessionId}`, {
                method: "PATCH",
                body: JSON.stringify(sessionInput)
            });
            const editedId = editingSessionId;
            editingSessionId = null;
            document.getElementById("create-start-session").textContent = t("createStartSession");
            showToast(t("sessionUpdated"), "success");
            await loadSetup();
            document.getElementById("session-select").value = editedId;
            await loadSessionDetails(editedId);
            return;
        }
        const created = await apiRequest("/sessions", {
            method: "POST",
            body: JSON.stringify({ class_id: classId, ...sessionInput })
        });
        await apiRequest(`/sessions/${created.data.id}/start`, { method: "POST", body: JSON.stringify({}) });
        showToast(t("sessionStarted"), "success");
        await loadSetup();
        document.getElementById("session-select").value = created.data.id;
        await loadSessionDetails(created.data.id);
        startLiveRefresh();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

async function closeCurrentSession() {
    if (!currentSession || !window.confirm(t("closeSessionConfirm"))) return;
    try {
        await apiRequest(`/sessions/${currentSession.id}/end`, { method: "POST", body: JSON.stringify({}) });
        showToast(t("sessionClosed"), "success");
        clearTimers();
        currentSession = null;
        renderCurrentSession();
        await loadSetup();
    } catch (error) {
        showToast(error.message, "error");
    }
}

function init() {
    if (!initPage(["admin", "teacher"])) return;
    studentQrCameraPanel = createCameraPanel({
        container: document.getElementById("student-qr-camera-picker"),
        activeNameTarget: document.getElementById("student-qr-camera-name"),
        facingMode: "environment",
        getDevices: getStudentQrCameras,
        onChange: switchStudentQrCamera
    });
    const now = new Date();
    const end = new Date(now.getTime() + 60 * 60_000);
    document.getElementById("session-start").value = formatLocalInput(now);
    document.getElementById("session-end").value = formatLocalInput(end);
    document.getElementById("new-session-form").addEventListener("submit", createAndStartSession);
    document.getElementById("class-select").addEventListener("change", renderSessionOptions);
    document.getElementById("session-select").addEventListener("change", async (event) => {
        if (!event.currentTarget.value) return;
        clearTimers();
        try {
            await loadSessionDetails(event.currentTarget.value);
            startLiveRefresh();
        } catch (error) {
            showToast(error.message, "error");
        }
    });
    document.getElementById("reload-sessions").addEventListener("click", loadSetup);
    document.getElementById("retry-attendance").addEventListener("click", loadSetup);
    document.getElementById("attendance-search").addEventListener("input", renderManualRows);
    document.getElementById("mark-all-present").addEventListener("click", () => {
        for (const draft of draftByStudent.values()) draft.status = "P";
        renderManualRows();
        setUnsavedCount();
    });
    document.getElementById("save-attendance").addEventListener("click", saveAttendance);
    document.getElementById("close-session").addEventListener("click", closeCurrentSession);
    document.getElementById("generate-code").addEventListener("click", generateCode);
    document.getElementById("copy-code").addEventListener("click", async () => {
        const code = document.getElementById("check-in-code").textContent;
        try {
            await navigator.clipboard.writeText(code);
            showToast(t("codeCopied"), "success");
        } catch {
            showToast(t("copyFailed"), "error");
        }
    });
    document.getElementById("start-student-scanner").addEventListener("click", startStudentScanner);
    document.querySelectorAll(".attendance-tabs [data-method]").forEach((button) => {
        button.addEventListener("click", () => activateTab(button.dataset.method));
    });
    document.addEventListener("localechange", () => {
        renderClasses();
        renderSessionOptions();
        renderCurrentSession();
    });
    const cleanupTakeAttendance = () => {
        window.clearInterval(refreshTimer);
        window.clearInterval(codeTimer);
        window.clearInterval(qrTimer);
        stopScanner();
        studentQrCameraPanel.destroy();
    };
    window.addEventListener("pagehide", cleanupTakeAttendance, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupTakeAttendance, { once: true });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadSetup();
}

init();
