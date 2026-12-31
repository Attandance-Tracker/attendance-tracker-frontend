// Match one live face at a time; frames and embeddings remain in memory only.
import { apiRequest } from "../core/api.js";
import { getRole } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { loadHumanFaceModels, scanFaceForAttendance } from "../core/face-checkin.js";
import { createFaceDebug } from "../core/face-debug.js";
import { createCameraPanel } from "../components/cameraPanel.js";
import { showToast } from "../core/toast.js";
import { getStudentInitials, hydrateStudentAvatar, hydrateStudentPhoto } from "../core/studentPhotos.js";

let sessions = [];
let cameraStream = null;
let faceEngineReady = false;
let scanning = false;
let lastMatch = null;
let lastDuplicateAlert = null;
let successTimer = null;
let cameraPanel = null;
let kioskStarting = false;
let faceDebug = null;
let roster = null;
let rosterTimer = null;
let clockTimer = null;

function t(key) {
    return translate(key);
}

function prompt(message) {
    const target = document.getElementById("kiosk-prompt");
    target.textContent = message;
    const liveTarget = document.getElementById("kiosk-live-prompt");
    if (liveTarget) {
        liveTarget.textContent = message;
        liveTarget.hidden = !scanning && !kioskStarting;
    }
}

function getLocationIfRequired(session) {
    if (!session.require_geofence) return Promise.resolve({});
    if (!navigator.geolocation) return Promise.reject(new Error(t("locationUnavailable")));
    return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
            () => reject(new Error(t("locationPermissionRequired"))),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    });
}

async function loadSessions() {
    const [openResponse, scheduledResponse] = await Promise.all([
        apiRequest("/sessions?status=open&limit=100"),
        apiRequest("/sessions?status=scheduled&limit=100")
    ]);
    sessions = [
        ...(openResponse.data.items || []),
        ...(scheduledResponse.data.items || [])
    ].filter((item) => item.methods_enabled?.includes("face"));
    renderSessions();
    const selected = sessions.find((item) => item.id === document.getElementById("kiosk-session-select").value);
    faceDebug?.set("session", Boolean(selected), selected ? `${selected.id} · ${selected.status} · face enabled` : "no open face-enabled session selected");
}

function renderSessions() {
    const select = document.getElementById("kiosk-session-select");
    const previous = select.value;
    select.replaceChildren(new Option(t("selectSession"), ""));
    for (const session of sessions) {
        select.append(new Option(
            `${session.class?.name || t("className")} · ${new Date(session.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${session.status === "open" ? t("sessionOpen") : t("sessionScheduled")}`,
            session.id
        ));
    }
    if (sessions.some((session) => session.id === previous)) select.value = previous;
    updateStartSessionButton();
}

function updateStartSessionButton() {
    const selected = sessions.find((item) =>
        item.id === document.getElementById("kiosk-session-select").value);
    document.getElementById("kiosk-start-session").hidden =
        !selected || selected.status !== "scheduled";
    document.getElementById("kiosk-start").disabled =
        !selected || selected.status !== "open";
}

async function startSelectedSession() {
    const selected = sessions.find((item) =>
        item.id === document.getElementById("kiosk-session-select").value);
    if (!selected || selected.status !== "scheduled") return;
    const button = document.getElementById("kiosk-start-session");
    button.disabled = true;
    try {
        await apiRequest(`/sessions/${encodeURIComponent(selected.id)}/start`, { method: "POST" });
        await loadSessions();
        document.getElementById("kiosk-session-select").value = selected.id;
        updateStartSessionButton();
        await changeSelectedSession();
        showToast(t("sessionStarted"), "success");
    } catch (error) {
        prompt(error.message);
        showToast(error.message, "error");
        faceDebug.set("session", false, error.message);
    } finally {
        button.disabled = false;
    }
}

async function loadModels() {
    const status = document.getElementById("kiosk-model-status");
    await loadHumanFaceModels((progress) => {
        status.textContent = progress.percentage == null ? progress.message : `${progress.message} · ${progress.percentage}%`;
    });
    faceEngineReady = true;
    faceDebug?.set("models", true, "Human face detector, embedding, antispoof and liveness loaded");
}

async function loadKioskData() {
    await Promise.all([
        loadSessions().catch((error) => {
            faceDebug.set("session", false, error.message);
            throw error;
        }),
        (faceEngineReady ? Promise.resolve() : loadModels()).catch((error) => {
            faceDebug.set("models", false, error.message);
            throw error;
        })
    ]);
}

function showSuccess(student, record, alreadyCheckedIn = false) {
    const panel = document.getElementById("kiosk-success");
    const photo = document.getElementById("kiosk-student-photo");
    document.getElementById("kiosk-face-register-link").hidden = true;
    document.getElementById("kiosk-student-name").textContent = student.full_name;
    document.getElementById("kiosk-student-status").textContent = alreadyCheckedIn
        ? t("kioskAlreadyRecorded")
        : ["T", "Late"].includes(record.status) ? t("checkedInLate") : t("checkedInPresent");
    panel.className = `kiosk-success ${alreadyCheckedIn ? "is-already" : "is-success"}`;
    hydrateStudentPhoto(photo, student, document.getElementById("kiosk-student-initials"), getStudentInitials(student?.full_name));
    panel.hidden = false;
    window.clearTimeout(successTimer);
    successTimer = window.setTimeout(() => { panel.hidden = true; }, 4000);
    if (alreadyCheckedIn) return;
    try {
        const audio = new AudioContext();
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.frequency.value = ["T", "Late"].includes(record.status) ? 420 : 660;
        gain.gain.value = 0.08;
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + 0.18);
        oscillator.onended = () => audio.close();
    } catch (error) {
        console.warn("Kiosk confirmation sound is unavailable:", error);
    }
}

function showFailure(title, message, registration = null) {
    const panel = document.getElementById("kiosk-success");
    const photo = document.getElementById("kiosk-student-photo");
    const registerLink = document.getElementById("kiosk-face-register-link");
    photo.hidden = true;
    photo.removeAttribute("src");
    document.getElementById("kiosk-student-initials").hidden = true;
    document.getElementById("kiosk-student-name").textContent = title;
    document.getElementById("kiosk-student-status").textContent = message;
    registerLink.hidden = !registration;
    if (registration) {
        registerLink.href = registration.href;
        registerLink.textContent = registration.label;
    }
    panel.className = "kiosk-success is-error";
    panel.hidden = false;
    window.clearTimeout(successTimer);
    successTimer = window.setTimeout(() => { panel.hidden = true; }, 5000);
}

async function scanLoop() {
    const session = sessions.find((item) => item.id === document.getElementById("kiosk-session-select").value);
    while (scanning) {
        if (!session || session.status !== "open") {
            prompt(t("selectSessionFirst"));
            await new Promise((resolve) => window.setTimeout(resolve, 1000));
            continue;
        }
        try {
            prompt(t("kioskChecking"));
            const result = await scanFaceForAttendance({
                session,
                video: document.getElementById("kiosk-video"),
                mode: "kiosk",
                getLocation: getLocationIfRequired,
                onPrompt: (instruction) => prompt(`${t("kioskLiveness")}: ${instruction}`),
                onStage: (stage, state, details) => faceDebug.set(stage, state, details),
                shouldContinue: () => scanning
            });
            const record = { status: result.status, checked_in_at: result.checked_in_at };
            const student = result.student;
            if (result.alreadyCheckedIn) {
                const now = Date.now();
                const alertWasShown = lastDuplicateAlert?.studentId === student.id
                    && now - lastDuplicateAlert.at < 10_000;
                if (!alertWasShown) {
                    showToast(`${student.full_name}: ${t("kioskAlreadyRecorded")}`, "info");
                    lastDuplicateAlert = { studentId: student.id, at: now };
                }
                if (lastMatch?.studentId === student.id && Date.now() - lastMatch.at < 10_000) {
                    prompt(t("kioskAlreadyRecorded"));
                    await new Promise((resolve) => window.setTimeout(resolve, 3000));
                    continue;
                }
                lastMatch = { studentId: student.id, at: Date.now() };
                prompt(t("kioskAlreadyRecorded"));
                showSuccess(student, record, true);
                await loadRoster(session.id);
                await new Promise((resolve) => window.setTimeout(resolve, 3000));
                continue;
            }
            lastMatch = { studentId: student.id, at: Date.now() };
            showSuccess(student, record);
            await loadRoster(session.id);
            prompt(t("kioskPromptNext"));
        } catch (error) {
            if (error.code === "NO_MATCH") {
                prompt(t("kioskUnknownFace"));
                showFailure(t("kioskUnknownFace"), error.message);
            } else if (error.code === "RATE_LIMITED") {
                prompt(t("kioskRateLimited"));
                showFailure(t("kioskRateLimited"), error.message);
                await new Promise((resolve) => window.setTimeout(resolve, 3000));
            } else if (error.code === "NO_ENROLLED_FACES") {
                const missingFaces = (roster?.students || []).filter((student) => !student.has_face_data);
                const target = missingFaces.length === 1 ? missingFaces[0] : null;
                const registerAction = target
                    ? {
                        href: `./face-scan.html?student_id=${encodeURIComponent(target.id)}`,
                        label: `Register ${target.full_name}'s face`
                    }
                    : { href: "#kiosk-face-warning", label: "Open the roster enrollment links" };
                scanning = false;
                await stopKiosk();
                prompt("Register a student's face, then start the kiosk again.");
                showFailure(
                    "Face enrollment needed",
                    "No student in this class has Human face data yet. Use Register face data below, then restart the scan. You can also mark attendance manually in the roster.",
                    registerAction
                );
                faceDebug.set("result", false, "NO_ENROLLED_FACES Â· class roster needs Human face enrollment");
                break;
            } else if (scanning) {
                prompt(error.message);
                showFailure(error.code === "FACE_NOT_DETECTED" ? "No stable face" : "Face check failed", error.message);
                if (!faceDebug.enabled) console.error("[FACE] kiosk scan failed", error);
                faceDebug.set("result", false, `${error.code || "ERROR"} · ${error.message}`);
                await new Promise((resolve) => window.setTimeout(resolve, 900));
            }
        }
        if (scanning) await new Promise((resolve) => window.setTimeout(resolve, 3000));
    }
}

async function startKiosk() {
    if (kioskStarting || scanning) return;
    const session = sessions.find((item) => item.id === document.getElementById("kiosk-session-select").value);
    const errorPanel = document.getElementById("kiosk-error-state");
    errorPanel.hidden = true;
    if (!session) {
        prompt(t("selectSessionFirst"));
        faceDebug.set("session", false, "no session selected");
        return;
    }
    updateStartSessionButton();
    if (session.status !== "open") {
        roster = null;
        document.getElementById("kiosk-roster-body").replaceChildren();
        document.getElementById("kiosk-roster-empty").hidden = false;
        document.getElementById("kiosk-close-session").disabled = true;
        faceDebug.set("roster", null, "scheduled session; start it before loading an open roster");
        return;
    }
    faceDebug.set("session", true, `${session.id} · ${session.status} · face enabled`);
    kioskStarting = true;
    document.getElementById("kiosk-start").disabled = true;
    document.getElementById("kiosk-session-select").disabled = true;
    let videoReady = false;
    try {
        if (!faceEngineReady) await loadModels();
        await cameraPanel.refresh();
        const selected = cameraPanel.selectedCamera();
        if (!selected) throw new Error(t("cameraTestEmpty"));
        await document.documentElement.requestFullscreen?.();
        cameraStream = await startFaceCamera(document.getElementById("kiosk-video"), {
            deviceId: selected.deviceId,
            facingMode: "user"
        });
        cameraPanel.setActive(cameraStream);
        await waitForVideoReady(document.getElementById("kiosk-video"));
        videoReady = true;
        faceDebug.set("video", true, `${document.getElementById("kiosk-video").videoWidth}x${document.getElementById("kiosk-video").videoHeight}`);
        await loadRoster(session.id);
        if (!roster?.students?.length) {
            await stopKiosk();
            showFailure("Class roster is empty", "Add students to this class before taking attendance.");
            faceDebug.set("roster", false, "no students in this session roster");
            return;
        }
        const enrolledFaceCount = roster.students.filter((student) => student.has_face_data).length;
        if (enrolledFaceCount === 0) {
            const target = roster.students.length === 1 ? roster.students[0] : null;
            await stopKiosk();
            showFailure(
                "Face enrollment needed",
                "No student in this class has saved Human face data. Register a face for each student, then start the kiosk again. You can mark attendance manually in the roster.",
                target ? {
                    href: `./face-scan.html?student_id=${encodeURIComponent(target.id)}`,
                    label: `Register ${target.full_name}'s face`
                } : { href: "#kiosk-face-warning", label: "Open the roster enrollment links" }
            );
            faceDebug.set("roster", false, `0/${roster.students.length} students have Human face data`);
            return;
        }
        scanning = true;
        lastMatch = null;
        document.getElementById("kiosk-start").hidden = true;
        document.getElementById("kiosk-exit").hidden = false;
        prompt(t("kioskPromptNext"));
        window.clearInterval(rosterTimer);
        rosterTimer = window.setInterval(() => loadRoster(session.id).catch((error) => {
            faceDebug.set("roster", false, error.message);
        }), 5000);
        scanLoop();
    } catch (error) {
        if (!faceEngineReady) faceDebug.set("models", false, error.message);
        const cameraBlocked = !window.isSecureContext || !navigator.mediaDevices?.getUserMedia;
        const displayedError = cameraBlocked ? t("cameraSecureContext") : error.message;
        if (!videoReady) faceDebug.set("video", false, displayedError);
        stopFaceCamera(document.getElementById("kiosk-video"), cameraStream);
        cameraStream = null;
        cameraPanel.setInactive();
        document.getElementById("kiosk-error-message").textContent = displayedError;
        errorPanel.hidden = false;
        prompt(displayedError);
    } finally {
        kioskStarting = false;
        document.getElementById("kiosk-start").disabled = false;
        if (!scanning) document.getElementById("kiosk-session-select").disabled = false;
    }
}

async function stopKiosk() {
    scanning = false;
    window.clearInterval(rosterTimer);
    rosterTimer = null;
    window.clearTimeout(successTimer);
    stopFaceCamera(document.getElementById("kiosk-video"), cameraStream);
    cameraStream = null;
    cameraPanel.setInactive();
    document.getElementById("kiosk-start").hidden = false;
    document.getElementById("kiosk-exit").hidden = true;
    document.getElementById("kiosk-session-select").disabled = false;
    prompt(t("kioskReady"));
    if (document.fullscreenElement) await document.exitFullscreen();
}

function statusLabel(status) {
    return ({
        P: t("present"),
        T: t("late"),
        U: t("absent"),
        E: t("excused"),
        "": t("waiting")
    })[status || ""] || t("waiting");
}

function renderRoster(data) {
    roster = data;
    const rows = document.getElementById("kiosk-roster-body");
    rows.replaceChildren();
    for (const student of data.students) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const avatar = document.createElement("span");
        avatar.className = "avatar";
        avatar.setAttribute("aria-hidden", "true");
        hydrateStudentAvatar(avatar, student, student.full_name?.trim().charAt(0).toUpperCase() || "?");
        const name = document.createElement("strong");
        name.textContent = `${student.full_name}${student.student_code ? ` · ${student.student_code}` : ""}`;
        nameCell.append(avatar, name);
        const statusCell = document.createElement("td");
        const status = document.createElement("span");
        status.className = `badge ${({
            P: "status-present",
            T: "status-late",
            U: "status-absent",
            E: "status-excused"
        })[student.status] || "status-pending"}`;
        status.textContent = statusLabel(student.status);
        statusCell.append(status);
        const timeCell = document.createElement("td");
        timeCell.textContent = student.checked_in_at
            ? new Date(student.checked_in_at).toLocaleTimeString()
            : "—";
        const faceCell = document.createElement("td");
        faceCell.textContent = student.has_face_data ? "✓" : "✗";
        faceCell.className = student.has_face_data ? "face-data-yes" : "face-data-no";
        faceCell.setAttribute("aria-label", student.has_face_data ? t("faceDataReady") : t("faceNotRegistered"));
        const actionCell = document.createElement("td");
        const manualButton = document.createElement("button");
        manualButton.type = "button";
        manualButton.className = "button button-secondary button-small";
        manualButton.textContent = student.status ? "Already marked" : "Mark present";
        manualButton.disabled = Boolean(student.status) || data.status !== "open";
        manualButton.addEventListener("click", () => confirmStudentByStaff(student, manualButton));
        actionCell.append(manualButton);
        row.append(nameCell, statusCell, timeCell, faceCell, actionCell);
        rows.append(row);
    }

    document.getElementById("kiosk-count-present").textContent = data.counts.present;
    document.getElementById("kiosk-count-late").textContent = data.counts.late;
    document.getElementById("kiosk-count-absent").textContent = data.counts.absent;
    document.getElementById("kiosk-count-waiting").textContent = data.counts.waiting;
    const progress = document.getElementById("kiosk-roster-progress");
    progress.max = Math.max(1, data.counts.total);
    progress.value = data.counts.total - data.counts.waiting;
    document.getElementById("kiosk-roster-empty").hidden = data.students.length > 0;

    const warning = document.getElementById("kiosk-face-warning");
    const missingFaces = data.students.filter((student) => !student.has_face_data);
    warning.replaceChildren();
    warning.hidden = missingFaces.length === 0;
    if (missingFaces.length) {
        const title = document.createElement("strong");
        title.textContent = t("studentsWithoutFaceData");
        const list = document.createElement("ul");
        for (const student of missingFaces) {
            const item = document.createElement("li");
            const name = document.createElement("span");
            name.textContent = student.full_name;
            item.append(name);
            if (["admin", "teacher"].includes(getRole())) {
                const register = document.createElement("a");
                register.className = "button button-quiet button-small";
                register.href = `./face-scan.html?student_id=${encodeURIComponent(student.id)}`;
                register.textContent = t("registerFaceData");
                item.append(register);
            }
            list.append(item);
        }
        warning.append(title, list);
    }
    const sessionId = data.session_id;
    document.getElementById("kiosk-manual-mark").href =
        `./take-attendance.html?session_id=${encodeURIComponent(sessionId)}`;
    document.getElementById("kiosk-close-session").disabled = data.status !== "open";
    faceDebug.set("roster", true,
        `enrolled=${data.counts.total} · with face data=${data.counts.face_data}`);
}

async function confirmStudentByStaff(student, button) {
    const sessionId = roster?.session_id;
    if (!sessionId || !student?.id) return;
    if (!window.confirm(`Confirm attendance for ${student.full_name}?`)) return;
    button.disabled = true;
    try {
        const response = await apiRequest("/attendance/check-in/face/manual-confirm", {
            method: "POST",
            body: JSON.stringify({ session_id: sessionId, student_id: student.id })
        });
        const result = response.data;
        showToast(result.alreadyCheckedIn
            ? `${result.student.full_name} was already marked present.`
            : `${result.student.full_name}: ${result.status}.`, result.alreadyCheckedIn ? "info" : "success");
        await loadRoster(sessionId);
    } catch (error) {
        button.disabled = false;
        showToast(error.message, "error");
        prompt(error.message);
        faceDebug.set("result", false, `${error.code || "ERROR"} · ${error.message}`);
    }
}

async function loadRoster(sessionId) {
    if (!sessionId) return;
    const response = await apiRequest(`/sessions/${encodeURIComponent(sessionId)}/roster`);
    renderRoster(response.data);
}

async function closeSelectedSession() {
    const session = sessions.find((item) => item.id === document.getElementById("kiosk-session-select").value);
    if (!session) {
        prompt(t("selectSessionFirst"));
        return;
    }
    const absentWaiting = roster?.counts.absent_waiting || 0;
    const excusedWaiting = roster?.counts.excused_waiting || 0;
    const closeCounts = `${absentWaiting} ${t("absent")} · ${excusedWaiting} ${t("excused")}`;
    if (!window.confirm(`${t("closeSessionConfirm")} ${closeCounts}.`)) return;
    await stopKiosk();
    const button = document.getElementById("kiosk-close-session");
    button.disabled = true;
    try {
        const response = await apiRequest(`/sessions/${encodeURIComponent(session.id)}/close`, { method: "POST" });
        const summary = response.data;
        document.getElementById("kiosk-close-summary").textContent =
            `${t("present")}: ${summary.present} · ${t("late")}: ${summary.late} · ${t("absent")}: ${summary.absent} · ${t("excused")}: ${summary.excused} · ${t("total")}: ${summary.total}`;
        await loadRoster(session.id);
        await loadSessions();
    } catch (error) {
        document.getElementById("kiosk-close-summary").textContent = error.message;
        button.disabled = false;
    }
}

async function changeSelectedSession() {
    const sessionId = document.getElementById("kiosk-session-select").value;
    const session = sessions.find((item) => item.id === sessionId);
    faceDebug.set("session", Boolean(session), session ? `${session.id} · ${session.status} · face enabled` : "none selected");
    if (!session) {
        roster = null;
        document.getElementById("kiosk-roster-body").replaceChildren();
        document.getElementById("kiosk-roster-empty").hidden = false;
        document.getElementById("kiosk-close-session").disabled = true;
        updateStartSessionButton();
        faceDebug.set("roster", null, "waiting for session selection");
        return;
    }
    updateStartSessionButton();
    if (session.status !== "open") {
        roster = null;
        document.getElementById("kiosk-roster-body").replaceChildren();
        document.getElementById("kiosk-roster-empty").hidden = false;
        document.getElementById("kiosk-close-session").disabled = true;
        faceDebug.set("roster", null, "scheduled session; start it before loading an open roster");
        return;
    }
    document.getElementById("kiosk-close-summary").textContent = "";
    try {
        await loadRoster(sessionId);
    } catch (error) {
        faceDebug.set("roster", false, error.message);
        prompt(error.message);
    }
}

async function switchKioskCamera(device, { restart }) {
    if (!restart) return;
    try {
        stopFaceCamera(document.getElementById("kiosk-video"), cameraStream);
        cameraStream = null;
        cameraStream = await startFaceCamera(document.getElementById("kiosk-video"), {
            deviceId: device.deviceId,
            facingMode: "user"
        });
        cameraPanel.setActive(cameraStream);
    } catch (error) {
        cameraStream = null;
        cameraPanel.setInactive();
        prompt(error.message);
    }
}

function requestExit() {
    document.getElementById("kiosk-pin").value = "";
    document.getElementById("kiosk-pin-error").hidden = true;
    document.getElementById("kiosk-pin-dialog").showModal();
}

async function verifyExit(event) {
    event.preventDefault();
    const form = document.getElementById("kiosk-pin-form");
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
        await apiRequest("/face/kiosk/verify-pin", {
            method: "POST",
            body: JSON.stringify({ pin: document.getElementById("kiosk-pin").value })
        });
        document.getElementById("kiosk-pin-dialog").close();
        await stopKiosk();
    } catch (error) {
        const message = document.getElementById("kiosk-pin-error");
        message.textContent = error.message;
        message.hidden = false;
    } finally {
        submit.disabled = false;
    }
}

function updateClock() {
    document.getElementById("kiosk-clock").textContent = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
    });
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    cameraPanel = createCameraPanel({
        container: document.getElementById("kiosk-camera-picker"),
        video: document.getElementById("kiosk-video"),
        activeNameTarget: document.getElementById("kiosk-camera-picker"),
        facingMode: "user",
        onChange: switchKioskCamera
    });
    faceDebug = createFaceDebug(document.getElementById("kiosk-face-debug"));
    document.getElementById("kiosk-start").addEventListener("click", startKiosk);
    document.getElementById("kiosk-start-session").addEventListener("click", startSelectedSession);
    document.getElementById("kiosk-exit").addEventListener("click", requestExit);
    document.getElementById("kiosk-session-select").addEventListener("change", changeSelectedSession);
    document.getElementById("kiosk-close-session").addEventListener("click", () => closeSelectedSession().catch((error) => {
        document.getElementById("kiosk-close-summary").textContent = error.message;
    }));
    document.getElementById("kiosk-pin-form").addEventListener("submit", verifyExit);
    document.getElementById("kiosk-pin-cancel").addEventListener("click", () => document.getElementById("kiosk-pin-dialog").close());
    document.getElementById("kiosk-retry").addEventListener("click", () => {
        document.getElementById("kiosk-error-state").hidden = true;
        loadKioskData().catch((error) => {
            document.getElementById("kiosk-error-message").textContent = error.message;
            document.getElementById("kiosk-error-state").hidden = false;
        });
    });
    const cleanupKiosk = () => {
        scanning = false;
        window.clearInterval(rosterTimer);
        window.clearInterval(clockTimer);
        stopFaceCamera(document.getElementById("kiosk-video"), cameraStream);
        cameraPanel.destroy();
    };
    window.addEventListener("pagehide", cleanupKiosk, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupKiosk, { once: true });
    document.addEventListener("localechange", () => {
        renderSessions();
        if (faceEngineReady) document.getElementById("kiosk-model-status").textContent = t("faceModelsReady");
    });
    updateClock();
    clockTimer = window.setInterval(updateClock, 1000);
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
    } catch (error) {
        console.error("Language setup failed:", error);
    }
    try {
        await loadKioskData();
    } catch (error) {
        document.getElementById("kiosk-error-message").textContent = error.message;
        document.getElementById("kiosk-error-state").hidden = false;
    }
}

init();
