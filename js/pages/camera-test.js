// Show camera diagnostics and preview a selected device without recording frames.
import { chooseBestCamera, getCameraForStream, getLocalCameraPageUrl, listCameras, onCameraDevicesChanged, startCamera, stopCamera, isVirtualCamera } from "../core/camera.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let cameras = [];
let autoChoice = null;
let currentStream = null;
let unsubscribe = () => {};
let loading = false;

const byId = (id) => document.getElementById(id);
const t = (key) => translate(key);

function node(tag, text = "") {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
}

function setError(error) {
    byId("camera-test-error").hidden = false;
    const message = byId("camera-test-error-message");
    const localPageUrl = getLocalCameraPageUrl();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        message.replaceChildren(document.createTextNode(t("cameraSecureContext")));
        if (localPageUrl) {
            const link = node("a", t("openLocalCameraPage"));
            link.href = localPageUrl;
            link.className = "camera-localhost-link";
            message.append(document.createTextNode(" "), link);
        }
    } else {
        message.textContent = error.message;
    }
    byId("camera-test-status").textContent = "";
    byId("camera-test-table-wrap").hidden = true;
    byId("camera-test-empty").hidden = true;
}

function renderCameras() {
    const target = byId("camera-test-list");
    target.replaceChildren();
    for (const camera of cameras) {
        const row = node("tr");
        const label = camera.label || t("unnamedCamera");
        const isAutoChoice = camera.deviceId === autoChoice?.deviceId;
        const actions = node("td");
        const button = node("button", t("testThisCamera"));
        button.type = "button";
        button.className = "button button-secondary button-small";
        button.addEventListener("click", () => previewCamera(camera));
        actions.append(button);
        row.append(
            node("td", label),
            node("td", camera.deviceId.slice(0, 8)),
            node("td", t(isVirtualCamera(label) ? "yes" : "no")),
            node("td", t(isAutoChoice ? "yes" : "no")),
            actions
        );
        target.append(row);
    }
    byId("camera-test-error").hidden = true;
    byId("camera-test-empty").hidden = cameras.length > 0;
    byId("camera-test-table-wrap").hidden = cameras.length === 0;
}

async function loadCameras(nextCameras = null) {
    if (loading) return;
    loading = true;
    byId("camera-test-error").hidden = true;
    byId("camera-test-empty").hidden = true;
    byId("camera-test-status").textContent = t("cameraTestLoading");
    try {
        cameras = nextCameras || await listCameras();
        autoChoice = await chooseBestCamera(cameras, { allowFacingProbe: !currentStream });
        renderCameras();
        byId("camera-test-status").textContent = cameras.length
            ? `${cameras.length} ${t("camerasFound")}`
            : t("cameraTestEmpty");

        const active = getCameraForStream(currentStream);
        if (active && !cameras.some((camera) => camera.deviceId === active.deviceId)) {
            stopPreview();
            showToast(t("cameraFallback"), "info");
            if (autoChoice) await previewCamera(autoChoice);
        }
    } catch (error) {
        setError(error);
    } finally {
        loading = false;
    }
}

async function previewCamera(camera) {
    const video = byId("camera-test-video");
    try {
        currentStream = await startCamera({ deviceId: camera.deviceId });
        video.srcObject = currentStream;
        await video.play();
        const active = getCameraForStream(currentStream);
        byId("camera-test-active").textContent = `${t("activeCamera")}: ${active?.label || camera.label || t("unnamedCamera")}`;
    } catch (error) {
        currentStream = null;
        video.srcObject = null;
        byId("camera-test-active").textContent = error.message;
        showToast(error.message, "error");
    }
}

function stopPreview() {
    stopCamera(currentStream);
    currentStream = null;
    byId("camera-test-video").srcObject = null;
    byId("camera-test-active").textContent = t("cameraNotStarted");
}

function reportText() {
    const lines = [
        "Attendance Tracker camera report",
        `Automatic choice: ${autoChoice?.label || "none"}`,
        ...cameras.map((camera) => [
            `Label: ${camera.label || "unnamed"}`,
            `Device ID: ${camera.deviceId.slice(0, 8)}`,
            `Virtual: ${isVirtualCamera(camera.label) ? "yes" : "no"}`,
            `Automatic choice: ${camera.deviceId === autoChoice?.deviceId ? "yes" : "no"}`
        ].join(" | "))
    ];
    return lines.join("\n");
}

async function copyReport() {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(reportText());
        } else {
            const copyTarget = node("textarea", reportText());
            copyTarget.setAttribute("readonly", "");
            copyTarget.style.position = "fixed";
            copyTarget.style.opacity = "0";
            document.body.append(copyTarget);
            copyTarget.select();
            const copied = document.execCommand("copy");
            copyTarget.remove();
            if (!copied) throw new Error(t("copyFailed"));
        }
        showToast(t("cameraReportCopied"), "success");
    } catch (error) {
        showToast(error.message || t("copyFailed"), "error");
    }
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    byId("camera-test-refresh").addEventListener("click", () => loadCameras());
    byId("camera-test-retry").addEventListener("click", () => loadCameras());
    byId("camera-copy-report").addEventListener("click", copyReport);
    unsubscribe = onCameraDevicesChanged((nextCameras) => loadCameras(nextCameras));
    document.addEventListener("localechange", renderCameras);
    const cleanupCameraTest = () => {
        stopPreview();
        unsubscribe();
    };
    window.addEventListener("pagehide", cleanupCameraTest, { once: true });
    window.addEventListener("attendance:pagewillchange", cleanupCameraTest, { once: true });
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await loadCameras();
    } catch (error) {
        setError(error);
    }
}

init();
