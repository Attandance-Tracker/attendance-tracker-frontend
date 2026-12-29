// Let students check in with a session code or rotating QR and display a signed ID card.
import { apiRequest } from "../core/api.js";
import { normalizeCheckInCode } from "../core/check-in-code.mjs";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { loadHumanFaceModels, scanFaceForAttendance } from "../core/face-checkin.js";
import { createFaceDebug } from "../core/face-debug.js";
import { getStudentInitials, hydrateStudentPhoto } from "../core/studentPhotos.js";
import { listCameras } from "../core/camera.js";
import { createCameraPanel } from "../components/cameraPanel.js";

let sessions = [];
let scanner = null;
let scanInProgress = false;
let faceCameraStream = null;
let qrCameraPanel = null;
let faceCameraPanel = null;
let faceDebug = null;
let studentQrTimer = null;

function t(key) {
    return translate(key);
}

function selectedSession() {
    return sessions.find((session) => session.id === document.getElementById("student-session-select").value);
}

function getLocationIfRequired(session) {
    if (!session?.require_geofence) return Promise.resolve(null);
    if (!navigator.geolocation) return Promise.reject(new Error(t("locationUnavailable")));
    return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
            () => reject(new Error(t("locationPermissionRequired"))),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    });
}

function renderSessions() {
    const select = document.getElementById("student-session-select");
    const previous = new URLSearchParams(window.location.search).get("session_id") || select.value;
    select.replaceChildren(new Option(t("selectSession"), ""));
    for (const session of sessions) {
        const label = `${session.class?.name || t("className")} · ${new Date(session.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
        select.append(new Option(label, session.id));
    }
    if (sessions.some((session) => session.id === previous)) select.value = previous;
    document.getElementById("student-session-feedback").textContent = sessions.length
        ? ""
        : t("noOpenSessions");
    const selected = selectedSession();
    document.getElementById("start-face-check-in").disabled =
        !selected?.methods_enabled?.includes("face");
    faceDebug?.set("session", Boolean(selected && selected.status === "open" && selected.methods_enabled?.includes("face")),
        selected ? `${selected.id} · ${selected.status} · ${selected.methods_enabled?.includes("face") ? "face enabled" : "face disabled"}` : "none selected");
}

function renderStudentQrCard(data) {
    document.getElementById("student-id-name").textContent = data.student_name || t("student");
    document.getElementById("student-id-code").textContent = data.student_code || "";
    document.getElementById("student-qr-expiry").textContent =
        `${t("qrExpires")}: ${new Date(data.expires_at).toLocaleString()}`;
    const target = document.getElementById("student-id-qr");
    target.replaceChildren();
    if (window.QRCode) {
        new window.QRCode(target, {
            text: data.token,
            width: 190,
            height: 190,
            correctLevel: window.QRCode.CorrectLevel.M
        });
    } else {
        const fallback = document.createElement("p");
        fallback.className = "field-error";
        fallback.textContent = t("qrLibraryUnavailable");
        target.append(fallback);
    }
}

async function loadCheckInPage() {
    const errorPanel = document.getElementById("student-check-in-error");
    errorPanel.hidden = true;
    const sessionFeedback = document.getElementById("student-session-feedback");
    sessionFeedback.textContent = t("loadingSessions");
    try {
        const sessionResponse = await apiRequest("/sessions?status=open&limit=100");
        sessions = (sessionResponse.data.items || [])
            .filter((session) => session.status === "open");
        renderSessions();
        try {
            const faceStatus = await apiRequest("/face/status");
            document.getElementById("student-face-status").textContent = faceStatus.data.registered
                ? `${t("faceRegistered")}: ${faceStatus.data.sample_count} ${t("faceSamples")}.`
                : t("faceNotRegistered");
            faceDebug?.set("roster", faceStatus.data.registered,
                `enrolled=1 · face data=${faceStatus.data.registered ? faceStatus.data.sample_count : 0}`);
        } catch (error) {
            document.getElementById("student-face-status").textContent = error.message;
            faceDebug?.set("roster", false, error.message);
        }
        try {
            const qrResponse = await apiRequest("/attendance/student-qr");
            renderStudentQrCard(qrResponse.data);
        } catch (error) {
            document.getElementById("student-qr-expiry").textContent = error.message;
        }
    } catch (error) {
        errorPanel.hidden = false;
        document.getElementById("student-check-in-error-message").textContent = error.message;
        sessionFeedback.textContent = "";
    }
}

async function submitFaceCheckIn() {
    const session = selectedSession();
    if (!session) {
        showToast(t("selectSessionFirst"), "error");
        return;
    }
    if (!session.methods_enabled?.includes("face")) {
        showToast(t("faceMethodUnavailable"), "error");
        return;
    }
    const button = document.getElementById("start-face-check-in");
    const video = document.getElementById("student-face-video");
    const prompt = document.getElementById("student-face-prompt");
    button.disabled = true;
    let modelsLoaded = false;
    try {
        await stopScanner();
        prompt.textContent = t("faceLoadingModels");
        await loadHumanFaceModels((progress) => {
            prompt.textContent = progress.message;
        });
        modelsLoaded = true;
        faceDebug.set("models", true, "Human face detector, embedding, antispoof and liveness loaded");
        await faceCameraPanel.refresh();
        const selected = faceCameraPanel.selectedCamera();
        if (!selected) throw new Error(t("cameraTestEmpty"));
        faceCameraStream = await startFaceCamera(video, { deviceId: selected.deviceId, facingMode: "user" });
        faceCameraPanel.setActive(faceCameraStream);
        await waitForVideoReady(video);
        faceDebug.set("video", true, `${video.videoWidth}x${video.videoHeight}`);
        const result = await scanFaceForAttendance({
            session,
            video,
            mode: "self",
            getLocation: getLocationIfRequired,
            onPrompt: (instruction) => { prompt.textContent = instruction; },
            onStage: (stage, state, details) => faceDebug.set(stage, state, details)
        });
        await stopFaceCamera(video, faceCameraStream);
        faceCameraStream = null;
        faceCameraPanel.setInactive();
        if (result.alreadyCheckedIn) {
            prompt.textContent = t("kioskAlreadyRecorded");
            showCheckInSuccess({ status: result.status, checked_in_at: result.checked_in_at }, result.student, true);
        } else {
            showCheckInSuccess({ status: result.status, checked_in_at: result.checked_in_at }, result.student);
            prompt.textContent = t("faceCheckInSuccess");
        }
    } catch (error) {
        if (!modelsLoaded) faceDebug.set("models", false, error.message);
        if (!video.srcObject) faceDebug.set("video", false, error.message);
        prompt.textContent = error.message;
        if (!faceDebug.enabled) console.error("[FACE] check-in failed", error);
        if (error.code === "NO_MATCH") {
            const result = document.getElementById("student-check-in-result");
            result.hidden = false;
            result.className = "check-in-result is-error";
            document.getElementById("student-check-in-photo").hidden = true;
            document.getElementById("student-check-in-photo").removeAttribute("src");
            document.getElementById("student-check-in-initials").hidden = true;
            document.getElementById("student-check-in-status").textContent = t("faceUnknown");
            document.getElementById("student-check-in-name").textContent = "";
            document.getElementById("student-check-in-student-code").textContent = "";
            document.getElementById("student-check-in-time").textContent = "";
            document.getElementById("student-check-in-time").removeAttribute("datetime");
        }
        faceDebug.set("result", false, `${error.code || "ERROR"} · ${error.message}`);
        showToast(error.message, "error");
    } finally {
        await stopFaceCamera(video, faceCameraStream);
        faceCameraStream = null;
        faceCameraPanel.setInactive();
        button.disabled = !selectedSession()?.methods_enabled?.includes("face");
    }
}

async function switchFaceCamera(device, { restart }) {
    if (!restart) return;
    try {
        await stopScanner();
        faceCameraStream = await startFaceCamera(document.getElementById("student-face-video"), {
            deviceId: device.deviceId,
            facingMode: "user"
        });
        faceCameraPanel.setActive(faceCameraStream);
    } catch (error) {
        faceCameraStream = null;
        faceCameraPanel.setInactive();
        showToast(error.message, "error");
    }
}

function showCheckInSuccess(record, student = null, alreadyCheckedIn = false) {
    const result = document.getElementById("student-check-in-result");
    result.hidden = false;
    result.className = `check-in-result ${alreadyCheckedIn ? "is-already" : "is-success"}`;
    const photo = document.getElementById("student-check-in-photo");
    hydrateStudentPhoto(photo, student, document.getElementById("student-check-in-initials"), getStudentInitials(student?.full_name));
    document.getElementById("student-check-in-name").textContent = student?.full_name || "";
    document.getElementById("student-check-in-student-code").textContent = student?.student_code || "";
    const statusText = alreadyCheckedIn
        ? t("kioskAlreadyRecorded")
        : ["T", "Late"].includes(record.status) ? t("checkedInLate") : t("checkedInPresent");
    document.getElementById("student-check-in-status").textContent = statusText;
    const time = document.getElementById("student-check-in-time");
    time.dateTime = record.checked_in_at || "";
    time.textContent = record.checked_in_at ? new Date(record.checked_in_at).toLocaleTimeString() : "";
    showToast(statusText, alreadyCheckedIn ? "info" : "success");
    if (!alreadyCheckedIn && student) {
        try {
            const audio = new AudioContext();
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            oscillator.frequency.value = ["T", "Late"].includes(record.status) ? 420 : 660;
            gain.gain.value = 0.06;
            oscillator.connect(gain);
            gain.connect(audio.destination);
            oscillator.start();
            oscillator.stop(audio.currentTime + 0.16);
            oscillator.onended = () => audio.close();
        } catch (error) {
            console.warn("[FACE] Check-in confirmation sound is unavailable:", error);
        }
    }
    document.getElementById("student-check-in-code").value = "";
}

async function submitCode(event) {
    event.preventDefault();
    const session = selectedSession();
    const code = normalizeCheckInCode(document.getElementById("student-check-in-code").value);
    if (!code) {
        showToast(t("invalidCodeFormat"), "error");
        return;
    }
    const submit = event.currentTarget.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
        const location = await getLocationIfRequired(session);
        const payload = {
            ...(session ? { session_id: session.id } : {}),
            code,
            ...(location || {})
        };
        const response = await apiRequest("/attendance/check-in/code", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        showCheckInSuccess(response.data.record, response.data.student, response.data.alreadyCheckedIn);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        submit.disabled = false;
    }
}

async function stopScanner() {
    if (!scanner) return;
    try {
        await scanner.stop();
    } catch (error) {
        console.warn("QR scanner could not be stopped cleanly:", error);
    }
    scanner.clear();
    scanner = null;
    scanInProgress = false;
    qrCameraPanel?.setInactive();
}

async function checkInFromScannedToken(token) {
    if (scanInProgress) return;
    scanInProgress = true;
    try {
        let tokenSessionId = "";
        try {
            const tokenBody = token.split(".")[1];
            const normalized = tokenBody.replace(/-/g, "+").replace(/_/g, "/");
            tokenSessionId = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))).session_id || "";
        } catch {
            tokenSessionId = "";
        }
        const session = sessions.find((item) => item.id === tokenSessionId)
            || sessions.find((item) => item.id === new URLSearchParams(window.location.search).get("session_id"))
            || selectedSession();
        const location = await getLocationIfRequired(session);
        const response = await apiRequest("/attendance/check-in/qr", {
            method: "POST",
            body: JSON.stringify({ token, ...(location || {}) })
        });
        await stopScanner();
        showCheckInSuccess(response.data.record, response.data.student, response.data.alreadyCheckedIn);
        await loadCheckInPage();
    } catch (error) {
        scanInProgress = false;
        showToast(error.message, "error");
        document.getElementById("class-qr-message").textContent = error.message;
    }
}

async function getQrCameras() {
    await listCameras();
    return window.Html5Qrcode.getCameras();
}

async function startScannerWithCamera(camera) {
    const message = document.getElementById("class-qr-message");
    if (!window.Html5Qrcode) {
        message.textContent = t("qrLibraryUnavailable");
        return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
        message.textContent = t("cameraSecureContext");
        return;
    }
    try {
        if (faceCameraStream) {
            stopFaceCamera(document.getElementById("student-face-video"), faceCameraStream);
            faceCameraStream = null;
            faceCameraPanel.setInactive();
        }
        scanner = new window.Html5Qrcode("class-qr-reader");
        message.textContent = t("cameraStarting");
        await scanner.start(
            camera.deviceId,
            { fps: 8, qrbox: { width: 230, height: 230 } },
            checkInFromScannedToken,
            () => {}
        );
        qrCameraPanel.setActive(camera);
        message.textContent = t("cameraReady");
    } catch (error) {
        scanner?.clear();
        scanner = null;
        qrCameraPanel.setInactive();
        message.textContent = `${t("cameraCouldNotStart")} ${error.message || ""}`.trim();
    }
}

async function startScanner() {
    if (scanner) return;
    try {
        if (faceCameraStream) {
            stopFaceCamera(document.getElementById("student-face-video"), faceCameraStream);
            faceCameraStream = null;
            faceCameraPanel.setInactive();
        }
        await qrCameraPanel.refresh();
        const camera = qrCameraPanel.selectedCamera();
        if (!camera?.deviceId) throw new Error(t("cameraTestEmpty"));
        await startScannerWithCamera(camera);
    } catch (error) {
        document.getElementById("class-qr-message").textContent = error.message;
    }
}

async function switchQrCamera(camera, { restart }) {
    if (!restart) return;
    await stopScanner();
    if (faceCameraStream) {
        stopFaceCamera(document.getElementById("student-face-video"), faceCameraStream);
        faceCameraStream = null;
        faceCameraPanel.setInactive();
    }
    await startScannerWithCamera(camera);
}

function init() {
    if (!initPage(["student"])) return;
    qrCameraPanel = createCameraPanel({
        container: document.getElementById("class-qr-camera-picker"),
        activeNameTarget: document.getElementById("class-qr-camera-name"),
        facingMode: "environment",
        getDevices: getQrCameras,
        onChange: switchQrCamera
    });
    faceCameraPanel = createCameraPanel({
        container: document.getElementById("student-face-camera-picker"),
        video: document.getElementById("student-face-video"),
        facingMode: "user",
        onChange: switchFaceCamera
    });
    faceDebug = createFaceDebug(document.getElementById("student-face-debug"));
    document.getElementById("student-code-form").addEventListener("submit", submitCode);
    document.getElementById("start-face-check-in").addEventListener("click", submitFaceCheckIn);
    document.getElementById("student-session-select").addEventListener("change", renderSessions);
    document.getElementById("start-class-qr-scanner").addEventListener("click", startScanner);
    document.getElementById("retry-student-check-in").addEventListener("click", loadCheckInPage);
    document.addEventListener("localechange", () => {
        renderSessions();
    });
    const cleanupCheckIn = () => {
        window.clearInterval(studentQrTimer);
        stopScanner();
        stopFaceCamera(document.getElementById("student-face-video"), faceCameraStream);
        qrCameraPanel.destroy();
        faceCameraPanel.destroy();
    };
    window.addEventListener("pagehide", cleanupCheckIn, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupCheckIn, { once: true });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadCheckInPage();
    studentQrTimer = window.setInterval(async () => {
        if (document.body.dataset.spaPage !== "check-in") {
            window.clearInterval(studentQrTimer);
            return;
        }
        try {
            const response = await apiRequest("/attendance/student-qr");
            renderStudentQrCard(response.data);
        } catch (error) {
            document.getElementById("student-qr-expiry").textContent = error.message;
        }
    }, 20_000);
}

init();
