// Operate classroom sessions, manual marks, temporary codes, and QR check-in.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { listCameras } from "../core/camera.js";
import { createCameraPanel } from "../components/cameraPanel.js";
import { readQrPurpose } from "../core/qr-token.js";
import { loadHumanFaceModels, scanFaceForAttendance } from "../core/face-checkin.js";
import { startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { getStudentInitials, hydrateStudentAvatar, hydrateStudentPhoto } from "../core/studentPhotos.js";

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
let lastStudentQrToken = "";
let studentQrCameraPanel = null;
let attendanceFaceCameraPanel = null;
let attendanceFaceStream = null;
let attendanceFaceRunning = false;
let attendanceFaceStarting = false;
let attendanceFaceRoster = [];
let lastFaceResultStudent = null;
let lastFaceResultAt = 0;
let lastFaceErrorCode = "";
let lastFaceErrorAt = 0;
let attendanceFaceStopMessage = "";

const qrScannerConfig = {
    fps: 10,
    qrbox: (viewfinderWidth, viewfinderHeight) => {
        const size = Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.82);
        return { width: size, height: size };
    }
};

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
    const visibleSessions = sessions.filter((session) => !selectedClass || String(session.class_id) === selectedClass);
    for (const session of visibleSessions) {
        const label = `${session.class?.name || t("className")} · ${new Date(session.start_time).toLocaleString()} · ${t(session.status === "open" ? "sessionOpen" : "sessionScheduled")}`;
        sessionSelect.append(new Option(label, session.id));
    }
    if (visibleSessions.some((session) => String(session.id) === previous)) sessionSelect.value = previous;
}

function renderClasses() {
    const select = document.getElementById("class-select");
    const previous = select.value;
    select.replaceChildren(new Option(t("selectClass"), ""));
    for (const classRecord of classes) {
        select.append(new Option(`${classRecord.name} · ${classRecord.subject}`, classRecord.id));
    }
    if (classes.some((item) => String(item.id) === previous)) select.value = previous;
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
        const requestedSession = sessions.find((session) => String(session.id) === requestedSessionId);
        if (requestedSession) {
            document.getElementById("class-select").value = requestedSession.class_id;
            renderSessionOptions();
            document.getElementById("session-select").value = requestedSession.id;
            await loadSessionDetails(requestedSession.id);
            if (requestedSession.status === "open") startLiveRefresh();
        }
        const params = new URLSearchParams(window.location.search);
        if (params.has("started")) showToast(t("sessionStarted"), "success");
        else if (params.has("updated")) showToast(t("sessionUpdated"), "success");
        if (params.has("started") || params.has("updated")) {
            params.delete("started");
            params.delete("updated");
            const query = params.toString();
            window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
        }
        if (currentSession && !sessions.some((item) => String(item.id) === String(currentSession.id))) {
            await stopLiveFaceAttendance();
            currentSession = null;
            document.getElementById("session-content").hidden = true;
            document.getElementById("active-session-summary").hidden = true;
            document.getElementById("live-attendance-console").hidden = true;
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

function shortCheckInTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function renderLiveAttendanceDashboard(roster = {}) {
    const students = Array.isArray(roster.students) ? roster.students : [];
    const counts = roster.counts || {};
    const total = Number(counts.total ?? students.length) || 0;
    const present = Number(counts.present ?? students.filter((student) => student.status === "P").length) || 0;
    const late = Number(counts.late ?? students.filter((student) => student.status === "T").length) || 0;
    const waiting = Number(counts.waiting ?? students.filter((student) => !student.status).length) || 0;
    const enrolled = Number(counts.face_data ?? students.filter((student) => student.has_face_data).length) || 0;
    const rate = total ? Math.round(((present + late) / total) * 100) : 0;
    document.getElementById("live-count-students").textContent = total;
    document.getElementById("live-count-present").textContent = present;
    document.getElementById("live-count-late").textContent = late;
    document.getElementById("live-count-waiting").textContent = waiting;
    document.getElementById("live-count-enrolled").textContent = enrolled;
    document.getElementById("live-count-no-face").textContent = Math.max(0, total - enrolled);
    document.getElementById("live-attendance-rate").textContent = `${rate}%`;

    const recent = students.filter((student) => student.status && student.checked_in_at)
        .sort((left, right) => new Date(right.checked_in_at) - new Date(left.checked_in_at))
        .slice(0, 8);
    const target = document.getElementById("live-recent-records");
    target.replaceChildren();
    if (!recent.length) {
        const row = makeElement("tr");
        const cell = makeElement("td", "No attendance records yet.", "live-recent-empty");
        cell.colSpan = 3;
        row.append(cell);
        target.append(row);
        return;
    }
    for (const student of recent) {
        const row = makeElement("tr");
        const nameCell = makeElement("td", "", "live-recent-name");
        const avatar = makeElement("span", getStudentInitials(student.full_name), "live-recent-avatar");
        hydrateStudentAvatar(avatar, student, getStudentInitials(student.full_name));
        const copy = makeElement("span", "", "live-recent-copy");
        copy.append(makeElement("strong", student.full_name || t("student")));
        copy.append(makeElement("small", student.student_code || "—"));
        nameCell.append(avatar, copy);
        const statusCell = makeElement("td", statusLabel(student.status) || "—", `live-recent-status status-${student.status || ""}`);
        const timeCell = makeElement("td", shortCheckInTime(student.checked_in_at));
        row.append(nameCell, statusCell, timeCell);
        target.append(row);
    }
}

async function refreshLiveAttendanceRoster() {
    const sessionId = currentSession?.id;
    if (!sessionId) return;
    const response = await apiRequest(`/sessions/${encodeURIComponent(sessionId)}/roster`);
    if (currentSession?.id !== sessionId) return;
    attendanceFaceRoster = response.data.students || [];
    renderLiveAttendanceDashboard(response.data);
}

function setLiveResult({ student = null, title = "Waiting for the first scan", detail = "—", status = "Not started", tone = "neutral", registration = null } = {}) {
    const card = document.getElementById("attendance-last-result");
    const photo = document.getElementById("attendance-last-photo");
    const avatar = document.getElementById("attendance-last-avatar");
    const link = document.getElementById("attendance-last-link");
    card.className = `page-card live-last-result is-${tone}`;
    document.getElementById("attendance-last-name").textContent = title;
    document.getElementById("attendance-last-detail").textContent = detail;
    document.getElementById("attendance-last-status").textContent = status;
    link.hidden = !registration;
    if (registration) {
        link.href = registration.href;
        link.textContent = registration.label;
        link.dataset.action = registration.action || "";
    } else link.dataset.action = "";
    if (student) hydrateStudentPhoto(photo, student, avatar, getStudentInitials(student.full_name));
    else {
        photo.hidden = true;
        photo.removeAttribute("src");
        avatar.hidden = false;
        avatar.textContent = "?";
    }
}

function updateLiveFaceBox(result) {
    const stage = document.getElementById("attendance-face-stage");
    const boxElement = document.getElementById("attendance-face-box");
    const label = document.getElementById("attendance-face-box-label");
    const video = document.getElementById("attendance-face-video");
    const box = result?.box;
    if (!box || !result.faceCount || !video.videoWidth || !video.videoHeight) {
        boxElement.hidden = true;
        return;
    }
    const stageRect = stage.getBoundingClientRect();
    const scale = Math.min(stageRect.width / video.videoWidth, stageRect.height / video.videoHeight);
    const imageWidth = video.videoWidth * scale;
    const imageHeight = video.videoHeight * scale;
    const offsetX = (stageRect.width - imageWidth) / 2;
    const offsetY = (stageRect.height - imageHeight) / 2;
    const width = box.width * scale;
    const height = box.height * scale;
    const left = stageRect.width - (offsetX + (box.x + box.width) * scale);
    const top = offsetY + box.y * scale;
    boxElement.style.left = `${Math.max(0, left)}px`;
    boxElement.style.top = `${Math.max(0, top)}px`;
    boxElement.style.width = `${Math.max(1, width)}px`;
    boxElement.style.height = `${Math.max(1, height)}px`;
    boxElement.classList.toggle("is-ready", result.ok === true);
    const confidence = Math.round((Number(result.faceScore) || 0) * 100);
    label.textContent = result.faceCount > 1 ? `Multiple faces · ${confidence}%` : `${confidence}%`;
    boxElement.hidden = false;
}

function showFaceCheckInResult(result) {
    const student = result.student || {};
    const late = ["T", "Late"].includes(result.status);
    const duplicate = result.alreadyCheckedIn === true;
    const checkedAt = shortCheckInTime(result.checked_in_at);
    const score = Number.isFinite(Number(result.score)) ? `${Math.round(Number(result.score) * 100)}%` : "—";
    const status = duplicate ? t("alreadyCheckedIn") : late ? t("late") : t("present");
    setLiveResult({
        student,
        title: student.full_name || t("student"),
        detail: `${student.student_code || "—"} · check-in ${checkedAt} · confidence ${score}`,
        status,
        tone: duplicate ? "already" : late ? "late" : "present"
    });
    const now = Date.now();
    const repeated = duplicate && lastFaceResultStudent === student.id && now - lastFaceResultAt < 10_000;
    if (!duplicate || !repeated) {
        showToast(duplicate ? `${student.full_name}: ${t("alreadyCheckedIn")}.` : `${student.full_name}: ${status}.`, duplicate ? "info" : "success");
    }
    lastFaceResultStudent = student.id;
    lastFaceResultAt = now;
}

function showFaceScanFailure(error) {
    const noMatch = error.code === "NO_MATCH" || error.code === "MATCH_AMBIGUOUS";
    const noFaces = error.code === "NO_ENROLLED_FACES";
    const outsideWindow = error.code === "SESSION_OUTSIDE_TIME_WINDOW";
    const sessionUnavailable = ["SESSION_NOT_STARTED", "SESSION_NOT_OPEN", "FACE_METHOD_DISABLED"].includes(error.code);
    let title = "Attendance scan failed";
    if (noMatch) title = "Face not recognized";
    else if (noFaces) title = "Face enrollment needed";
    else if (outsideWindow) title = "Session check-in window ended";
    else if (error.code === "SESSION_NOT_STARTED") title = "Session has not started yet";
    else if (error.code === "SESSION_NOT_OPEN") title = "Session is closed";
    else if (error.code === "FACE_METHOD_DISABLED") title = "Face attendance is disabled";
    else if (error.code === "FACE_NOT_DETECTED") title = "No stable face";
    const missing = attendanceFaceRoster.filter((student) => !student.has_face_data);
    let registration = null;
    if (noFaces && missing.length === 1) {
        registration = { href: `./face-scan.html?student_id=${encodeURIComponent(missing[0].id)}`, label: `Register ${missing[0].full_name}'s face` };
    } else if (noFaces) {
        registration = { href: "./face-scan.html", label: "Open face data" };
    } else if (outsideWindow) {
        registration = {
            href: `./session-class.html?class_id=${encodeURIComponent(currentSession?.class_id || "")}&face=1`,
            label: t("sessionClassTitle"),
            action: "new-session"
        };
    }
    const tone = noMatch || outsideWindow || sessionUnavailable ? "error" : noFaces ? "warning" : "uncertain";
    let status = "Try again";
    if (noMatch) status = "Not recognized";
    else if (noFaces) status = "Registration required";
    else if (outsideWindow) status = "Session ended";
    else if (error.code === "SESSION_NOT_STARTED") status = "Wait until start time";
    else if (sessionUnavailable) status = "Create a face-enabled session";
    setLiveResult({ title, detail: error.message, status, tone, registration });
    const now = Date.now();
    const shouldNotify = (noMatch || noFaces || outsideWindow || sessionUnavailable || error.code === "LIVENESS_FAILED") &&
        (lastFaceErrorCode !== error.code || now - lastFaceErrorAt >= 5000);
    if (shouldNotify) showToast(error.message, noFaces ? "warning" : "error");
    if (shouldNotify) {
        lastFaceErrorCode = error.code;
        lastFaceErrorAt = now;
    }
}

function waitForFaceScan(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function runLiveFaceAttendance() {
    const sessionId = currentSession?.id;
    const video = document.getElementById("attendance-face-video");
    while (attendanceFaceRunning && currentSession?.id === sessionId && currentSession?.status === "open") {
        try {
            const result = await scanFaceForAttendance({
                session: currentSession,
                video,
                mode: "class",
                getLocation: getLocationIfRequired,
                onPrompt: (message) => {
                    document.getElementById("attendance-face-prompt").textContent = message;
                    document.getElementById("live-camera-status").textContent = message;
                },
                onDetection: updateLiveFaceBox,
                shouldContinue: () => attendanceFaceRunning
            });
            if (!attendanceFaceRunning) break;
            showFaceCheckInResult(result);
            try {
                await refreshLiveAttendanceRoster();
            } catch (error) {
                console.error("[FACE] Attendance saved, but the live roster did not refresh:", error);
            }
            await waitForFaceScan(3000);
        } catch (error) {
            if (!attendanceFaceRunning || error.code === "SCAN_STOPPED") break;
            showFaceScanFailure(error);
            if (["NO_ENROLLED_FACES", "SESSION_OUTSIDE_TIME_WINDOW", "SESSION_NOT_STARTED", "SESSION_NOT_OPEN", "FACE_METHOD_DISABLED"].includes(error.code)) {
                attendanceFaceStopMessage = error.code === "SESSION_OUTSIDE_TIME_WINDOW"
                    ? "This session's check-in window has ended. Create a new session to continue."
                    : error.message;
                document.getElementById("live-camera-status").textContent = attendanceFaceStopMessage;
                document.getElementById("attendance-face-prompt").textContent = attendanceFaceStopMessage;
                attendanceFaceRunning = false;
                break;
            }
            await waitForFaceScan(error.code === "FACE_NOT_DETECTED" ? 400 : 1400);
        }
    }
}

async function switchAttendanceFaceCamera(camera, { restart }) {
    if (!restart || !attendanceFaceRunning) return;
    const video = document.getElementById("attendance-face-video");
    stopFaceCamera(video, attendanceFaceStream);
    attendanceFaceStream = await startFaceCamera(video, { deviceId: camera.deviceId, facingMode: "user" });
    await waitForVideoReady(video);
    attendanceFaceCameraPanel.setActive(attendanceFaceStream);
}

async function startLiveFaceAttendance() {
    if (attendanceFaceStarting || attendanceFaceRunning) return;
    if (!currentSession || currentSession.status !== "open" || !currentSession.methods_enabled?.includes("face")) {
        showToast("Select an open session with face attendance enabled.", "warning");
        return;
    }
    attendanceFaceStarting = true;
    attendanceFaceStopMessage = "";
    const startButton = document.getElementById("live-start-attendance");
    const stopButton = document.getElementById("live-stop-attendance");
    const status = document.getElementById("live-camera-status");
    const startingSessionId = currentSession.id;
    startButton.disabled = true;
    try {
        await loadHumanFaceModels((progress) => { status.textContent = progress.message; });
        if (String(currentSession?.id) !== String(startingSessionId) || currentSession?.status !== "open") return;
        await attendanceFaceCameraPanel.refresh();
        const camera = attendanceFaceCameraPanel.selectedCamera();
        if (!camera?.deviceId) throw new Error(t("cameraTestEmpty"));
        const video = document.getElementById("attendance-face-video");
        attendanceFaceStream = await startFaceCamera(video, { deviceId: camera.deviceId, facingMode: "user" });
        await waitForVideoReady(video);
        if (String(currentSession?.id) !== String(startingSessionId) || currentSession?.status !== "open") return;
        attendanceFaceCameraPanel.setActive(attendanceFaceStream);
        attendanceFaceRunning = true;
        startButton.hidden = true;
        stopButton.hidden = false;
        status.textContent = `${t("cameraReady")} · ${video.videoWidth}×${video.videoHeight}`;
        document.getElementById("attendance-face-prompt").textContent = "Center one enrolled face in the camera.";
        await runLiveFaceAttendance();
    } catch (error) {
        if (attendanceFaceRunning) showFaceScanFailure(error);
        else setLiveResult({ title: "Attendance could not start", detail: error.message, status: "Check model or camera", tone: "error" });
        status.textContent = error.message;
        if (!attendanceFaceRunning && attendanceFaceStream) {
            stopFaceCamera(document.getElementById("attendance-face-video"), attendanceFaceStream);
            attendanceFaceStream = null;
            attendanceFaceCameraPanel.setInactive();
        }
    } finally {
        attendanceFaceStarting = false;
        if (!attendanceFaceRunning) {
            if (attendanceFaceStream) stopFaceCamera(document.getElementById("attendance-face-video"), attendanceFaceStream);
            attendanceFaceStream = null;
            attendanceFaceCameraPanel?.setInactive();
            startButton.hidden = false;
            startButton.disabled = false;
            stopButton.hidden = true;
            document.getElementById("attendance-face-box").hidden = true;
            if (attendanceFaceStopMessage) status.textContent = attendanceFaceStopMessage;
            else if (currentSession?.status === "open") status.textContent = "Attendance scanning is stopped.";
        }
    }
}

async function stopLiveFaceAttendance() {
    attendanceFaceRunning = false;
    const video = document.getElementById("attendance-face-video");
    if (attendanceFaceStream) stopFaceCamera(video, attendanceFaceStream);
    attendanceFaceStream = null;
    attendanceFaceCameraPanel?.setInactive();
    document.getElementById("live-start-attendance").hidden = false;
    document.getElementById("live-start-attendance").disabled = false;
    document.getElementById("live-stop-attendance").hidden = true;
    document.getElementById("attendance-face-box").hidden = true;
    if (currentSession?.status === "open") {
        document.getElementById("live-camera-status").textContent = "Attendance scanning is stopped.";
        document.getElementById("attendance-face-prompt").textContent = "Press Start attendance to continue.";
    }
}

function openManualAttendance() {
    const details = document.querySelector(".attendance-legacy-methods");
    details.open = true;
    const manualTab = document.querySelector('.attendance-tabs [data-method="manual"]');
    manualTab.hidden = false;
    manualTab.disabled = currentSession?.status !== "open";
    activateTab("manual");
    details.scrollIntoView({ behavior: "smooth", block: "start" });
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
        document.getElementById("live-attendance-console").hidden = true;
        void stopLiveFaceAttendance();
        return;
    }
    summary.hidden = false;
    content.hidden = false;
    document.getElementById("selected-session-title").textContent =
        `${currentSession.class?.name || t("className")} · ${currentSession.class?.subject || ""}`;
    document.getElementById("selected-session-meta").textContent =
        `${new Date(currentSession.start_time).toLocaleString()} – ${new Date(currentSession.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    summary.replaceChildren();
    summary.classList.remove("is-expired");
    if (currentSession.status === "scheduled") {
        const message = makeElement("span", t("sessionScheduledHelp"));
        const edit = makeElement("a", t("editSession"), "button button-secondary");
        edit.href = `./session-class.html?edit_session_id=${encodeURIComponent(currentSession.id)}`;
        const start = makeElement("button", t("startSession"), "button");
        start.type = "button";
        start.addEventListener("click", () => startSelectedSession());
        summary.append(message, edit, start);
        document.getElementById("close-session").disabled = true;
    } else {
        summary.append(makeElement("span", t("sessionOpen")));
        document.getElementById("close-session").disabled = false;
        if (currentSession.is_before_end === false) {
            summary.classList.add("is-expired");
            summary.append(makeElement("span", t("sessionWindowEndedHelp"), "attendance-session-expired"));
        } else {
            summary.classList.remove("is-expired");
        }
    }
    if (currentSession.status === "scheduled") summary.classList.remove("is-expired");
    const isOpen = currentSession.status === "open";
    const enabled = new Set(currentSession.methods_enabled || []);
    const liveConsole = document.getElementById("live-attendance-console");
    liveConsole.hidden = !isOpen || !enabled.has("face");
    if (liveConsole.hidden) void stopLiveFaceAttendance();
    else refreshLiveAttendanceRoster().catch((error) => {
        document.getElementById("live-camera-status").textContent = error.message;
        setLiveResult({ title: "Roster could not load", detail: error.message, status: "Retrying", tone: "error" });
    });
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
        attendanceFaceStopMessage = "";
        setLiveResult({ title: t("waitingFirstScan"), status: t("notStarted") });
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
    const sessionId = currentSession.id;
    refreshTimer = window.setInterval(async () => {
        try {
            const response = await apiRequest(`/sessions/${sessionId}`);
            if (String(currentSession?.id) !== String(sessionId)) return;
            currentSession = response.data;
            updateCounters(currentSession.counts);
            if (currentSession.status === "closed") {
                await stopLiveFaceAttendance();
                renderCurrentSession();
                clearTimers();
                await loadSetup();
                return;
            }
            if (currentSession.methods_enabled?.includes("face")) await refreshLiveAttendanceRoster();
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
        width: 320,
        height: 320,
        correctLevel: window.QRCode.CorrectLevel.L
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
    lastStudentQrToken = "";
    const button = document.getElementById("start-student-scanner");
    if (button) button.textContent = t("startScanner");
    studentQrCameraPanel?.setInactive();
}

async function markStudentQr(token) {
    if (studentScanInProgress || token === lastStudentQrToken) return;
    lastStudentQrToken = token;
    if (readQrPurpose(token) === "session-qr") {
        const message = t("qrClassCodeUseStudent");
        document.getElementById("scanner-message").textContent = message;
        showToast(message, "warning");
        return;
    }
    if (readQrPurpose(token) !== "student-kiosk-qr") {
        const message = t("qrCodeNotRecognized");
        document.getElementById("scanner-message").textContent = message;
        showToast(message, "warning");
        return;
    }
    studentScanInProgress = true;
    try {
        const location = await getLocationIfRequired();
        const response = await apiRequest("/attendance/check-in/student-qr", {
            method: "POST",
            body: JSON.stringify({ session_id: currentSession.id, token, ...(location || {}) })
        });
        const result = response.data;
        const studentName = result.student?.full_name || t("student");
        if (result.alreadyCheckedIn) {
            showToast(`${studentName}: ${t("alreadyCheckedIn")}.`, "info");
        } else {
            const late = ["T", "Late"].includes(result.record?.status);
            showToast(`${studentName}: ${late ? t("checkedInLate") : t("checkedInPresent")}`, "success");
        }
        document.getElementById("scanner-message").textContent = result.alreadyCheckedIn
            ? `${studentName}: ${t("alreadyCheckedIn")}.`
            : `${studentName}: ${t("attendanceSaved")}`;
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
        activeScanner = new window.Html5Qrcode("student-qr-reader", {
            formatsToSupport: [window.Html5QrcodeSupportedFormats.QR_CODE]
        });
        await activeScanner.start(
            camera.deviceId,
            qrScannerConfig,
            markStudentQr,
            () => {}
        );
        studentQrCameraPanel.setActive(camera);
        document.getElementById("start-student-scanner").textContent = t("stopScanner");
        message.textContent = t("cameraReady");
    } catch (error) {
        activeScanner?.clear();
        activeScanner = null;
        studentQrCameraPanel.setInactive();
        message.textContent = `${t("cameraCouldNotStart")} ${error.message || ""}`.trim();
    }
}

async function startStudentScanner() {
    if (activeScanner) {
        await stopScanner();
        document.getElementById("scanner-message").textContent = t("scannerStopped");
        return;
    }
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

async function closeCurrentSession() {
    if (!currentSession || !window.confirm(t("closeSessionConfirm"))) return;
    try {
        await stopLiveFaceAttendance();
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

const OVERVIEW_THEME_KEY = "overview_theme";
let taCleanupController = null;
let taTheme = "dark";

function isDarkTa() {
    return taTheme !== "light";
}

function updateTaThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkTa();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyTaTheme(theme) {
    taTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "take-attendance") {
        document.body.dataset.overviewTheme = taTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, taTheme);
    updateTaThemeIcon();
}

function updateTaBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "take-attendance") return;
    const rootText = (translate("navTakeAttendance") || "Take Attendance")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("liveAttendanceTitle") || "Live Attendance";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "ta-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "ta-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "ta-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceTaTopbar(signal) {
    updateTaBreadcrumb();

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
    if (langBtn && langBtn.dataset.taEnhanced !== "true") {
        langBtn.dataset.taEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="ta-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="ta-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "take-attendance") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyTaTheme(isDarkTa() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateTaThemeIcon();
}

function cleanupTaChrome() {
    taCleanupController?.abort();
    taCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.taEnhanced;
}

function init() {
    if (!initPage(["admin", "teacher"])) return;
    taCleanupController?.abort();
    taCleanupController = new AbortController();
    const { signal } = taCleanupController;

    applyTaTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceTaTopbar(signal);
    studentQrCameraPanel = createCameraPanel({
        container: document.getElementById("student-qr-camera-picker"),
        activeNameTarget: document.getElementById("student-qr-camera-name"),
        facingMode: "environment",
        getDevices: getStudentQrCameras,
        onChange: switchStudentQrCamera
    });
    attendanceFaceCameraPanel = createCameraPanel({
        container: document.getElementById("attendance-face-camera-picker"),
        activeNameTarget: document.getElementById("attendance-face-camera-active"),
        video: document.getElementById("attendance-face-video"),
        facingMode: "user",
        onChange: switchAttendanceFaceCamera
    });
    document.getElementById("class-select").addEventListener("change", async () => {
        renderSessionOptions();
        if (currentSession && String(currentSession.class_id) !== document.getElementById("class-select").value) {
            clearTimers();
            await stopLiveFaceAttendance();
            currentSession = null;
            renderCurrentSession();
        }
    });
    document.getElementById("session-select").addEventListener("change", async (event) => {
        clearTimers();
        if (!event.currentTarget.value) {
            await stopLiveFaceAttendance();
            currentSession = null;
            renderCurrentSession();
            return;
        }
        try {
            await stopLiveFaceAttendance();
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
    document.getElementById("live-close-session").addEventListener("click", closeCurrentSession);
    document.getElementById("live-start-attendance").addEventListener("click", startLiveFaceAttendance);
    document.getElementById("live-stop-attendance").addEventListener("click", stopLiveFaceAttendance);
    document.getElementById("live-manual-attendance").addEventListener("click", openManualAttendance);
    document.getElementById("attendance-last-link").addEventListener("click", async (event) => {
        const link = event.currentTarget;
        if (link.dataset.action !== "new-session") return;
        event.preventDefault();
        const expiredSession = currentSession;
        if (expiredSession?.status === "open") {
            const confirmClose = window.confirm("The session has ended. Close it and mark students without a check-in absent or excused before starting another session?");
            if (!confirmClose) return;
            try {
                await stopLiveFaceAttendance();
                await apiRequest(`/sessions/${encodeURIComponent(expiredSession.id)}/end`, {
                    method: "POST",
                    body: JSON.stringify({})
                });
                clearTimers();
                currentSession = null;
                renderCurrentSession();
                await loadSetup();
                showToast("Ended session closed. You can start a new session now.", "success");
            } catch (error) {
                showToast(error.message, "error");
                return;
            }
        }
        window.location.assign(link.href);
    });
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
        if (document.body.dataset.spaPage !== "take-attendance") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "take-attendance") return;
            updateTaBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderClasses();
        renderSessionOptions();
        renderCurrentSession();
    }, { signal });
    const cleanupTakeAttendance = () => {
        cleanupTaChrome();
        window.clearInterval(refreshTimer);
        window.clearInterval(codeTimer);
        window.clearInterval(qrTimer);
        stopScanner();
        stopLiveFaceAttendance();
        studentQrCameraPanel.destroy();
        attendanceFaceCameraPanel.destroy();
    };
    window.addEventListener("pagehide", cleanupTakeAttendance, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupTakeAttendance, { once: true });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadSetup();
}

init();
