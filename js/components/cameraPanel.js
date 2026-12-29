// Shared accessible camera picker for face previews and QR scanners.
import {
    getCameraForStream,
    getSavedCamera,
    getLocalCameraPageUrl,
    isVirtualCamera,
    listCameras,
    onCameraDevicesChanged,
    chooseBestCamera,
    saveCameraChoice
} from "../core/camera.js";
import { translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
}

function normalizeCamera(device) {
    return {
        ...device,
        deviceId: device.deviceId || device.id || "",
        label: device.label || ""
    };
}

export function createCameraPanel({
    container,
    video = null,
    activeNameTarget = null,
    getDevices = listCameras,
    facingMode = "",
    onChange = async () => {}
}) {
    if (!container) throw new Error("A camera picker container is required.");
    let cameras = [];
    let selectedId = "";
    let activeCameraId = "";
    let activeLabel = "";
    let active = false;
    let refreshPromise = null;

    const picker = createElement("div", "camera-picker");
    const selectLabel = createElement("label", "camera-picker-select-label", translate("cameraPickerLabel"));
    const select = createElement("select", "camera-picker-select");
    select.setAttribute("aria-label", translate("cameraPickerLabel"));
    const badge = createElement("span", "camera-virtual-badge", translate("virtualCamera"));
    badge.hidden = true;
    selectLabel.append(select);

    const checks = createElement("div", "camera-picker-options");
    const hideLabel = createElement("label", "camera-picker-checkbox");
    const hideVirtual = document.createElement("input");
    hideVirtual.type = "checkbox";
    hideVirtual.checked = true;
    const hideText = createElement("span", "", translate("hideVirtualCameras"));
    hideLabel.append(hideVirtual, hideText);

    const rememberLabel = createElement("label", "camera-picker-checkbox");
    const remember = document.createElement("input");
    remember.type = "checkbox";
    remember.checked = true;
    const rememberText = createElement("span", "", translate("rememberCameraChoice"));
    rememberLabel.append(remember, rememberText);
    checks.append(hideLabel, rememberLabel);

    const note = createElement("p", "camera-picker-note");
    note.hidden = true;
    const activeName = createElement("p", "camera-active-name", translate("cameraNotStarted"));
    activeName.setAttribute("role", "status");
    activeName.setAttribute("aria-live", "polite");
    activeName.dataset.unset = "true";
    picker.append(selectLabel, badge, checks, note);
    container.replaceChildren(picker);
    if (activeNameTarget) activeNameTarget.append(activeName);
    else if (video) video.insertAdjacentElement("afterend", activeName);
    else picker.append(activeName);

    function currentCamera() {
        return cameras.find((camera) => camera.deviceId === selectedId) || null;
    }

    function showCameraNote(messageKey) {
        note.replaceChildren();
        note.append(document.createTextNode(translate(messageKey)));
        const localPageUrl = messageKey === "cameraSecureContext" ? getLocalCameraPageUrl() : "";
        if (localPageUrl) {
            const link = createElement("a", "camera-localhost-link", translate("openLocalCameraPage"));
            link.href = localPageUrl;
            note.append(document.createTextNode(" "), link);
        }
        note.hidden = false;
    }

    function updateText() {
        selectLabel.firstChild.textContent = translate("cameraPickerLabel");
        select.setAttribute("aria-label", translate("cameraPickerLabel"));
        hideText.textContent = translate("hideVirtualCameras");
        rememberText.textContent = translate("rememberCameraChoice");
        badge.textContent = translate("virtualCamera");
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
            showCameraNote("cameraSecureContext");
        } else if (!cameras.length) {
            showCameraNote("cameraTestEmpty");
        } else if (cameras.every((camera) => isVirtualCamera(camera.label))) {
            showCameraNote("onlyVirtualCamera");
        } else {
            note.replaceChildren();
            note.hidden = true;
        }
        if (active) {
            activeName.textContent = `${translate("activeCamera")}: ${activeLabel}`;
        } else if (activeName.dataset.unset === "true") {
            activeName.textContent = translate("cameraNotStarted");
        }
    }

    function renderOptions() {
        const selected = currentCamera();
        select.replaceChildren(new Option(translate("selectCamera"), ""));
        const shown = hideVirtual.checked
            ? cameras.filter((camera) => !isVirtualCamera(camera.label))
            : cameras;
        for (const camera of shown) {
            const label = camera.label || translate("unnamedCamera");
            const option = new Option(
                isVirtualCamera(camera.label) ? `${label} (${translate("virtualCamera")})` : label,
                camera.deviceId
            );
            select.add(option);
        }
        select.value = selected && shown.some((camera) => camera.deviceId === selected.deviceId)
            ? selected.deviceId
            : "";
        badge.hidden = !selected || hideVirtual.checked || !isVirtualCamera(selected.label);
        updateText();
    }

    function rememberSelection(camera) {
        if (remember.checked && camera) saveCameraChoice(camera);
        else if (!remember.checked) saveCameraChoice(null);
    }

    async function applySelection(camera, { restart = active, fallback = false } = {}) {
        if (!camera) return;
        selectedId = camera.deviceId;
        rememberSelection(camera);
        renderOptions();
        if (fallback) showToast(translate("cameraFallback"), "info");
        if (restart) {
            try {
                await onChange(camera, { restart: true, fallback });
            } catch (error) {
                active = false;
                activeName.textContent = error.message;
                showToast(error.message, "error");
            }
        } else {
            await onChange(camera, { restart: false, fallback });
        }
    }

    async function refresh(nextCameras = null) {
        if (refreshPromise) return refreshPromise;
        refreshPromise = (async () => {
            const previousId = selectedId;
            const saved = getSavedCamera();
            cameras = (nextCameras || await getDevices()).map(normalizeCamera);
            const existing = cameras.find((camera) => camera.deviceId === previousId);
            const best = existing && active
                ? existing
                : await chooseBestCamera(cameras, { facingMode, allowFacingProbe: !active });
            const lostActive = active && activeCameraId && !cameras.some((camera) => camera.deviceId === activeCameraId);
            const lostSelection = Boolean(previousId && !existing);
            const lostSaved = !previousId && saved && !cameras.some((camera) =>
                (saved.deviceId && camera.deviceId === saved.deviceId)
                || (saved.label && camera.label.toLowerCase() === saved.label.toLowerCase())
            );
            if (existing && !lostActive) {
                selectedId = existing.deviceId;
                renderOptions();
            } else if (best) {
                selectedId = best.deviceId;
                renderOptions();
                if (lostActive || lostSelection || lostSaved) {
                    await applySelection(best, { restart: active, fallback: true });
                }
            } else {
                selectedId = "";
                renderOptions();
            }
            return cameras;
        })();
        try {
            return await refreshPromise;
        } finally {
            refreshPromise = null;
        }
    }

    select.addEventListener("change", () => {
        selectedId = select.value;
        const selected = currentCamera();
        if (selected) applySelection(selected, { restart: active });
    });
    hideVirtual.addEventListener("change", renderOptions);
    remember.addEventListener("change", () => {
        if (remember.checked) rememberSelection(currentCamera());
        else saveCameraChoice(null);
    });

    const unsubscribe = onCameraDevicesChanged((nextCameras) => refresh(nextCameras), getDevices);
    const localeHandler = () => renderOptions();
    document.addEventListener("localechange", localeHandler);
    refresh().catch((error) => {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
            showCameraNote("cameraSecureContext");
        } else {
            note.textContent = error.message;
            note.hidden = false;
        }
    });

    return {
        refresh,
        selectedCamera: currentCamera,
        get active() {
            return active;
        },
        setActive(streamOrDevice, actualLabel = "") {
            const actual = streamOrDevice?.getVideoTracks
                ? getCameraForStream(streamOrDevice)
                : normalizeCamera(streamOrDevice || {});
            if (!actual) return;
            const requestedId = selectedId;
            const requestedCamera = cameras.find((camera) => camera.deviceId === requestedId);
            if (actual.deviceId && cameras.some((camera) => camera.deviceId === actual.deviceId)) {
                selectedId = actual.deviceId;
            }
            active = true;
            activeCameraId = actual.deviceId || selectedId;
            const label = actual.label || actualLabel || currentCamera()?.label || translate("unnamedCamera");
            activeLabel = label;
            activeName.dataset.unset = "false";
            if (requestedId && actual.deviceId && requestedId !== actual.deviceId) {
                showToast(translate("cameraFallback"), "info");
            }
            if (remember.checked) saveCameraChoice(requestedCamera || actual);
            const matched = cameras.find((camera) => camera.deviceId === activeCameraId) || actual;
            badge.hidden = hideVirtual.checked || !isVirtualCamera(label);
            if (!badge.hidden) badge.textContent = translate("virtualCamera");
            if (!selectedId && matched.deviceId) selectedId = matched.deviceId;
            renderOptions();
        },
        setInactive() {
            active = false;
            activeCameraId = "";
            activeLabel = "";
            activeName.textContent = translate("cameraNotStarted");
            activeName.dataset.unset = "true";
        },
        destroy() {
            unsubscribe();
            document.removeEventListener("localechange", localeHandler);
        }
    };
}
