// Use camera frames only in memory; no image frame is uploaded or persisted.
import { translate } from "./i18n.js";
import { startCamera, stopCamera } from "./camera.js";

const modelNames = [
    ["tinyFaceDetector", "Face detection"],
    ["faceLandmark68Net", "Face landmarks"],
    ["faceRecognitionNet", "Face descriptor"]
];

export async function loadFaceModels(onProgress = () => {}) {
    const faceapi = window.faceapi;
    if (!faceapi) throw new Error(translate("faceLibraryUnavailable"));
    for (let index = 0; index < modelNames.length; index += 1) {
        const [modelName, label] = modelNames[index];
        onProgress(index, modelNames.length, label);
        await faceapi.nets[modelName].loadFromUri(new URL("../../models/", import.meta.url).href);
    }
    onProgress(modelNames.length, modelNames.length, "Ready");
    return faceapi;
}

export async function startFaceCamera(video, { deviceId = "", facingMode = "user" } = {}) {
    let stream;
    try {
        stream = await startCamera({ deviceId, facingMode });
    } catch (error) {
        video.srcObject = null;
        throw error;
    }
    try {
        video.srcObject = stream;
        await video.play();
        return stream;
    } catch (error) {
        stopCamera(stream);
        video.srcObject = null;
        throw error;
    }
}

export async function waitForVideoReady(video, timeoutMs = 8000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) return;
        await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    throw new Error("The camera is active but no video frames are available. Check camera permissions and try again.");
}

export function stopFaceCamera(video, stream) {
    stopCamera(stream);
    if (video) video.srcObject = null;
}

async function detectFaces(video) {
    const faceapi = window.faceapi;
    return faceapi
        .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 }))
        .withFaceLandmarks()
        .withFaceDescriptors();
}

export async function captureFaceDescriptor(video, onDetection = () => {}) {
    const detections = await detectFaces(video);
    onDetection({
        count: detections.length,
        score: detections[0]?.detection?.score ?? null
    });
    if (detections.length !== 1) {
        throw new Error(translate(detections.length === 0 ? "faceNoFace" : "faceMultipleFaces"));
    }
    return Array.from(detections[0].descriptor);
}

function average(points) {
    return points.reduce((sum, point) => sum + point.x, 0) / points.length;
}

function eyeAspectRatio(points) {
    const distance = (left, right) => Math.hypot(points[left].x - points[right].x, points[left].y - points[right].y);
    const horizontal = distance(0, 3);
    if (!horizontal) return 1;
    return (distance(1, 5) + distance(2, 4)) / (2 * horizontal);
}

function averageEyeAspect(landmarks) {
    return (eyeAspectRatio(landmarks.getLeftEye()) + eyeAspectRatio(landmarks.getRightEye())) / 2;
}

function normalizedNosePosition(landmarks) {
    const leftEye = average(landmarks.getLeftEye());
    const rightEye = average(landmarks.getRightEye());
    const nose = landmarks.getNose()[3].x;
    return (nose - leftEye) / (rightEye - leftEye);
}

function challengeLabel(challenge) {
    return translate(challenge === "blink" ? "faceBlinkInstruction"
        : challenge === "turn_left" ? "faceTurnLeftInstruction"
            : "faceTurnRightInstruction");
}

export async function verifyFaceLiveness(video, onPrompt = () => {}, timeoutMs = 15_000, onDetection = () => {}) {
    // Blink/head-turn checks deter casual replay attempts; they are not robust anti-spoofing.
    const challenge = ["blink", "turn_left", "turn_right"][Math.floor(Math.random() * 3)];
    onPrompt(challengeLabel(challenge));
    const startedAt = Date.now();
    let baselineNose = null;
    let sawBlink = false;
    let blinkClosedFrames = 0;

    while (Date.now() - startedAt < timeoutMs) {
        const detections = await detectFaces(video);
        onDetection({
            count: detections.length,
            score: detections[0]?.detection?.score ?? null
        });
        if (detections.length > 1) {
            throw new Error(translate("faceMultipleFaces"));
        }
        if (detections.length === 1) {
            const landmarks = detections[0].landmarks;
            if (challenge === "blink") {
                const ratio = averageEyeAspect(landmarks);
                if (ratio < 0.18) {
                    blinkClosedFrames += 1;
                    if (blinkClosedFrames >= 2) sawBlink = true;
                } else if (sawBlink && ratio > 0.23) {
                    return challenge;
                }
            } else {
                const nose = normalizedNosePosition(landmarks);
                if (baselineNose === null) baselineNose = nose;
                const delta = nose - baselineNose;
                const movedCorrectly = challenge === "turn_left" ? delta > 0.11 : delta < -0.11;
                const returnedToCenter = Math.abs(delta) < 0.045;
                if (movedCorrectly) onPrompt(translate("faceFaceForward"));
                if (movedCorrectly && returnedToCenter) return challenge;
            }
        } else {
            onPrompt(`${challengeLabel(challenge)} ${translate("faceKeepOneFace")}`);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 180));
    }
    throw new Error(translate("faceLivenessFailed"));
}
