import { selectPrimaryFace } from "./face-target.mjs";

const HUMAN_IIFE_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/dist/human.js";
const HUMAN_IIFE_TIMEOUT_MS = 20_000;
const MODEL_LOAD_PROGRESS_INTERVAL_MS = 150;

const MODEL_BASE_PATH = new URL("../../models/human/", import.meta.url).href;
const WASM_BASE_PATH = new URL("../../models/human/wasm/", import.meta.url).href;

const DEFAULT_THRESHOLDS = Object.freeze({
    faceScoreMin: 0.6,
    faceWidthMin: 120,
    maxYawDegrees: 25,
    maxPitchDegrees: 25,
    maxRollDegrees: 25,
    realMin: 0.6,
    liveMin: 0.6
});

const HUMAN_CONFIG = Object.freeze({
    modelBasePath: MODEL_BASE_PATH,
    wasmPath: WASM_BASE_PATH,
    wasmPlatformFetch: true,
    cacheModels: true,
    debug: false,
    face: {
        enabled: true,
        detector: {
            enabled: true,
            modelPath: "blazeface.json",
            rotation: true,
            // Keep a second detection so a multi-face frame can be rejected.
            // Only exactly one face is ever returned as an acceptable sample.
            maxDetected: 2,
            minConfidence: 0.2,
            skipFrames: 0,
            skipTime: 0
        },
        mesh: { enabled: true, modelPath: "facemesh.json", keepInvalid: false },
        attention: { enabled: false },
        iris: { enabled: false },
        description: {
            enabled: true,
            modelPath: "faceres.json",
            minConfidence: 0.1,
            skipFrames: 0,
            skipTime: 0
        },
        emotion: { enabled: false },
        gear: { enabled: false },
        antispoof: {
            enabled: true,
            modelPath: "antispoof.json",
            skipFrames: 0,
            skipTime: 0
        },
        liveness: {
            enabled: true,
            modelPath: "liveness.json",
            skipFrames: 0,
            skipTime: 0
        }
    },
    body: { enabled: false },
    hand: { enabled: false },
    object: { enabled: false },
    segmentation: { enabled: false },
    gesture: { enabled: false }
});

let humanInstance = null;
let activeBackend = null;
let humanScriptPromise = null;
let initializationPromise = null;
let thresholds = { ...DEFAULT_THRESHOLDS };
const progressSubscribers = new Set();

function logFace(level, message, details) {
    const logger = console[level] || console.info;
    if (details === undefined) logger.call(console, `[FACE] ${message}`);
    else logger.call(console, `[FACE] ${message}`, details);
}

function emitProgress(progress) {
    for (const callback of progressSubscribers) {
        try {
            callback(progress);
        } catch (error) {
            logFace("warn", "progress callback failed", error instanceof Error ? error.message : String(error));
        }
    }
}

function loadHumanIife() {
    if (window.Human?.Human) return Promise.resolve(window.Human);
    if (humanScriptPromise) return humanScriptPromise;

    humanScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const timeout = window.setTimeout(() => {
            script.remove();
            reject(new Error(`Timed out loading Human from ${HUMAN_IIFE_URL}`));
        }, HUMAN_IIFE_TIMEOUT_MS);

        script.src = HUMAN_IIFE_URL;
        script.async = true;
        script.crossOrigin = "anonymous";
        script.onload = () => {
            window.clearTimeout(timeout);
            if (window.Human?.Human) resolve(window.Human);
            else reject(new Error("The Human script loaded, but window.Human.Human was not found."));
        };
        script.onerror = () => {
            window.clearTimeout(timeout);
            reject(new Error(`Could not load the Human library from ${HUMAN_IIFE_URL}. Check the internet connection or CDN access.`));
        };
        document.head.append(script);
    }).catch((error) => {
        humanScriptPromise = null;
        throw error;
    });

    return humanScriptPromise;
}

function normalizePercentage(stats) {
    if (stats?.percentageLoaded == null) return null;
    const raw = Number(stats?.percentageLoaded);
    if (!Number.isFinite(raw)) return null;
    const percentage = raw >= 0 && raw <= 1 ? raw * 100 : raw;
    return Math.max(0, Math.min(100, Math.round(percentage)));
}

function getModelProgress(human, backend) {
    let stats = null;
    try {
        stats = human.models?.stats?.() ?? null;
    } catch {
        // Keep the loading message useful even if this Human build has no live stats yet.
    }
    const loaded = Number(stats?.numLoadedModels);
    const percentage = normalizePercentage(stats);
    return {
        stage: "models",
        percentage,
        loadedModels: Number.isFinite(loaded) ? loaded : null,
        backend,
        message: Number.isFinite(loaded)
            ? `Loading face models (${loaded} model${loaded === 1 ? "" : "s"} started)`
            : "Loading face models…"
    };
}

async function loadHumanOnBackend(HumanApi, backend) {
    const human = new HumanApi.Human({ ...HUMAN_CONFIG, backend });
    emitProgress({ stage: "models", percentage: 0, backend, message: `Preparing ${backend} face recognition` });

    const timer = window.setInterval(() => emitProgress(getModelProgress(human, backend)), MODEL_LOAD_PROGRESS_INTERVAL_MS);
    try {
        await human.load();
        emitProgress({ stage: "ready", percentage: 100, backend, message: `Face recognition ready (${backend})` });
        return human;
    } finally {
        window.clearInterval(timer);
    }
}

async function createHumanWithFallback() {
    const HumanApi = await loadHumanIife();
    emitProgress({ stage: "library", percentage: 0, message: "Human library loaded; preparing models" });

    try {
        const human = await loadHumanOnBackend(HumanApi, "webgl");
        activeBackend = "webgl";
        return human;
    } catch (webglError) {
        const webglMessage = webglError instanceof Error ? webglError.message : String(webglError);
        logFace("warn", `WebGL initialization failed; trying WASM fallback: ${webglMessage}`);
        emitProgress({ stage: "fallback", percentage: 0, backend: "wasm", message: "WebGL unavailable; trying WASM" });

        try {
            const human = await loadHumanOnBackend(HumanApi, "wasm");
            activeBackend = "wasm";
            return human;
        } catch (wasmError) {
            const wasmMessage = wasmError instanceof Error ? wasmError.message : String(wasmError);
            throw new Error(
                `Human could not start. WebGL failed: ${webglMessage}. WASM fallback failed: ${wasmMessage}. ` +
                `Check that the face model files and the three WASM files are present under frontend/models/human/.`
            );
        }
    }
}

function applyThresholds(nextThresholds) {
    if (nextThresholds === undefined) return;
    if (!nextThresholds || typeof nextThresholds !== "object" || Array.isArray(nextThresholds)) {
        throw new TypeError("Face quality thresholds must be an object.");
    }
    const candidate = { ...thresholds, ...nextThresholds };
    for (const [key, value] of Object.entries(candidate)) {
        if (!Number.isFinite(value) || value < 0) {
            throw new TypeError(`Face quality threshold ${key} must be a finite non-negative number.`);
        }
    }
    thresholds = candidate;
}

/**
 * Load the pinned Human IIFE and its local models once. onProgress receives
 * { stage, percentage, loadedModels, backend, message } while model loading.
 */
export async function init({ onProgress, limits } = {}) {
    applyThresholds(limits);
    if (typeof onProgress === "function") {
        progressSubscribers.add(onProgress);
        emitProgress(humanInstance
            ? { stage: "ready", percentage: 100, backend: activeBackend, message: `Face recognition ready (${activeBackend})` }
            : { stage: "starting", percentage: 0, message: "Starting face recognition" });
    }

    if (!humanInstance && !initializationPromise) {
        initializationPromise = createHumanWithFallback()
            .then((human) => {
                humanInstance = human;
                logFace("info", `Human models loaded with ${activeBackend}.`);
                return humanInstance;
            })
            .catch((error) => {
                initializationPromise = null;
                emitProgress({ stage: "error", percentage: 0, message: error instanceof Error ? error.message : String(error) });
                throw error;
            });
    }

    try {
        return humanInstance || await initializationPromise;
    } finally {
        if (typeof onProgress === "function") progressSubscribers.delete(onProgress);
    }
}

function radiansToDegrees(radians) {
    return Number.isFinite(radians) ? radians * (180 / Math.PI) : null;
}

function makeResult({ ok = false, reasons = [], embedding = [], faceScore = 0, box = null, rotation = null, real = null, live = null, faceCount = 0, error = null } = {}) {
    return {
        ok,
        reasons,
        embedding: Array.from(embedding),
        faceScore,
        box,
        rotation,
        real,
        live,
        faceCount,
        ...(error ? { error } : {})
    };
}

/** Detect a single acceptable face from a ready video or image-like input. */
export async function detect(video, options = {}) {
    applyThresholds(options?.limits);
    if (!video || ("videoWidth" in video && (!video.videoWidth || !video.videoHeight))) {
        return makeResult({ reasons: ["VIDEO_NOT_READY"], error: "Video has no decoded frames yet." });
    }

    try {
        const human = await init();
        const result = await human.detect(video);
        const faces = Array.isArray(result?.face) ? result.face : [];
        if (faces.length === 0) return makeResult({ reasons: ["NO_FACE"] });

        const candidates = faces.map((face) => {
            const coords = Array.isArray(face.box) ? face.box : [];
            const box = coords.length >= 4
                ? { x: Number(coords[0]), y: Number(coords[1]), width: Number(coords[2]), height: Number(coords[3]) }
                : null;
            return { face, box, score: Number.isFinite(face.score) ? face.score : 0 };
        }).filter((candidate) => candidate.box && Number.isFinite(candidate.box.width) && Number.isFinite(candidate.box.height))
            .sort((left, right) => (right.box.width * right.box.height) - (left.box.width * left.box.height));

        if (candidates.length === 0) return makeResult({ reasons: ["NO_FACE"] });
        const frameWidth = Number(video.videoWidth || video.naturalWidth || video.width);
        const frameHeight = Number(video.videoHeight || video.naturalHeight || video.height);
        const wrappedCandidates = candidates.map((candidate) => ({
            candidate,
            detection: { box: candidate.box }
        }));
        const primaryCandidates = selectPrimaryFace(wrappedCandidates, frameWidth, frameHeight)
            .map((candidate) => candidate.candidate);
        if (primaryCandidates.length > 1) {
            const primary = primaryCandidates[0];
            return makeResult({
                reasons: ["MULTIPLE_FACES"],
                faceScore: primary.score,
                box: primary.box,
                faceCount: primaryCandidates.length
            });
        }
        if (primaryCandidates.length === 0) {
            const candidate = candidates[0];
            const reason = candidate.box.width < Math.max(thresholds.faceWidthMin, frameWidth * 0.11)
                ? "TOO_SMALL"
                : "NO_FACE";
            return makeResult({ reasons: [reason], faceScore: candidate.score, box: candidate.box });
        }

        const { face, box } = primaryCandidates[0];
        const angle = face.rotation?.angle;
        const rotation = angle
            ? {
                yaw: radiansToDegrees(angle.yaw),
                pitch: radiansToDegrees(angle.pitch),
                roll: radiansToDegrees(angle.roll)
            }
            : null;
        const faceScore = primaryCandidates[0].score;
        const real = Number.isFinite(face.real) ? face.real : null;
        const live = Number.isFinite(face.live) ? face.live : null;
        const reasons = [];

        if (faceScore < thresholds.faceScoreMin) reasons.push("LOW_SCORE");
        if (!box || !Number.isFinite(box.width) || box.width < thresholds.faceWidthMin) reasons.push("TOO_SMALL");
        if (!rotation || [rotation.yaw, rotation.pitch, rotation.roll].some((value) => !Number.isFinite(value)) ||
            Math.abs(rotation.yaw) > thresholds.maxYawDegrees ||
            Math.abs(rotation.pitch) > thresholds.maxPitchDegrees ||
            Math.abs(rotation.roll) > thresholds.maxRollDegrees) {
            reasons.push("BAD_POSE");
        }
        if (options.requireLiveness !== false) {
            if (real === null) reasons.push("REAL_SCORE_MISSING");
            else if (real < thresholds.realMin) reasons.push("SPOOF_SUSPECTED");
            if (live === null) reasons.push("LIVE_SCORE_MISSING");
            else if (live < thresholds.liveMin) reasons.push("LIVENESS_FAILED");
        }

        const rawEmbedding = face.embedding == null ? [] : Array.from(face.embedding);
        const embeddingValid = rawEmbedding.length > 0 && rawEmbedding.every(Number.isFinite);
        if (!rawEmbedding.length) reasons.push("EMBEDDING_MISSING");
        else if (!embeddingValid) reasons.push("INVALID_EMBEDDING");

        return makeResult({
            ok: reasons.length === 0,
            reasons,
            embedding: embeddingValid ? rawEmbedding : [],
            faceScore,
            box,
            rotation,
            real,
            live,
            faceCount: faces.length
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logFace("error", `detection failed: ${message}`);
        return makeResult({ reasons: ["DETECTION_ERROR"], error: message });
    }
}

/** Average equal-length finite embeddings and L2-normalize the result. */
export function averageEmbeddings(list) {
    if (!Array.isArray(list) || list.length === 0) {
        throw new TypeError("At least one embedding array is required.");
    }
    const dimension = Array.isArray(list[0]) ? list[0].length : 0;
    if (dimension === 0 || list.some((embedding) =>
        !Array.isArray(embedding) || embedding.length !== dimension || !embedding.every(Number.isFinite))) {
        throw new TypeError("Every embedding must be a non-empty finite array with the same length.");
    }

    const mean = Array.from({ length: dimension }, (_, index) =>
        list.reduce((sum, embedding) => sum + embedding[index], 0) / list.length);
    const norm = Math.hypot(...mean);
    if (!Number.isFinite(norm) || norm === 0) throw new TypeError("The averaged embedding cannot be normalized.");
    return Array.from(mean, (value) => value / norm);
}

export function isGoodFrame(result) {
    return Boolean(result?.ok === true && Array.isArray(result.embedding) && result.embedding.length > 0 &&
        result.embedding.every(Number.isFinite) && Array.isArray(result.reasons) && result.reasons.length === 0);
}

export function getFaceEngineThresholds() {
    return { ...thresholds };
}

export function setFaceEngineThresholds(nextThresholds) {
    applyThresholds(nextThresholds);
    return getFaceEngineThresholds();
}
