import { API_BASE_URL } from "../config.js";
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { loadFaceModels, startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { scanFaceForAttendance } from "../core/face-checkin.js";
import { createCameraPanel } from "../components/cameraPanel.js";

const modelFiles = [
    "tiny_face_detector_model-weights_manifest.json",
    "tiny_face_detector_model-shard1",
    "face_landmark_68_model-weights_manifest.json",
    "face_landmark_68_model-shard1",
    "face_recognition_model-weights_manifest.json",
    "face_recognition_model-shard1",
    "face_recognition_model-shard2"
];
const stageNames = [
    ["models", "1. Model files load"],
    ["video", "2. Camera plays"],
    ["detection", "3. Face detected"],
    ["liveness", "Live challenge"],
    ["descriptor", "4. Descriptor validation"],
    ["payload", "5. JSON payload validation"],
    ["session", "6. Session is open and face is enabled"],
    ["roster", "6. Enrolled roster and face data"],
    ["request", "7. Check-in request and response"],
    ["readback", "8. Attendance row read-back"]
];

let sessions = [];
let cameraStream = null;
let cameraPanel = null;
let modelsReady = false;
let busy = false;
const stageRecords = new Map();

function element(id) {
    return document.getElementById(id);
}

function selectedSession() {
    return sessions.find((session) => String(session.id) === element("face-debug-session").value) || null;
}

function renderStages() {
    const list = element("face-debug-results");
    list.replaceChildren();
    for (const [key, label] of stageNames) {
        const record = stageRecords.get(key) || { state: "pending", details: "Waiting" };
        const row = document.createElement("li");
        row.dataset.stage = key;
        row.dataset.state = record.state;
        row.textContent = `${label}: ${record.state.toUpperCase()}${record.details ? ` — ${record.details}` : ""}`;
        list.append(row);
    }
}

function reportStage(key, state, details = "") {
    const stateName = state === true ? "pass" : state === false ? "fail" : "pending";
    const safeDetails = String(details || "");
    stageRecords.set(key, { state: stateName, details: safeDetails, at: new Date().toISOString() });
    renderStages();
    console.info("[FACE]", { stage: key, state: stateName, details: safeDetails });
    if (key === "request") element("face-debug-response").textContent = safeDetails || "Request pending.";
}

function notRun(key, reason) {
    stageRecords.set(key, { state: "not-run", details: reason, at: new Date().toISOString() });
    renderStages();
}

function reportText() {
    const lines = [
        "Student Attendance Tracker face check-in diagnostic",
        `Created: ${new Date().toISOString()}`,
        `Page: ${window.location.href}`,
        `API base: ${API_BASE_URL}`,
        `Secure context: ${window.isSecureContext}`,
        `Session ID: ${selectedSession()?.id ?? "none"}`,
        "Camera frames and descriptor values are excluded from this report.",
        ""
    ];
    for (const [key, label] of stageNames) {
        const record = stageRecords.get(key) || { state: "pending", details: "Waiting" };
        lines.push(`${label}: ${record.state.toUpperCase()}${record.details ? ` — ${record.details}` : ""}`);
    }
    return lines.join("\n");
}

async function copyReport() {
    const report = reportText();
    try {
        await navigator.clipboard.writeText(report);
        element("face-debug-status").textContent = "Diagnostic report copied. It contains no face descriptor or camera frame.";
    } catch (error) {
        const area = document.createElement("textarea");
        area.value = report;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        element("face-debug-status").textContent = copied
            ? "Diagnostic report copied."
            : `Copy failed: ${error.message}. Select and copy the report from the results list.`;
    }
}

async function inspectModelFiles() {
    const base = new URL("../../models/", import.meta.url);
    const checks = [];
    for (const name of modelFiles) {
        const url = new URL(name, base);
        try {
            const response = await fetch(url, { cache: "no-store" });
            const bytes = response.ok ? (await response.arrayBuffer()).byteLength : 0;
            checks.push({ name, status: response.status, bytes, ok: response.ok && bytes > 0 });
        } catch (error) {
            checks.push({ name, status: "network error", bytes: 0, ok: false, error: error.message });
        }
    }
    const failed = checks.filter((item) => !item.ok);
    const detail = checks.map((item) =>
        `${item.name}: HTTP ${item.status}, ${item.bytes} bytes${item.error ? `, ${item.error}` : ""}`
    ).join("; ");
    if (failed.length) {
        reportStage("models", false, detail);
        throw new Error(`Model file request failed for ${failed.map((item) => item.name).join(", ")}.`);
    }

    try {
        await loadFaceModels((index, total, label) => {
            element("face-debug-status").textContent = label === "Ready"
                ? "Model files downloaded and face-api.js models loaded."
                : `Loading face models: ${label} (${index + 1}/${total})`;
        });
        modelsReady = true;
        reportStage("models", true, `${detail}; tiny detector, landmarks, and descriptor nets loaded`);
    } catch (error) {
        reportStage("models", false, `${detail}; model loader error: ${error.message}`);
        throw error;
    }
}

async function loadSessions() {
    const response = await apiRequest("/sessions?status=open&limit=100");
    sessions = (response.data?.items || []).filter((session) => session.methods_enabled?.includes("face"));
    const select = element("face-debug-session");
    select.replaceChildren(new Option("Choose an open face-enabled session…", ""));
    for (const session of sessions) {
        const className = session.class?.name || session.class_name || `Class ${session.class_id}`;
        const start = session.start_time ? new Date(session.start_time).toLocaleString() : "";
        select.add(new Option(`${className} · ${start} · session ${session.id}`, String(session.id)));
    }
    if (sessions.length === 1) select.value = String(sessions[0].id);
    if (!sessions.length) {
        reportStage("session", false, "The API returned no open sessions with face enabled.");
        notRun("roster", "No eligible session selected.");
        element("face-debug-status").textContent = "No open face-enabled session is available to test.";
        return;
    }
    await inspectSelectedSession();
}

async function inspectSelectedSession() {
    const session = selectedSession();
    if (!session) {
        reportStage("session", false, "No session selected.");
        notRun("roster", "No session selected.");
        return;
    }
    const enabled = Array.isArray(session.methods_enabled) && session.methods_enabled.includes("face");
    const open = session.status === "open";
    reportStage("session", open && enabled,
        `session_id ${session.id}; status ${session.status}; methods_enabled ${JSON.stringify(session.methods_enabled)}; face enabled ${enabled}`);
    if (!open || !enabled) {
        notRun("roster", "The selected session is not open with face enabled.");
        return;
    }
    try {
        const response = await apiRequest(`/sessions/${encodeURIComponent(session.id)}/roster`);
        const roster = response.data;
        const students = roster?.students || [];
        const withFaceData = Number(roster?.counts?.face_data ?? students.filter((student) => student.has_face_data).length);
        const missing = students.filter((student) => !student.has_face_data)
            .map((student) => `${student.full_name} (${student.student_code})`);
        reportStage("roster", withFaceData > 0,
            `enrolled students ${students.length}; students with face data ${withFaceData}; missing face data ${missing.length ? missing.join(", ") : "none"}`);
    } catch (error) {
        reportStage("roster", false, `${error.status || "network error"} ${error.code || "ERROR"}: ${error.message}`);
        throw error;
    }
}

async function getLocationIfRequired(session) {
    if (!session.require_geofence) return {};
    if (!navigator.geolocation) throw new Error("This browser does not provide geolocation, but the session requires a geofence.");
    return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
            (error) => reject(new Error(`Location is required by this session: ${error.message}`)),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    });
}

async function startCamera(device = cameraPanel?.selectedCamera()) {
    if (!device) throw new Error("Select a physical camera. Virtual cameras are hidden by the shared picker.");
    stopFaceCamera(element("face-debug-video"), cameraStream);
    cameraStream = null;
    try {
        cameraStream = await startFaceCamera(element("face-debug-video"), {
            deviceId: device.deviceId,
            facingMode: "user"
        });
        await waitForVideoReady(element("face-debug-video"));
        cameraPanel.setActive(cameraStream);
        element("face-debug-camera").textContent = "Stop camera";
        reportStage("video", true,
            `videoWidth ${element("face-debug-video").videoWidth}; videoHeight ${element("face-debug-video").videoHeight}; readyState ${element("face-debug-video").readyState}; camera ${device.label || "unnamed"}`);
    } catch (error) {
        cameraStream = null;
        cameraPanel.setInactive();
        reportStage("video", false, error.message);
        throw error;
    }
}

function stopCurrentCamera() {
    stopFaceCamera(element("face-debug-video"), cameraStream);
    cameraStream = null;
    cameraPanel?.setInactive();
    element("face-debug-camera").textContent = "Start camera";
    reportStage("video", false, "Camera was stopped by the user.");
}

async function readAttendanceRow(sessionId, studentId) {
    const url = `/sessions/${encodeURIComponent(sessionId)}/roster`;
    try {
        const response = await apiRequest(url);
        const roster = response.data;
        const row = (roster?.students || []).find((student) => String(student.id) === String(studentId));
        const details = row
            ? `GET ${API_BASE_URL}${url}; student ${row.full_name} (${row.student_code}); status ${row.status || "no attendance"}; checked_in_at ${row.checked_in_at || "null"}; students with face data ${roster.counts?.face_data ?? "unknown"}`
            : `GET ${API_BASE_URL}${url}; backend returned no roster row for matched student ${studentId}`;
        const saved = Boolean(row && ["P", "T"].includes(row.status) && row.checked_in_at);
        reportStage("readback", saved, `${details}; read from the PostgreSQL-backed session roster`);
        return saved;
    } catch (error) {
        reportStage("readback", false, `GET ${API_BASE_URL}${url}; ${error.status || "network error"} ${error.code || "ERROR"}: ${error.message}`);
        return false;
    }
}

async function runCheckIn() {
    if (busy) return;
    const session = selectedSession();
    if (!session || session.status !== "open" || !session.methods_enabled?.includes("face")) {
        reportStage("session", false, "Choose an open face-enabled session before running the check-in.");
        return;
    }
    if (!modelsReady) {
        reportStage("models", false, "Face models have not loaded. Fix model file errors and reload this page.");
        return;
    }
    if (!cameraStream || element("face-debug-video").videoWidth <= 0) {
        reportStage("video", false, "Start the camera and wait for videoWidth to become greater than zero.");
        return;
    }
    if (!window.confirm("If the camera face matches an enrolled student, this test writes a real attendance record for this session. Continue?")) return;

    busy = true;
    element("face-debug-run").disabled = true;
    element("face-debug-status").textContent = "Running camera, liveness, descriptor, API, and database read-back checks…";
    for (const key of ["detection", "liveness", "descriptor", "payload", "request", "readback"]) {
        notRun(key, "Waiting for this stage.");
    }
    try {
        await inspectSelectedSession();
        const result = await scanFaceForAttendance({
            session,
            video: element("face-debug-video"),
            mode: "kiosk",
            getLocation: getLocationIfRequired,
            onPrompt: (message) => { element("face-debug-status").textContent = message; },
            onStage: reportStage
        });
        const record = result.record || result;
        element("face-debug-status").textContent = result.alreadyCheckedIn
            ? `${result.student?.full_name || "Student"} was already checked in; checking the database row.`
            : `${result.student?.full_name || "Student"} check-in returned; checking the database row.`;
        const readbackOk = await readAttendanceRow(session.id, result.student?.id ?? record.student_id);
        element("face-debug-status").textContent = readbackOk
            ? "The attendance row is present in the PostgreSQL-backed session roster."
            : "Check-in returned, but the attendance row was not confirmed. Review stage 8.";
    } catch (error) {
        element("face-debug-status").textContent = `${error.code || "ERROR"}: ${error.message}`;
        for (const key of ["detection", "liveness", "descriptor", "payload", "request", "readback"]) {
            if (!stageRecords.has(key) || stageRecords.get(key).state === "pending") {
                notRun(key, `Not reached: ${error.code || "ERROR"} — ${error.message}`);
            }
        }
    } finally {
        busy = false;
        element("face-debug-run").disabled = false;
    }
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    renderStages();
    cameraPanel = createCameraPanel({
        container: element("face-debug-camera-picker"),
        video: element("face-debug-video"),
        facingMode: "user",
        onChange: async (device, { restart }) => {
            if (restart) await startCamera(device);
        }
    });
    element("face-debug-copy").addEventListener("click", copyReport);
    element("face-debug-session").addEventListener("change", () => {
        inspectSelectedSession().catch((error) => {
            element("face-debug-status").textContent = `Roster check failed: ${error.message}`;
        });
    });
    element("face-debug-camera").addEventListener("click", () => {
        if (cameraStream) {
            stopCurrentCamera();
            return;
        }
        cameraPanel.refresh().then(() => startCamera()).catch((error) => {
            element("face-debug-status").textContent = error.message;
        });
    });
    element("face-debug-run").addEventListener("click", runCheckIn);
    const cleanup = () => {
        stopFaceCamera(element("face-debug-video"), cameraStream);
        cameraPanel?.destroy();
    };
    window.addEventListener("pagehide", cleanup, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanup, { once: true });

    const [models, sessionList] = await Promise.allSettled([inspectModelFiles(), loadSessions()]);
    if (models.status === "rejected") element("face-debug-status").textContent = `Model check failed: ${models.reason.message}`;
    if (sessionList.status === "rejected") {
        reportStage("session", false, `${sessionList.reason.status || "network error"} ${sessionList.reason.code || "ERROR"}: ${sessionList.reason.message}`);
        notRun("roster", "Session list could not be loaded.");
        element("face-debug-status").textContent = `Session check failed: ${sessionList.reason.message}`;
    }
}

init();
