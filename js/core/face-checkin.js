// Human based live scan. Camera frames and embeddings remain in browser memory
// until the one check-in request is sent.
import { apiRequest } from "./api.js";
import { API_BASE_URL } from "../config.js";
import { averageEmbeddings, detect, getFaceEngineThresholds, init, isGoodFrame } from "./faceEngine.js";

const endpoint = `${API_BASE_URL}/attendance/check-in/face`;
const FRAME_INTERVAL_MS = 160;
const MIN_REQUEST_GAP_MS = 700;
const REQUIRED_GOOD_FRAMES = 3;
const MAX_SCAN_MS = 15_000;

const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

function hintFor(result) {
    const reasons = result?.reasons || [];
    if (reasons.includes("NO_FACE")) return "Move into the camera view and center your face.";
    if (reasons.includes("MULTIPLE_FACES")) return "Only one person should be in the camera view.";
    if (reasons.includes("TOO_SMALL")) return "Move closer to the camera.";
    if (reasons.includes("BAD_POSE")) return "Face the camera and keep your head straight.";
    if (reasons.includes("LOW_SCORE")) return "Improve the lighting and face the camera.";
    if (reasons.includes("SPOOF_SUSPECTED") || reasons.includes("LIVENESS_FAILED")) {
        const real = Number.isFinite(result?.real) ? result.real.toFixed(2) : "—";
        const live = Number.isFinite(result?.live) ? result.live.toFixed(2) : "—";
        const required = Math.min(getFaceEngineThresholds().realMin, getFaceEngineThresholds().liveMin).toFixed(2);
        return `Live check ${real}/${live} (minimum ${required}). Look at the camera and hold still.`;
    }
    if (result?.error) return result.error;
    return reasons.length ? `Face check: ${reasons.join(", ")}` : "Hold still for the face check.";
}

export async function scanFaceForAttendance({
    session,
    video,
    mode,
    getLocation = async () => ({}),
    onPrompt = () => {},
    onDetection = () => {},
    onStage = () => {},
    shouldContinue = () => true
}) {
    const report = (stage, state, details = "") => {
        console.info("[FACE]", { stage, state: state === true ? "pass" : state === false ? "fail" : "pending", details });
        onStage(stage, state, details);
    };
    report("session", Boolean(session && session.status === "open" && session.methods_enabled?.includes("face")),
        session ? `${session.id} · ${session.status}` : "no session selected");
    if (!session || session.status !== "open" || !session.methods_enabled?.includes("face")) {
        throw new Error("Select an open session with face attendance enabled.");
    }
    if (!video || !video.videoWidth || !video.videoHeight) throw new Error("The camera is not playing yet. Start the camera and try again.");

    const deadline = Date.now() + MAX_SCAN_MS;
    let consecutiveGoodFrames = [];
    let lastRequestAt = 0;
    let lastResult = null;
    const rejectedReasons = new Map();
    report("video", true, `${video.videoWidth}x${video.videoHeight}`);
    onPrompt("Center one face in the camera. Hold still while the live check runs.");

    while (Date.now() < deadline) {
        if (!shouldContinue()) throw Object.assign(new Error("Face scan stopped."), { code: "SCAN_STOPPED" });
        if (!video.srcObject || !video.videoWidth || !video.videoHeight) {
            await sleep(FRAME_INTERVAL_MS);
            continue;
        }
        const result = await detect(video);
        lastResult = result;
        onDetection(result);
        const box = result.box;
        const reasons = Array.isArray(result.reasons) ? result.reasons : [];
        for (const reason of reasons) rejectedReasons.set(reason, (rejectedReasons.get(reason) || 0) + 1);
        const rotation = result.rotation
            ? ` · pose ${[result.rotation.yaw, result.rotation.pitch, result.rotation.roll].map((value) => Number.isFinite(value) ? `${Math.round(value)}°` : "?").join("/")}`
            : "";
        const livenessSummary = ` · real/live ${result.real == null ? "?" : Number(result.real).toFixed(2)}/${result.live == null ? "?" : Number(result.live).toFixed(2)}`;
        report("detection", result.faceCount > 0,
            `${result.faceCount} prominent face${result.faceCount === 1 ? "" : "s"} · score ${Number(result.faceScore || 0).toFixed(3)} · box ${box ? `${Math.round(box.width)}x${Math.round(box.height)}` : "unavailable"}${rotation}${livenessSummary}${reasons.length ? ` · ${reasons.join(", ")}` : ""}`);
        if (isGoodFrame(result)) consecutiveGoodFrames.push(result);
        else consecutiveGoodFrames = [];
        if (consecutiveGoodFrames.length > REQUIRED_GOOD_FRAMES) consecutiveGoodFrames.shift();
        const goodFrames = consecutiveGoodFrames;
        if (isGoodFrame(result)) {
            onPrompt(`Live face verified (${goodFrames.length}/${REQUIRED_GOOD_FRAMES} recent checks). Hold still.`);
        } else {
            onPrompt(`${hintFor(result)} ${goodFrames.length}/${REQUIRED_GOOD_FRAMES} recent checks passed.`);
        }
        if (goodFrames.length < REQUIRED_GOOD_FRAMES) {
            await sleep(FRAME_INTERVAL_MS);
            continue;
        }

        const waitForRateLimit = MIN_REQUEST_GAP_MS - (Date.now() - lastRequestAt);
        if (waitForRateLimit > 0) await sleep(waitForRateLimit);
        if (!shouldContinue()) throw Object.assign(new Error("Face scan stopped."), { code: "SCAN_STOPPED" });
        lastRequestAt = Date.now();
        const embedding = averageEmbeddings(goodFrames.map((frame) => Array.from(frame.embedding)));
        const liveness = {
            real: Math.min(...goodFrames.map((frame) => Number(frame.real))),
            live: Math.min(...goodFrames.map((frame) => Number(frame.live)))
        };
        if (embedding.some((value) => !Number.isFinite(value))) throw new Error("The face model returned an invalid embedding.");
        const location = session.require_geofence ? await getLocation(session) : {};
        const requestBody = {
            session_id: session.id,
            embedding: Array.from(embedding),
            model: "human-faceres",
            liveness,
            mode: mode === "self" ? "self" : "class",
            ...(location || {})
        };
        const serialized = JSON.stringify(requestBody);
        const roundTrip = JSON.parse(serialized);
        const validPayload = Array.isArray(roundTrip.embedding) && roundTrip.embedding.length === embedding.length &&
            roundTrip.embedding.every(Number.isFinite);
        report("descriptor", validPayload, `embedding length ${embedding.length} · all finite ${validPayload}`);
        report("payload", validPayload, `plain array after JSON round trip · session_id ${roundTrip.session_id}`);
        if (!validPayload) throw new Error("The face embedding could not be serialized as a finite number array.");

        report("request", null, `POST ${endpoint}`);
        try {
            const response = await apiRequest("/attendance/check-in/face", {
                method: "POST",
                body: serialized,
                onResponse: ({ status, url, payload }) => report("request", status >= 200 && status < 300,
                    `HTTP ${status} · ${url || endpoint} · ${JSON.stringify(payload)}`)
            });
            const payload = response.data;
            report("result", true,
                `${payload.student?.full_name || "Student"} · ${payload.status} · score ${Number(payload.score || 0).toFixed(3)}${payload.alreadyCheckedIn ? " · already checked in" : " · saved"}`);
            return payload;
        } catch (error) {
            report("request", false, `HTTP ${error.status || "network error"} · ${error.code || "ERROR"} · ${error.message}`);
            report("result", false, `${error.code || "REQUEST_FAILED"} · ${error.message}`);
            throw error;
        }
    }
    const mostCommonReason = [...rejectedReasons.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
    const lastReason = lastResult?.reasons?.length ? lastResult.reasons.join(", ") : "no face result";
    const hint = mostCommonReason ? hintFor({ reasons: [mostCommonReason] }) : "Center one face in the camera and improve the lighting.";
    const error = new Error(`Face checks did not pass in 15 seconds. ${hint} Last check: ${lastReason}.`);
    error.code = "FACE_NOT_DETECTED";
    report("result", false, `${error.code} · ${error.message}`);
    throw error;
}

export async function loadHumanFaceModels(onProgress) {
    return init({ onProgress });
}
