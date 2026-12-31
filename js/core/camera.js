// Select cameras consistently and keep only one live application camera stream.
const savedCameraKey = "attendance_camera_choice";
const virtualCameraTerms = [
    "iriun", "droidcam", "epoccam", "ivcam", "camo", "obs", "virtual", "manycam",
    "snap camera", "xsplit", "nvidia broadcast", "streamlabs", "vcam"
];
const preferredCameraTerms = ["integrated", "built-in", "internal", "webcam", "hd", "facetime", "front"];

let permissionRequested = false;
let activeStream = null;
let cameraStartQueue = Promise.resolve();
let startGeneration = 0;

export function isVirtualCamera(label = "") {
    const normalized = String(label).toLowerCase();
    return virtualCameraTerms.some((term) => normalized.includes(term));
}

export function getLocalCameraPageUrl() {
    if (window.isSecureContext || location.hostname === "localhost") return "";
    const localPage = new URL(location.href);
    localPage.hostname = "localhost";
    return localPage.href;
}

export function getSavedCamera() {
    try {
        const serialized = localStorage.getItem(savedCameraKey);
        if (!serialized) return null;
        const saved = JSON.parse(serialized);
        return saved && typeof saved === "object" ? saved : null;
    } catch (error) {
        console.warn("Saved camera choice could not be read:", error);
        return null;
    }
}

export function saveCameraChoice(device) {
    if (!device) {
        localStorage.removeItem(savedCameraKey);
        return;
    }
    const deviceId = device.deviceId || device.id || "";
    const label = String(device.label || "");
    if (!deviceId && !label) throw new Error("The selected camera has no device ID or label.");
    localStorage.setItem(savedCameraKey, JSON.stringify({ deviceId, label }));
}

function normalizeDevice(device) {
    return {
        deviceId: device.deviceId || device.id || "",
        label: device.label || "",
        kind: device.kind || "videoinput",
        groupId: device.groupId || ""
    };
}

function stopTracks(stream) {
    for (const track of stream?.getTracks() || []) track.stop();
}

function stopActiveStream() {
    stopTracks(activeStream);
    activeStream = null;
}

function supersededCameraError() {
    return new DOMException("Camera start was replaced by a newer request.", "AbortError");
}

async function requestCameraPermission() {
    if (permissionRequested || !navigator.mediaDevices?.getUserMedia) return;
    permissionRequested = true;
    try {
        const probe = await navigator.mediaDevices.getUserMedia({ video: true });
        stopTracks(probe);
    } catch (error) {
        // A denied prompt must not permanently disable later Start/Retry buttons.
        permissionRequested = false;
        // Enumeration is still useful for non-label/device metadata after denial.
    }
}

async function enumerateCameras() {
    if (!navigator.mediaDevices?.enumerateDevices) {
        throw new Error("Camera access requires HTTPS or http://localhost.");
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === "videoinput").map(normalizeDevice);
}

export async function listCameras() {
    try {
        await requestCameraPermission();
    } catch (error) {
        console.warn("Camera permission prompt was not completed:", error);
    }
    const cameras = await enumerateCameras();
    if (!cameras.length) {
        throw new Error("No camera was found. Connect a webcam or allow Camera access in the browser.");
    }
    return cameras;
}

function preferredLabelMatch(device, facingMode) {
    const label = device.label.toLowerCase();
    if (facingMode === "environment" && /\b(back|rear|environment)\b/.test(label)) return true;
    if (facingMode === "user" && /\b(front|user|selfie)\b/.test(label)) return true;
    return false;
}

export function pickBestCamera(cameras, { facingMode = "" } = {}) {
    const devices = (cameras || []).map(normalizeDevice);
    if (!devices.length) return null;

    const saved = getSavedCamera();
    if (saved) {
        const byId = devices.find((device) => saved.deviceId && device.deviceId === saved.deviceId);
        if (byId) return byId;
        const savedLabel = String(saved.label || "").trim().toLowerCase();
        const byLabel = devices.find((device) => savedLabel && device.label.trim().toLowerCase() === savedLabel);
        if (byLabel) return byLabel;
    }

    const realDevices = devices.filter((device) => !isVirtualCamera(device.label));
    if (facingMode) {
        const facingMatch = realDevices.find((device) => preferredLabelMatch(device, facingMode));
        if (facingMatch) return facingMatch;
    }
    const preferred = realDevices.find((device) => preferredCameraTerms.some((term) => device.label.toLowerCase().includes(term)));
    if (preferred) return preferred;
    return realDevices[0] || devices[0];
}

export async function chooseBestCamera(cameras, { facingMode = "", allowFacingProbe = true } = {}) {
    const devices = (cameras || []).map(normalizeDevice);
    if (!devices.length) return null;
    const saved = getSavedCamera();
    if (saved && devices.some((device) =>
        (saved.deviceId && device.deviceId === saved.deviceId)
        || (saved.label && device.label.trim().toLowerCase() === saved.label.trim().toLowerCase())
    )) {
        return pickBestCamera(devices, { facingMode });
    }
    if (allowFacingProbe && facingMode && navigator.mediaDevices?.getUserMedia) {
        let probe = null;
        try {
            probe = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: facingMode } }
            });
            const detectedId = probe.getVideoTracks?.()[0]?.getSettings?.().deviceId;
            const detected = devices.find((device) => device.deviceId === detectedId);
            const hasRealCamera = devices.some((device) => !isVirtualCamera(device.label));
            if (detected && (!isVirtualCamera(detected.label) || !hasRealCamera)) return detected;
        } catch {
            // Use the label-based ranking when facing mode is not supported.
        } finally {
            stopTracks(probe);
        }
    }
    return pickBestCamera(devices, { facingMode });
}

export function onCameraDevicesChanged(callback, getDevices = listCameras) {
    if (!navigator.mediaDevices?.addEventListener) return () => {};
    const handler = async () => {
        try {
            callback(await getDevices());
        } catch (error) {
            console.error("Camera list could not be refreshed:", error);
        }
    };
    navigator.mediaDevices.addEventListener("devicechange", handler);
    return () => navigator.mediaDevices.removeEventListener("devicechange", handler);
}

export async function startCamera({ deviceId = "", facingMode = "" } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires HTTPS or localhost and a supported browser.");
    }
    const generation = ++startGeneration;

    const common = { audio: false };
    const constraints = [];
    if (deviceId) {
        constraints.push(
            { ...common, video: { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 } } },
            { ...common, video: { deviceId: { ideal: deviceId }, width: { ideal: 640 }, height: { ideal: 480 } } },
            { ...common, video: true }
        );
    } else if (facingMode) {
        constraints.push(
            { ...common, video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } } },
            { ...common, video: true }
        );
    } else {
        constraints.push({ ...common, video: true });
    }

    const operation = cameraStartQueue.then(async () => {
        if (generation !== startGeneration) throw supersededCameraError();
        stopActiveStream();
        let lastError = null;
        for (const constraint of constraints) {
            if (generation !== startGeneration) throw supersededCameraError();
            try {
                const stream = await navigator.mediaDevices.getUserMedia(constraint);
                if (generation !== startGeneration) {
                    stopTracks(stream);
                    throw supersededCameraError();
                }
                activeStream = stream;
                return stream;
            } catch (error) {
                if (error.name === "AbortError") throw error;
                lastError = error;
            }
        }
        if (lastError?.name === "NotAllowedError" || lastError?.name === "SecurityError") {
            throw new DOMException(
                "Camera permission was denied. Click the camera/lock icon in the browser address bar, allow Camera, then use Start camera again.",
                "NotAllowedError"
            );
        }
        if (lastError?.name === "NotFoundError" || lastError?.name === "OverconstrainedError") {
            throw new DOMException(
                "No usable camera was found. Connect a webcam, close apps using the camera, and try again.",
                "NotFoundError"
            );
        }
        if (lastError?.name === "NotReadableError" || lastError?.name === "AbortError") {
            throw new DOMException(
                "The camera is busy or unavailable. Close other apps/tabs using it, then try again.",
                "NotReadableError"
            );
        }
        throw lastError || new Error("The selected camera could not be started.");
    });
    cameraStartQueue = operation.catch(() => {});
    return operation;
}

export function getCameraForStream(stream) {
    const track = stream?.getVideoTracks?.()[0];
    if (!track) return null;
    return {
        deviceId: track.getSettings?.().deviceId || "",
        label: track.label || "",
        kind: "videoinput"
    };
}

export function stopCamera(stream = activeStream) {
    startGeneration += 1;
    if (!stream) {
        stopActiveStream();
        return;
    }
    stopTracks(stream);
    if (activeStream === stream) activeStream = null;
}

export function getActiveCameraStream() {
    return activeStream;
}
