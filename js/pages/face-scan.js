// Collect consented Human face embeddings. Uploaded photos are processed locally.
import { getProfile, getRole } from "../core/auth.js";
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { startFaceCamera, stopFaceCamera, waitForVideoReady } from "../core/face-camera.js";
import { detect, init as initFaceEngine } from "../core/faceEngine.js";
import { createCameraPanel } from "../components/cameraPanel.js";
import { createFaceDebug } from "../core/face-debug.js";
import { API_BASE_URL } from "../config.js";
import { createStudentPhotoThumbnail, hydrateStudentAvatar, invalidateStudentPhoto } from "../core/studentPhotos.js";

const samples = [];
let cameraStream = null;
let faceEngineReady = false;
let students = [];
let selectedStudent = null;
let rosterPage = 1;
let rosterTotalPages = 1;
let rosterRequest = 0;
let rosterSearchTimer = null;
let modelLoadPromise = null;
const rosterPageSize = 25;
let cameraPanel = null;
let faceDebug = null;
let uploadedSample = null;
let pendingPhotoBase64 = "";
let pendingPhotoSource = "";
let photoOnlyMode = false;
let photoObjectUrl = "";
let enrollmentRevision = 0;
let saveInProgress = false;
let qualityMonitorTimer = null;
let qualityMonitorBusy = false;

function t(key) {
    return translate(key);
}

function setRosterMessage(message, isError = false) {
    const feedback = document.getElementById("face-roster-feedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", isError ? "assertive" : "polite");
    feedback.classList.toggle("is-error", isError);
}

function studentId() {
    if (getRole() === "admin") return document.getElementById("face-student-select").value;
    if (getRole() === "teacher") return new URLSearchParams(window.location.search).get("student_id") || "";
    return getProfile()?.id;
}

function isFaceStaff() {
    return ["admin", "teacher"].includes(getRole());
}

function initials(name = "") {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function formatDate(value) {
    if (!value) return "Not recorded";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Not recorded" : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function addBadge(container, label, tone) {
    const badge = document.createElement("span");
    badge.className = `face-status-badge face-status-${tone}`;
    badge.textContent = label;
    container.append(badge);
}

function faceQuality(student) {
    const entries = Array.isArray(student?.quality) ? student.quality : [];
    const scores = entries.map((entry) => Number(entry?.face_score)).filter(Number.isFinite);
    if (!scores.length) return null;
    return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 100);
}

function faceState(student) {
    if (student.re_enroll_required) return "Re-enroll required";
    if (!student.consent_at) return "Consent missing";
    if (!student.registered) return "Pending";
    const quality = faceQuality(student);
    if (quality !== null && quality < 85) return "Needs attention";
    return "Enrolled";
}

function renderSelectedStudent(student) {
    selectedStudent = student || null;
    const empty = document.getElementById("face-selected-empty");
    const content = document.getElementById("face-selected-content");
    if (!student) {
        empty.hidden = false;
        content.hidden = true;
        document.getElementById("face-register-selected").disabled = true;
        return;
    }
    empty.hidden = true;
    content.hidden = false;
    document.getElementById("face-register-selected").disabled = false;
    hydrateStudentAvatar(document.getElementById("face-selected-avatar"), student, initials(student.full_name));
    document.getElementById("face-selected-name").textContent = student.full_name;
    document.getElementById("face-selected-code").textContent = student.student_code || "—";
    document.getElementById("face-selected-gender").textContent = student.gender || "Not set";
    document.getElementById("face-selected-classes").textContent = Array.isArray(student.class_names) && student.class_names.length
        ? student.class_names.join(", ")
        : "Not enrolled";
    document.getElementById("face-selected-email").textContent = student.email || "Not set";
    document.getElementById("face-selected-created").textContent = formatDate(student.created_at);
    document.getElementById("face-selected-samples").textContent = String(student.sample_count || 0);
    document.getElementById("face-selected-consent").textContent = formatDate(student.consent_at);
    const badges = document.getElementById("face-selected-badges");
    badges.replaceChildren();
    addBadge(badges, student.is_active === true ? "Active" : student.is_active === false ? "Inactive" : "No account", student.is_active === true ? "success" : "muted");
    addBadge(badges, student.consent_at ? "Consent granted" : "Consent needed", student.consent_at ? "success" : "warning");
    const quality = faceQuality(student);
    const faceLabel = faceState(student);
    const faceTone = faceLabel === "Enrolled" ? "success" : "warning";
    addBadge(badges, faceLabel, faceTone);
    const faceStateBadge = document.getElementById("face-selected-state");
    faceStateBadge.className = `face-status-badge face-status-${faceTone}`;
    faceStateBadge.textContent = faceLabel;
    document.getElementById("face-manage-selected").textContent = student.registered ? "Re-enroll" : "Register face data";
    const qualityLabel = document.getElementById("face-selected-quality");
    if (qualityLabel) {
        qualityLabel.textContent = quality === null ? "Run a face check to see quality details." :
            `${quality >= 85 ? "Good" : "Needs attention"} · ${quality}% average face score`;
        qualityLabel.className = quality !== null && quality < 85 ? "face-quality-warning" : "face-quality-good";
    }
    document.getElementById("face-delete-selected").hidden = !student.registered;
    document.getElementById("face-update-photo").hidden = false;
    document.getElementById("face-remove-stored-photo").hidden = !student.has_photo;
}

function renderRosterRows(emptyMessage = "No students match these filters.") {
    const body = document.getElementById("face-roster-body");
    body.replaceChildren();
    if (!students.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "face-roster-empty";
        cell.textContent = emptyMessage;
        row.append(cell);
        body.append(row);
        return;
    }
    for (const student of students) {
        const row = document.createElement("tr");
        row.className = `face-roster-row${selectedStudent && String(selectedStudent.id) === String(student.id) ? " is-selected" : ""}`;
        const identityCell = document.createElement("td");
        const identity = document.createElement("div");
        identity.className = "face-roster-identity";
        const avatar = document.createElement("span");
        avatar.className = "face-roster-avatar";
        avatar.setAttribute("aria-hidden", "true");
        hydrateStudentAvatar(avatar, student, initials(student.full_name));
        const copy = document.createElement("span");
        copy.className = "face-roster-identity-copy";
        const name = document.createElement("button");
        name.type = "button";
        name.className = "face-roster-name";
        name.textContent = student.full_name;
        name.addEventListener("click", () => selectStudent(student));
        const code = document.createElement("small");
        code.textContent = student.student_code || "No student ID";
        copy.append(name, code);
        identity.append(avatar, copy);
        identityCell.append(identity);
        const gender = document.createElement("td");
        gender.textContent = student.gender || "—";
        const classCell = document.createElement("td");
        classCell.textContent = Array.isArray(student.class_names) && student.class_names.length ? student.class_names.join(", ") : "—";
        const consent = document.createElement("td");
        const face = document.createElement("td");
        const account = document.createElement("td");
        addBadge(consent, student.consent_at ? "Granted" : "Not recorded", student.consent_at ? "success" : "muted");
        const state = faceState(student);
        const faceLabel = student.registered && state === "Enrolled" ? `${student.sample_count} sample${student.sample_count === 1 ? "" : "s"}` : state;
        addBadge(face, faceLabel, state === "Enrolled" ? "success" : "warning");
        addBadge(account, student.is_active === true ? "Active" : student.is_active === false ? "Inactive" : "No account", student.is_active === true ? "success" : "muted");
        row.append(identityCell, gender, classCell, consent, face, account);
        row.addEventListener("click", (event) => {
            if (!event.target.closest("button")) selectStudent(student);
        });
        body.append(row);
    }
}

function selectStudent(student) {
    renderSelectedStudent(student);
    renderRosterRows();
}

function renderSampleCount() {
    const count = Math.min(samples.length, 5);
    document.getElementById("face-sample-count").textContent = `${count} / 5`;
    document.getElementById("face-progress-bar").style.width = `${count * 20}%`;
    document.querySelector(".face-progress-track").setAttribute("aria-valuenow", String(count));
    const hasStudent = Boolean(studentId());
    const hasConsent = document.getElementById("face-consent").checked;
    const hasPhotoConsent = document.getElementById("face-photo-consent").checked;
    if (photoOnlyMode) {
        document.getElementById("face-save-samples").disabled = !hasStudent || !hasPhotoConsent || !pendingPhotoBase64;
        document.getElementById("face-capture-sample").disabled = !cameraStream || !hasStudent;
        document.getElementById("face-save-guidance").textContent = !hasStudent
            ? "Select a student before saving."
            : !pendingPhotoBase64
                ? "Choose a clear, front-facing photo."
                : !hasPhotoConsent
                    ? "Check photo consent below to enable Save photo."
                    : "Photo passed the face check and is ready to save.";
        return;
    }
    document.getElementById("face-save-samples").disabled = samples.length < 1
        || samples.length > 5
        || !hasStudent
        || !hasConsent;
    document.getElementById("face-capture-sample").disabled = !cameraStream || !studentId() || samples.length >= 5;
    const guidance = !hasStudent
        ? "Select a student before saving."
        : count < 1
            ? "Add one clear photo or capture a sample to save. You can add up to 5 samples."
            : !hasConsent
                ? "Check the consent box to enable saving."
                : count < 5
                    ? `Ready to save ${count} sample${count === 1 ? "" : "s"}. Add up to ${5 - count} more for better matching.`
                    : "Ready to save face data.";
    document.getElementById("face-save-guidance").textContent = guidance;
}

function renderConsentText() {
    const key = isFaceStaff() ? "faceAdminConsentCheckbox" : "faceConsentCheckbox";
    document.querySelector(".face-consent span").textContent = t(key);
}

function clearEnrollmentSamples() {
    enrollmentRevision += 1;
    samples.length = 0;
    uploadedSample = null;
    pendingPhotoBase64 = "";
    pendingPhotoSource = "";
    if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = "";
    document.getElementById("face-photo-input").value = "";
    document.getElementById("face-photo-preview").hidden = true;
    document.getElementById("face-photo-image").removeAttribute("src");
    document.getElementById("face-photo-dropzone").hidden = false;
    document.getElementById("face-photo-status").textContent = "";
    document.getElementById("face-consent").checked = false;
    document.getElementById("face-photo-consent").checked = false;
    renderSampleCount();
}

async function loadStatus() {
    const target = studentId();
    if (!target) return;
    const response = await apiRequest(`/face/status${isFaceStaff() ? `?student_id=${encodeURIComponent(target)}` : ""}`);
    const status = response.data;
    document.getElementById("face-registration-status").textContent = status.registered
        ? `${t("faceRegistered")}: ${status.sample_count} ${t("faceSamples")}.`
        : t("faceNotRegistered");
    document.getElementById("face-delete-data").hidden = !status.registered || getRole() === "teacher";
    const selfStatus = document.getElementById("face-self-status");
    if (selfStatus) selfStatus.textContent = status.registered
        ? `${t("faceRegistered")}: ${status.sample_count} ${t("faceSamples")}.`
        : t("faceNotRegistered");
    return status;
}

async function loadFaceSummary() {
    const response = await apiRequest("/face/summary");
    const summary = response.data;
    document.getElementById("face-total-count").textContent = String(summary.total);
    document.getElementById("face-active-count").textContent = String(summary.active);
    document.getElementById("face-consent-count").textContent = String(summary.consent_granted);
    document.getElementById("face-registered-count").textContent = String(summary.registered);
    document.getElementById("face-pending-count").textContent = String(summary.pending);
    document.getElementById("face-re-enroll-count").textContent = String(summary.re_enroll_required || 0);
}

async function loadClasses() {
    const response = await apiRequest("/classes?page=1&limit=500");
    const items = Array.isArray(response.data?.items) ? response.data.items : [];
    const filter = document.getElementById("face-class-filter");
    filter.replaceChildren(new Option("All classes", ""));
    for (const item of items) filter.add(new Option(item.name || "Unnamed class", String(item.id)));
}

async function loadFaceRoster() {
    const requestId = ++rosterRequest;
    const params = new URLSearchParams();
    const search = document.getElementById("face-search").value.trim();
    const requestedStudentId = new URLSearchParams(window.location.search).get("student_id");
    const classId = document.getElementById("face-class-filter").value;
    const isActive = document.getElementById("face-account-filter").value;
    const faceStatus = document.getElementById("face-enrollment-filter").value;
    if (search) params.set("search", search);
    if (!search && requestedStudentId) params.set("student_id", requestedStudentId);
    if (classId) params.set("class_id", classId);
    if (isActive) params.set("is_active", isActive);
    if (faceStatus && faceStatus !== "all") params.set("face_status", faceStatus);
    params.set("page", String(rosterPage));
    params.set("limit", String(rosterPageSize));
    setRosterMessage("Loading students...");
    document.getElementById("face-previous-page").disabled = true;
    document.getElementById("face-next-page").disabled = true;
    try {
        const response = await apiRequest(`/face/roster?${params}`);
        if (requestId !== rosterRequest) return;
        const result = response.data || {};
        students = Array.isArray(result.items) ? result.items : [];
        rosterTotalPages = Math.max(1, Number(result.total_pages) || 1);
        rosterPage = Math.min(rosterPage, rosterTotalPages);
        setRosterMessage(`Showing ${result.total || 0} student${Number(result.total) === 1 ? "" : "s"}`);
        document.getElementById("face-pagination-label").textContent = `Page ${rosterPage} of ${rosterTotalPages}`;
        document.getElementById("face-previous-page").disabled = rosterPage <= 1;
        document.getElementById("face-next-page").disabled = rosterPage >= rosterTotalPages;
        const requestedId = new URLSearchParams(window.location.search).get("student_id");
        const current = students.find((student) => selectedStudent && String(student.id) === String(selectedStudent.id));
        const linked = requestedId ? students.find((student) => String(student.id) === requestedId) : null;
        renderSelectedStudent(current || linked || students[0] || null);
        renderRosterRows();
    } catch (error) {
        if (requestId !== rosterRequest) return;
        students = [];
        renderSelectedStudent(null);
        renderRosterRows("Student face data could not be loaded. Select Clear to retry.");
        console.error("[FACE] roster.load.failed", {
            status: error.status || 0,
            code: error.code || "REQUEST_FAILED",
            message: error.message
        });
        setRosterMessage(`Could not load face data: ${error.message}`, true);
        document.getElementById("face-pagination-label").textContent = "Page 1 of 1";
        showToast(error.message, "error");
    }
}

function setEditorStudent(student) {
    const select = document.getElementById("face-student-select");
    select.replaceChildren(new Option("Choose a student...", ""));
    if (student) select.add(new Option(`${student.full_name} · ${student.student_code || ""}`, String(student.id)));
    select.value = student ? String(student.id) : "";
}

async function openRegistrationEditor({ photoOnly = false } = {}) {
    const isAdmin = getRole() === "admin";
    if (isAdmin && !selectedStudent) return;
    if (isAdmin) setEditorStudent(selectedStudent);
    photoOnlyMode = photoOnly;
    const dialog = document.getElementById("face-registration-dialog");
    dialog.classList.toggle("is-photo-only", photoOnly);
    document.getElementById("face-registration-title").textContent = photoOnly ? "Update Photo" : "Register Face";
    dialog.querySelector(".face-dialog-heading p:last-child").textContent = photoOnly
        ? "Choose a clear photo. We will resize it and save it with your consent."
        : "Upload a student photo or capture samples with a camera.";
    document.getElementById("face-consent-control").hidden = photoOnly;
    document.querySelector(".face-progress").hidden = photoOnly;
    document.getElementById("face-delete-data").hidden = photoOnly;
    document.getElementById("face-save-samples").textContent = photoOnly ? "Save photo" : "Save Face Data";
    document.getElementById("face-error-state").hidden = true;
    document.getElementById("face-registration-dialog").showModal();
    clearEnrollmentSamples();
    document.getElementById("face-photo-consent").checked = Boolean(selectedStudent?.photo_consent_at);
    document.getElementById("face-registration-status").textContent = "Loading face registration status...";
    loadStatus().then((status) => {
        if (!photoOnly) document.getElementById("face-registration-title").textContent = status?.registered ? "Update Face Data" : "Register Face";
        if (photoOnly) document.getElementById("face-registration-status").textContent = status?.has_photo
            ? "A display photo is saved. Saving will replace it."
            : "No display photo is saved yet.";
        renderSampleCount();
    }).catch((error) => showToast(error.message, "error"));
    if (!faceEngineReady) prepareModels().catch((error) => showToast(error.message, "error"));
}

async function refreshAdminData() {
    if (getRole() !== "admin") return;
    await Promise.all([loadFaceSummary(), loadFaceRoster()]);
}

async function prepareModels() {
    if (faceEngineReady) return;
    if (modelLoadPromise) return modelLoadPromise;
    modelLoadPromise = loadModelsOnce();
    try {
        await modelLoadPromise;
    } finally {
        modelLoadPromise = null;
    }
}

async function loadModelsOnce() {
    const progress = document.getElementById("face-model-progress");
    const spinner = document.getElementById("face-model-spinner");
    spinner.hidden = false;
    try {
        await initFaceEngine({ onProgress: (state) => {
            progress.textContent = state.percentage == null ? state.message : `${state.message} · ${state.percentage}%`;
        } });
        faceEngineReady = true;
        faceDebug.set("models", true, "Human face detection, mesh, embedding, antispoof and liveness loaded");
        spinner.hidden = true;
        document.getElementById("face-start-camera").disabled = false;
    } catch (error) {
        const message = `${error.message} Download the required files from the frontend folder with: powershell -ExecutionPolicy Bypass -File .\\download-human-models.ps1`;
        faceDebug.set("models", false, message);
        spinner.hidden = true;
        progress.textContent = message;
        throw new Error(message, { cause: error });
    }
}

function qualityFor(result, source) {
    return {
        source,
        face_score: result.faceScore,
        box: result.box,
        rotation: result.rotation,
        real: result.real,
        live: result.live,
        reasons: result.reasons
    };
}

function qualityHint(reasons = []) {
    if (reasons.includes("NO_FACE")) return "No face found. Choose a clear front-facing photo.";
    if (reasons.includes("MULTIPLE_FACES")) return "Use a photo with one person only.";
    if (reasons.includes("TOO_SMALL")) return "Move closer or choose a photo where the face is larger.";
    if (reasons.includes("BAD_POSE")) return "Face the camera and keep your head straight.";
    if (reasons.includes("LOW_SCORE")) return "Use a brighter, sharper photo.";
    if (reasons.includes("SPOOF_SUSPECTED") || reasons.includes("LIVENESS_FAILED")) return "Face the camera and follow the live prompt.";
    return reasons.length ? `Photo needs attention: ${reasons.join(", ")}` : "Face sample ready.";
}

function startQualityMonitor() {
    window.clearInterval(qualityMonitorTimer);
    const video = document.getElementById("face-registration-video");
    qualityMonitorTimer = window.setInterval(async () => {
        if (!cameraStream || qualityMonitorBusy || saveInProgress || samples.length >= 5) return;
        qualityMonitorBusy = true;
        try {
            const result = await detect(video);
            const hint = result.ok
                ? `Good live frame · face score ${Math.round(result.faceScore * 100)}%. Capture sample ${samples.length + 1} of 5.`
                : qualityHint(result.reasons);
            document.getElementById("face-capture-guidance").textContent = hint;
        } catch (error) {
            document.getElementById("face-capture-guidance").textContent = error.message;
        } finally {
            qualityMonitorBusy = false;
        }
    }, 900);
}

async function startCamera() {
    const button = document.getElementById("face-start-camera");
    button.disabled = true;
    try {
        if (!faceEngineReady) await prepareModels();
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
        startQualityMonitor();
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
        button.disabled = !faceEngineReady;
    }
}

async function captureSample() {
    const revision = enrollmentRevision;
    const button = document.getElementById("face-capture-sample");
    button.disabled = true;
    while (qualityMonitorBusy) await new Promise((resolve) => window.setTimeout(resolve, 30));
    qualityMonitorBusy = true;
    try {
        const result = await detect(document.getElementById("face-registration-video"));
        const valid = result.ok && Array.isArray(result.embedding) && result.embedding.length === 1024;
        faceDebug.set("detection", result.faceCount === 1, `${result.faceCount} face · score ${Number(result.faceScore || 0).toFixed(3)}${result.box ? ` · width ${Math.round(result.box.width)}px` : ""}`);
        if (!valid) throw new Error(qualityHint(result.reasons));
        if (revision !== enrollmentRevision || samples.length >= 5) return;
        faceDebug.set("descriptor", valid, `embedding length ${result.embedding.length} · all finite true`);
        if (!pendingPhotoBase64) {
            try {
                pendingPhotoBase64 = await createStudentPhotoThumbnail(document.getElementById("face-registration-video"));
                pendingPhotoSource = "camera";
            } catch (error) {
                if (document.getElementById("face-photo-consent").checked) showToast(error.message, "error");
            }
        }
        samples.push({ embedding: Array.from(result.embedding), quality: qualityFor(result, "camera") });
        document.getElementById("face-capture-guidance").textContent = t("faceSampleCaptured");
        renderSampleCount();
    } catch (error) {
        document.getElementById("face-capture-guidance").textContent = error.message;
        showToast(error.message, "error");
        renderSampleCount();
    } finally {
        qualityMonitorBusy = false;
    }
}

function removeUploadedDescriptor() {
    if (!uploadedSample) return;
    const index = samples.indexOf(uploadedSample);
    if (index >= 0) samples.splice(index, 1);
    uploadedSample = null;
}

function clearPhoto() {
    enrollmentRevision += 1;
    removeUploadedDescriptor();
    if (pendingPhotoSource === "upload") {
        pendingPhotoBase64 = "";
        pendingPhotoSource = "";
    }
    if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = "";
    document.getElementById("face-photo-input").value = "";
    document.getElementById("face-photo-preview").hidden = true;
    document.getElementById("face-photo-preview").classList.remove("is-analyzing");
    document.getElementById("face-photo-ready-label").textContent = "Photo selected";
    document.getElementById("face-photo-success").hidden = true;
    document.getElementById("face-photo-image").removeAttribute("src");
    document.getElementById("face-photo-dropzone").hidden = false;
    document.getElementById("face-photo-status").textContent = "";
    renderSampleCount();
}

async function handlePhoto(file) {
    if (!file || saveInProgress) return;
    if (!["image/jpeg", "image/png"].includes(file.type)) {
        document.getElementById("face-photo-status").textContent = "Please choose a JPG, JPEG, or PNG photo.";
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        document.getElementById("face-photo-status").textContent = "Please choose a photo smaller than 10 MB.";
        return;
    }

    removeUploadedDescriptor();
    const revision = ++enrollmentRevision;
    if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = URL.createObjectURL(file);
    const preview = document.getElementById("face-photo-image");
    preview.removeAttribute("src");
    document.getElementById("face-photo-meta").textContent = `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB`;
    document.getElementById("face-photo-preview").hidden = false;
    document.getElementById("face-photo-preview").classList.add("is-analyzing");
    document.getElementById("face-photo-ready-label").textContent = "Analyzing photo...";
    document.getElementById("face-photo-success").hidden = true;
    document.getElementById("face-photo-dropzone").hidden = true;
    document.getElementById("face-photo-status").textContent = "Preparing face recognition...";

    try {
        if (!faceEngineReady) await prepareModels();
    } catch (error) {
        if (revision !== enrollmentRevision) return;
        throw error;
    }
    if (revision !== enrollmentRevision) return;

    document.getElementById("face-photo-status").textContent = "Reading photo...";
    try {
        await new Promise((resolve, reject) => {
            preview.onload = resolve;
            preview.onerror = () => reject(new Error("Could not read the selected photo."));
            preview.src = photoObjectUrl;
        });
    } catch (error) {
        if (revision !== enrollmentRevision) return;
        throw error;
    }

    if (revision !== enrollmentRevision) return;
    document.getElementById("face-photo-status").textContent = "Detecting face in photo...";
    const imageWidth = preview.naturalWidth || preview.width;
    const imageHeight = preview.naturalHeight || preview.height;
    const scale = Math.min(1, 1280 / Math.max(imageWidth, imageHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(imageWidth * scale));
    canvas.height = Math.max(1, Math.round(imageHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the photo for face detection.");
    context.drawImage(preview, 0, 0, canvas.width, canvas.height);
    const detection = await detect(canvas, { requireLiveness: false });
    if (revision !== enrollmentRevision) return;
    if (!detection.ok || detection.embedding.length !== 1024) {
        const reason = qualityHint(detection.reasons);
        clearPhoto();
        document.getElementById("face-photo-status").textContent = reason;
        return;
    }

    const embedding = Array.from(detection.embedding);
    if (embedding.some((value) => !Number.isFinite(value))) {
        clearPhoto();
        document.getElementById("face-photo-status").textContent = "The detected face sample was invalid. Please try another photo.";
        return;
    }
    if (samples.length >= 5) {
        clearPhoto();
        document.getElementById("face-photo-status").textContent = t("faceMaxSamples");
        return;
    }
    uploadedSample = { embedding, quality: qualityFor(detection, "photo") };
    try {
        pendingPhotoBase64 = await createStudentPhotoThumbnail(preview);
        pendingPhotoSource = "upload";
    } catch (error) {
        pendingPhotoBase64 = "";
        pendingPhotoSource = "";
        if (document.getElementById("face-photo-consent").checked) showToast(error.message, "error");
    }
    samples.push(uploadedSample);
    document.getElementById("face-photo-preview").classList.remove("is-analyzing");
    document.getElementById("face-photo-ready-label").textContent = t("facePhotoReady");
    document.getElementById("face-photo-success").hidden = false;
    document.getElementById("face-photo-status").textContent = `Face sample ready · score ${Math.round(detection.faceScore * 100)}%. ${samples.length}/5 samples collected.`;
    renderSampleCount();
}

function initPhotoUpload() {
    const input = document.getElementById("face-photo-input");
    const dropzone = document.getElementById("face-photo-dropzone");
    const reportPhotoError = (error) => {
        input.value = "";
        document.getElementById("face-photo-preview").classList.remove("is-analyzing");
        document.getElementById("face-photo-ready-label").textContent = "Could not create face sample";
        document.getElementById("face-photo-success").hidden = true;
        document.getElementById("face-photo-status").textContent = error.message;
        showToast(error.message, "error");
    };
    document.getElementById("face-choose-photo").addEventListener("click", (event) => {
        event.stopPropagation();
        input.click();
    });
    document.getElementById("face-replace-photo").addEventListener("click", () => input.click());
    document.getElementById("face-clear-selected-photo").addEventListener("click", clearPhoto);
    dropzone.addEventListener("click", () => input.click());
    dropzone.addEventListener("keydown", (event) => {
        if (event.target !== dropzone || !["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        input.click();
    });
    input.addEventListener("change", () => handlePhoto(input.files?.[0]).catch(reportPhotoError));
    ["dragenter", "dragover"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.add("is-dragging");
    }));
    ["dragleave", "drop"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.remove("is-dragging");
    }));
    dropzone.addEventListener("drop", (event) => handlePhoto(event.dataTransfer?.files?.[0]).catch(reportPhotoError));
}

async function saveSamples(event) {
    event.preventDefault();
    if (saveInProgress) return;
    const target = studentId();
    const errorPanel = document.getElementById("face-error-state");
    errorPanel.hidden = true;
    if (!target) {
        showToast(t("faceSelectStudentFirst"), "error");
        return;
    }
    if (samples.length < 1 || samples.length > 5) {
        showToast("Add between 1 and 5 valid face samples before saving.", "error");
        return;
    }
    const submit = document.getElementById("face-save-samples");
    if (photoOnlyMode && (!document.getElementById("face-photo-consent").checked || !pendingPhotoBase64)) {
        showToast("Check photo consent and choose a photo that passed the face quality check.", "error");
        return;
    }
    const formControls = [...document.querySelectorAll("#face-registration-form input, #face-registration-form button, #face-registration-form select")];
    const previousDisabledState = formControls.map((control) => control.disabled);
    enrollmentRevision += 1;
    saveInProgress = true;
    formControls.forEach((control) => { control.disabled = true; });
    submit.disabled = true;
    try {
        if (photoOnlyMode) {
            faceDebug.set("request", null, `PUT ${API_BASE_URL}/students/${target}/photo`);
            await apiRequest(`/students/${encodeURIComponent(target)}/photo`, {
                method: "PUT",
                body: JSON.stringify({ photo_consent: true, photo_base64: pendingPhotoBase64 })
            });
            invalidateStudentPhoto(target);
            faceDebug.set("request", true, "HTTP 200 · display photo saved");
            faceDebug.set("result", true, "saved the consented 256px JPEG display photo");
            clearEnrollmentSamples();
            showToast("Student photo updated.", "success");
            await loadFaceRoster();
            document.getElementById("face-registration-dialog").close();
            return;
        }
        faceDebug.set("request", null, `POST ${API_BASE_URL}/face/register`);
        const photoConsent = document.getElementById("face-photo-consent").checked;
        const photoIncluded = photoConsent && Boolean(pendingPhotoBase64);
        await apiRequest("/face/register", {
            method: "POST",
            body: JSON.stringify({
                ...(isFaceStaff() ? { student_id: target } : {}),
                consent: document.getElementById("face-consent").checked,
                photo_consent: photoConsent,
                ...(photoIncluded ? { photo_base64: pendingPhotoBase64 } : {}),
                model: "human-faceres",
                samples: samples.map((sample) => ({
                    embedding: Array.from(sample.embedding),
                    quality: sample.quality
                }))
            })
        });
        faceDebug.set("request", true, "HTTP 201 · face samples saved");
        faceDebug.set("result", true, `registered ${samples.length} Human face samples${photoIncluded ? " and saved the display photo" : ""}`);
        if (photoIncluded) invalidateStudentPhoto(target);
        clearEnrollmentSamples();
        showToast(t("faceSaved"), "success");
        await loadStatus();
        if (isFaceStaff()) {
            document.getElementById("face-registration-dialog").close();
            if (getRole() === "admin") await refreshAdminData();
        }
    } catch (error) {
        faceDebug.set("request", false,
            `HTTP ${error.status || "network error"} · ${JSON.stringify(error.body || { code: error.code, message: error.message })}`);
        faceDebug.set("result", false, `${error.code || "ERROR"} · ${error.message}`);
        document.getElementById("face-error-message").textContent = error.message;
        errorPanel.hidden = false;
        showToast(error.message, "error");
    } finally {
        saveInProgress = false;
        formControls.forEach((control, index) => { control.disabled = previousDisabledState[index]; });
        renderSampleCount();
    }
}

async function removeStudentPhoto() {
    if (!selectedStudent || !selectedStudent.has_photo) return;
    if (!window.confirm(`Remove ${selectedStudent.full_name}'s display photo? Face data will stay enrolled.`)) return;
    const target = selectedStudent.id;
    try {
        await apiRequest(`/students/${encodeURIComponent(target)}/photo`, { method: "DELETE" });
        invalidateStudentPhoto(target);
        showToast("Student photo removed. Face data is unchanged.", "success");
        await loadFaceRoster();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function deleteData() {
    const target = studentId();
    if (!target || !window.confirm(t("faceDeleteConfirm"))) return;
    try {
        if (getRole() === "teacher") throw new Error("Only an administrator or the student can remove face data.");
        await apiRequest(getRole() === "admin" ? `/face/${encodeURIComponent(target)}` : "/face/me", { method: "DELETE" });
        clearEnrollmentSamples();
        showToast(t("faceDeleted"), "success");
        await loadStatus();
        if (getRole() === "admin") {
            if (document.getElementById("face-registration-dialog").open) document.getElementById("face-registration-dialog").close();
            await refreshAdminData();
        }
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function refreshStudent() {
    clearEnrollmentSamples();
    if (!studentId()) {
        document.getElementById("face-delete-data").hidden = true;
        document.getElementById("face-registration-status").textContent = t("faceSelectStudentFirst");
        return;
    }
    try {
        await loadStatus();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function stopCamera() {
    window.clearInterval(qualityMonitorTimer);
    qualityMonitorTimer = null;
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
        await waitForVideoReady(document.getElementById("face-registration-video"));
        cameraPanel.setActive(cameraStream);
        document.getElementById("face-capture-guidance").textContent = t("faceCameraHelp");
        startQualityMonitor();
    } catch (error) {
        cameraStream = null;
        cameraPanel.setInactive();
        document.getElementById("face-capture-guidance").textContent = error.message;
        showToast(error.message, "error");
    }
}

const OVERVIEW_THEME_KEY = "overview_theme";
let fdCleanupController = null;
let fdTheme = "dark";

function isDarkFd() {
    return fdTheme !== "light";
}

function updateFdThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkFd();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyFdTheme(theme) {
    fdTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "face-scan") {
        document.body.dataset.overviewTheme = fdTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, fdTheme);
    updateFdThemeIcon();
}

function updateFdBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "face-scan") return;
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "fd-crumb-root";
    const eyebrow = translate("fdEyebrow");
    root.textContent = eyebrow && eyebrow !== "fdEyebrow"
        ? eyebrow.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
        : "Biometric Administration";
    const sep = document.createElement("span");
    sep.className = "fd-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "fd-crumb-current";
    const title = translate("navFaceData");
    current.textContent = title && title !== "navFaceData" ? title : "Face Data";
    pageName.append(root, sep, current);
}

function enhanceFdTopbar(signal) {
    updateFdBreadcrumb();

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
    if (langBtn && langBtn.dataset.fdEnhanced !== "true") {
        langBtn.dataset.fdEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="fd-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="fd-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "face-scan") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyFdTheme(isDarkFd() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateFdThemeIcon();
}

function cleanupFdChrome() {
    fdCleanupController?.abort();
    fdCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.fdEnhanced;
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    fdCleanupController?.abort();
    fdCleanupController = new AbortController();
    const { signal } = fdCleanupController;

    applyFdTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceFdTopbar(signal);
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
    } catch (error) {
        console.error("Language setup failed:", error);
    }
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
    const isTeacher = getRole() === "teacher";
    document.getElementById("face-admin-view").hidden = !isAdmin;
    document.getElementById("face-student-view").hidden = isAdmin;
    renderConsentText();
    document.getElementById("face-student-select").required = false;
    document.getElementById("face-self-label").hidden = isAdmin;
    document.getElementById("face-student-card").hidden = isAdmin;
    document.getElementById("face-student-field").hidden = true;
    document.getElementById("face-start-camera").disabled = true;
    document.getElementById("face-camera-ready").textContent = "● Camera not started";
    document.getElementById("face-registration-form").addEventListener("submit", saveSamples);
    document.getElementById("face-start-camera").addEventListener("click", startCamera);
    document.getElementById("face-capture-sample").addEventListener("click", captureSample);
    document.getElementById("face-delete-data").addEventListener("click", deleteData);
    document.getElementById("face-close-editor").addEventListener("click", () => document.getElementById("face-registration-dialog").close());
    document.getElementById("face-registration-dialog").addEventListener("close", () => {
        stopCamera();
        clearEnrollmentSamples();
    });
    document.getElementById("face-manage-selected").addEventListener("click", openRegistrationEditor);
    document.getElementById("face-register-selected").addEventListener("click", openRegistrationEditor);
    document.getElementById("face-update-photo").addEventListener("click", () => openRegistrationEditor({ photoOnly: true }));
    document.getElementById("face-remove-stored-photo").addEventListener("click", removeStudentPhoto);
    document.getElementById("face-delete-selected").addEventListener("click", () => {
        if (!selectedStudent) return;
        setEditorStudent(selectedStudent);
        deleteData();
    });
    if (isTeacher) {
        document.querySelector("#face-student-view .page-heading h1").textContent = "Student Face Data";
        document.querySelector("#face-student-view .page-heading > p:last-child").textContent = "Register five consented face samples for a student in one of your classes.";
        document.querySelector("#face-student-view .face-student-status-card h2").textContent = "Selected student registration";
        document.getElementById("face-open-self-editor").textContent = "Manage this student's face data";
    }
    document.getElementById("face-open-self-editor").addEventListener("click", openRegistrationEditor);
    document.getElementById("face-retry").addEventListener("click", () => {
        document.getElementById("face-error-state").hidden = true;
        prepareModels().catch((error) => showToast(error.message, "error"));
    });
    document.getElementById("face-consent").addEventListener("change", renderSampleCount);
    document.getElementById("face-photo-consent").addEventListener("change", renderSampleCount);
    document.getElementById("face-student-select").addEventListener("change", refreshStudent);
    document.getElementById("face-roster-filter-form").addEventListener("submit", (event) => {
        event.preventDefault();
        rosterPage = 1;
        loadFaceRoster();
    });
    document.getElementById("face-search").addEventListener("input", () => {
        window.clearTimeout(rosterSearchTimer);
        rosterSearchTimer = window.setTimeout(() => {
            rosterPage = 1;
            loadFaceRoster();
        }, 220);
    });
    ["face-class-filter", "face-account-filter", "face-enrollment-filter"].forEach((id) => {
        document.getElementById(id).addEventListener("change", () => {
            rosterPage = 1;
            loadFaceRoster();
        });
    });
    document.getElementById("face-clear-filters").addEventListener("click", () => {
        document.getElementById("face-roster-filter-form").reset();
        rosterPage = 1;
        loadFaceRoster();
    });
    document.getElementById("face-previous-page").addEventListener("click", () => {
        if (rosterPage <= 1) return;
        rosterPage -= 1;
        loadFaceRoster();
    });
    document.getElementById("face-next-page").addEventListener("click", () => {
        if (rosterPage >= rosterTotalPages) return;
        rosterPage += 1;
        loadFaceRoster();
    });
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "face-scan") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "face-scan") return;
            updateFdBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderConsentText();
        renderSampleCount();
    }, { signal });
    const cleanupFaceScan = () => {
        cleanupFdChrome();
        stopCamera();
        clearEnrollmentSamples();
        cameraPanel.destroy();
    };
    window.addEventListener("pagehide", cleanupFaceScan, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupFaceScan, { once: true });
    renderSampleCount();
    try {
        if (isAdmin) await Promise.all([loadClasses(), loadFaceSummary(), loadFaceRoster()]);
        else if (!isTeacher || studentId()) await loadStatus();
        else document.getElementById("face-self-status").textContent = "Open this page from a class roster to select a student for enrollment.";
    } catch (error) {
        const selfStatus = document.getElementById("face-self-status");
        if (!isAdmin && selfStatus) selfStatus.textContent = error.message;
        if (isAdmin) document.getElementById("face-roster-feedback").textContent = error.message;
        showToast(error.message, "error");
    }
}

init();
