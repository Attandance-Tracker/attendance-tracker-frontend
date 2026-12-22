// Collect consented face descriptors without storing or uploading camera frames.
import { getProfile, getRole } from "../core/auth.js";
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { captureFaceDescriptor, loadFaceModels, startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { createCameraPanel } from "../components/cameraPanel.js";
import { createFaceDebug } from "../core/face-debug.js";
import { API_BASE_URL } from "../config.js";

const descriptors = [];
let cameraStream = null;
let faceApiReady = false;
let students = [];
let cameraPanel = null;
let faceDebug = null;
let uploadedDescriptor = null;
let photoObjectUrl = "";

function t(key) {
    return translate(key);
}

function studentId() {
    return getRole() === "admin" ? document.getElementById("face-student-select").value : getProfile()?.id;
}

function renderSampleCount() {
    const count = Math.min(descriptors.length, 5);
    document.getElementById("face-sample-count").textContent = `${count} / 5`;
    document.getElementById("face-progress-bar").style.width = `${count * 20}%`;
    document.getElementById("face-save-samples").disabled = descriptors.length < 5
        || !document.getElementById("face-consent").checked;
    document.getElementById("face-capture-sample").disabled = !cameraStream || descriptors.length >= 5;
}

async function loadStatus() {
    const target = studentId();
    if (!target) return;
    const response = await apiRequest(`/face/status${getRole() === "admin" ? `?student_id=${encodeURIComponent(target)}` : ""}`);
    const status = response.data;
    document.getElementById("face-registration-status").textContent = status.registered
        ? `${t("faceRegistered")}: ${status.sample_count} ${t("faceSamples")}.`
        : t("faceNotRegistered");
    document.getElementById("face-delete-data").hidden = !status.registered;
}

async function loadStudents() {
    if (getRole() !== "admin") return;
    const response = await apiRequest("/students?limit=100");
    students = response.data.items || [];
    const select = document.getElementById("face-student-select");
    select.replaceChildren(new Option(t("selectStudent"), ""));
    for (const student of students) {
        select.append(new Option(`${student.full_name} · ${student.student_code || student.email}`, student.id));
    }
    if (students.length) {
        const requestedStudentId = new URLSearchParams(window.location.search).get("student_id");
        select.value = students.some((student) => student.id === requestedStudentId)
            ? requestedStudentId
            : students[0].id;
        await loadStatus();
    }
}

async function prepareModels() {
    const progress = document.getElementById("face-model-progress");
    const spinner = document.getElementById("face-model-spinner");
    spinner.hidden = false;
    try {
        await loadFaceModels((_index, total, label) => {
            progress.textContent = label === "Ready" ? t("faceModelsReady") : `${t("faceLoadingModels")} ${label} (${_index + 1}/${total})`;
        });
        faceApiReady = true;
        faceDebug.set("models", true, "tinyFaceDetector, landmarks, recognition loaded");
        spinner.hidden = true;
        document.getElementById("face-start-camera").disabled = false;
    } catch (error) {
        faceDebug.set("models", false, error.message);
        spinner.hidden = true;
        progress.textContent = error.message;
        throw error;
    }
}

async function startCamera() {
    const button = document.getElementById("face-start-camera");
    button.disabled = true;
    try {
        if (!faceApiReady) await prepareModels();
        if (!window.isSecureContext) {
            throw new Error(t("cameraSecureContext"));
        }
        if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error(t("cameraSecureContext"));
        }
        await cameraPanel.refresh();
        const selected = cameraPanel.selectedCamera();
        if (!selected) throw new Error("No camera is available. Allow camera permission, connect a webcam, then click Start camera again.");
        cameraStream = await startFaceCamera(document.getElementById("face-registration-video"), {
            deviceId: selected.deviceId,
            facingMode: "user"
        });
        await waitForVideoReady(document.getElementById("face-registration-video"));
        cameraPanel.setActive(cameraStream);
        const video = document.getElementById("face-registration-video");
        document.querySelector(".face-video-wrap")?.classList.add("is-active");
        document.getElementById("face-camera-ready").textContent = "● Camera active";
        faceDebug.set("video", true, `${video.videoWidth}x${video.videoHeight}`);
        document.getElementById("face-capture-guidance").textContent = t("faceCameraHelp");
        renderSampleCount();
    } catch (error) {
        faceDebug.set("video", false, error.message);
        stopFaceCamera(document.getElementById("face-registration-video"), cameraStream);
        cameraStream = null;
        cameraPanel?.setInactive();
        document.querySelector(".face-video-wrap")?.classList.remove("is-active");
        document.getElementById("face-camera-ready").textContent = "● Camera not started";
        document.getElementById("face-capture-guidance").textContent = error.message;
        showToast(error.message, "error");
        button.disabled = !faceApiReady;
    }
}

async function captureSample() {
    const button = document.getElementById("face-capture-sample");
    button.disabled = true;
    try {
        const descriptor = await captureFaceDescriptor(
            document.getElementById("face-registration-video"),
            ({ count, score }) => faceDebug.set("detection", count === 1,
                `${count} face${count === 1 ? "" : "s"}${score === null ? "" : ` · score ${score.toFixed(3)}`}`)
        );
        faceDebug.set("descriptor", descriptor.length === 128, `length ${descriptor.length}`);
        descriptors.push(descriptor);
        document.getElementById("face-capture-guidance").textContent = t("faceSampleCaptured");
        renderSampleCount();
    } catch (error) {
        document.getElementById("face-capture-guidance").textContent = error.message;
        showToast(error.message, "error");
        renderSampleCount();
    }
}

function removeUploadedDescriptor() {
    if (!uploadedDescriptor) return;
    const index = descriptors.findIndex((descriptor) => descriptor === uploadedDescriptor);
    if (index >= 0) descriptors.splice(index, 1);
    uploadedDescriptor = null;
}

function clearPhoto() {
    removeUploadedDescriptor();
    if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = "";
    document.getElementById("face-photo-input").value = "";
    document.getElementById("face-photo-preview").hidden = true;
    document.getElementById("face-photo-dropzone").hidden = false;
    document.getElementById("face-photo-status").textContent = "";
    renderSampleCount();
}

async function handlePhoto(file) {
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type)) {
        document.getElementById("face-photo-status").textContent = "Please choose a JPG, JPEG, or PNG photo.";
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        document.getElementById("face-photo-status").textContent = "Please choose a photo smaller than 10 MB.";
        return;
    }

    removeUploadedDescriptor();
    if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = URL.createObjectURL(file);
    const preview = document.getElementById("face-photo-image");
    preview.src = photoObjectUrl;
    document.getElementById("face-photo-meta").textContent = `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB`;
    document.getElementById("face-photo-preview").hidden = false;
    document.getElementById("face-photo-dropzone").hidden = true;
    document.getElementById("face-photo-status").textContent = "Analyzing photo...";

    if (!faceApiReady) {
        await prepareModels();
    }

    await new Promise((resolve, reject) => {
        preview.onload = resolve;
        preview.onerror = () => reject(new Error("Could not read the selected photo."));
    });

    const detection = await window.faceapi
        .detectSingleFace(preview)
        .withFaceLandmarks()
        .withFaceDescriptor();
    if (!detection) {
        clearPhoto();
        document.getElementById("face-photo-status").textContent = "No clear face was detected. Please choose another photo.";
        return;
    }

    uploadedDescriptor = detection.descriptor;
    descriptors.push(uploadedDescriptor);
    if (descriptors.length > 5) descriptors.splice(0, descriptors.length - 5);
    document.getElementById("face-photo-status").textContent = "Photo uploaded successfully!";
    renderSampleCount();
}

function initPhotoUpload() {
    const input = document.getElementById("face-photo-input");
    const dropzone = document.getElementById("face-photo-dropzone");
    document.getElementById("face-choose-photo").addEventListener("click", (event) => {
        event.stopPropagation();
        input.click();
    });
    document.getElementById("face-replace-photo").addEventListener("click", () => input.click());
    document.getElementById("face-remove-photo").addEventListener("click", clearPhoto);
    dropzone.addEventListener("click", () => input.click());
    input.addEventListener("change", () => handlePhoto(input.files?.[0]).catch((error) => {
        document.getElementById("face-photo-status").textContent = error.message;
        showToast(error.message, "error");
    }));
    ["dragenter", "dragover"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.add("is-dragging");
    }));
    ["dragleave", "drop"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.remove("is-dragging");
    }));
    dropzone.addEventListener("drop", (event) => handlePhoto(event.dataTransfer?.files?.[0]).catch((error) => {
        document.getElementById("face-photo-status").textContent = error.message;
        showToast(error.message, "error");
    }));
}

async function saveSamples(event) {
    event.preventDefault();
    const target = studentId();
    const errorPanel = document.getElementById("face-error-state");
    errorPanel.hidden = true;
    if (!target) {
        showToast(t("faceSelectStudentFirst"), "error");
        return;
    }
    const submit = document.getElementById("face-save-samples");
    submit.disabled = true;
    try {
        faceDebug.set("request", null, `POST ${API_BASE_URL}/face/register`);
        await apiRequest("/face/register", {
            method: "POST",
            body: JSON.stringify({
                ...(getRole() === "admin" ? { student_id: target } : {}),
                consent: true,
                descriptors
            })
        });
        faceDebug.set("request", true, "HTTP 201 · face samples saved");
        faceDebug.set("result", true, `registered ${descriptors.length} face samples`);
        descriptors.length = 0;
        document.getElementById("face-consent").checked = false;
        showToast(t("faceSaved"), "success");
        await loadStatus();
        renderSampleCount();
    } catch (error) {
        faceDebug.set("request", false,
            `HTTP ${error.status || "network error"} · ${JSON.stringify(error.body || { code: error.code, message: error.message })}`);
        faceDebug.set("result", false, `${error.code || "ERROR"} · ${error.message}`);
        document.getElementById("face-error-message").textContent = error.message;
        errorPanel.hidden = false;
        showToast(error.message, "error");
    } finally {
        submit.disabled = false;
        renderSampleCount();
    }
}

async function deleteData() {
    const target = studentId();
    if (!target || !window.confirm(t("faceDeleteConfirm"))) return;
    try {
        await apiRequest(getRole() === "admin" ? `/face/${encodeURIComponent(target)}` : "/face/me", { method: "DELETE" });
        descriptors.length = 0;
        document.getElementById("face-consent").checked = false;
        showToast(t("faceDeleted"), "success");
        await loadStatus();
        renderSampleCount();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function refreshStudent() {
    descriptors.length = 0;
    renderSampleCount();
    if (!studentId()) return;
    try {
        await loadStatus();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function stopCamera() {
    stopFaceCamera(document.getElementById("face-registration-video"), cameraStream);
    cameraStream = null;
    cameraPanel?.setInactive();
    document.querySelector(".face-video-wrap")?.classList.remove("is-active");
    document.getElementById("face-camera-ready").textContent = "● Camera not started";
    renderSampleCount();
}

async function switchCamera(device, { restart }) {
    if (!restart) return;
    try {
        stopFaceCamera(document.getElementById("face-registration-video"), cameraStream);
        cameraStream = null;
        cameraPanel.setInactive();
        cameraStream = await startFaceCamera(document.getElementById("face-registration-video"), {
            deviceId: device.deviceId,
            facingMode: "user"
        });
        cameraPanel.setActive(cameraStream);
        document.getElementById("face-capture-guidance").textContent = t("faceCameraHelp");
    } catch (error) {
        cameraStream = null;
        cameraPanel.setInactive();
        document.getElementById("face-capture-guidance").textContent = error.message;
        showToast(error.message, "error");
    }
}

async function init() {
    if (!initPage(["admin", "student"])) return;
    initPhotoUpload();
    cameraPanel = createCameraPanel({
        container: document.getElementById("face-camera-picker"),
        video: document.getElementById("face-registration-video"),
        facingMode: "user",
        onChange: switchCamera
    });
    faceDebug = createFaceDebug(document.getElementById("face-registration-debug"));
    faceDebug.set("session", null, "face-data registration page; no attendance session");
    faceDebug.set("roster", null, "use Check in or Face kiosk for class roster");
    const isAdmin = getRole() === "admin";
    const attendanceLink = document.getElementById("face-attendance-link");
    if (attendanceLink) {
        attendanceLink.href = isAdmin ? "./kiosk.html" : "./check-in.html";
        attendanceLink.dataset.i18n = isAdmin ? "openFaceKiosk" : "navCheckIn";
    }
    document.getElementById("face-student-field").hidden = !isAdmin;
    document.getElementById("face-start-camera").disabled = true;
    document.getElementById("face-camera-ready").textContent = "● Camera not started";
    document.getElementById("face-registration-form").addEventListener("submit", saveSamples);
    document.getElementById("face-start-camera").addEventListener("click", startCamera);
    document.getElementById("face-capture-sample").addEventListener("click", captureSample);
    document.getElementById("face-delete-data").addEventListener("click", deleteData);
    document.getElementById("face-retry").addEventListener("click", () => {
        document.getElementById("face-error-state").hidden = true;
        prepareModels().catch((error) => showToast(error.message, "error"));
    });
    document.getElementById("face-consent").addEventListener("change", renderSampleCount);
    document.getElementById("face-student-select").addEventListener("change", refreshStudent);
    document.addEventListener("localechange", renderSampleCount);
    window.addEventListener("pagehide", () => {
        stopCamera();
        cameraPanel.destroy();
    });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    renderSampleCount();
    try {
        if (isAdmin) await loadStudents();
        else await loadStatus();
        await prepareModels();
    } catch (error) {
        document.getElementById("face-registration-status").textContent = error.message;
        showToast(error.message, "error");
    }
}

init();
