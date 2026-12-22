import { apiRequest } from "./api.js";
import { API_BASE_URL } from "../config.js";
import { captureFaceDescriptor, verifyFaceLiveness, waitForVideoReady } from "./face-camera.js";

const endpoint = `${API_BASE_URL}/attendance/check-in/face`;

export async function scanFaceForAttendance({
    session,
    video,
    mode,
    getLocation = async () => ({}),
    onPrompt = () => {},
    onStage = () => {}
}) {
    onStage("session", Boolean(session && session.status === "open" && session.methods_enabled?.includes("face")),
        session ? `${session.id} · ${session.status}` : "no session selected");
    if (!session) throw new Error("Select an open face-enabled session first.");
    if (session.status !== "open" || !session.methods_enabled?.includes("face")) {
        throw new Error("The selected session is not open for face check-in.");
    }

    try {
        await waitForVideoReady(video);
    } catch (error) {
        onStage("video", false, error.message);
        throw error;
    }
    onStage("video", true, `${video.videoWidth}x${video.videoHeight}`);
    const reportDetection = ({ count, score }) => {
        onStage("detection", count === 1, `${count} face${count === 1 ? "" : "s"}${score === null ? "" : ` · score ${score.toFixed(3)}`}`);
    };
    await verifyFaceLiveness(video, onPrompt, 15_000, reportDetection);
    let descriptor;
    try {
        descriptor = await captureFaceDescriptor(video, reportDetection);
    } catch (error) {
        onStage("descriptor", false, error.message);
        throw error;
    }
    const descriptorArray = Array.from(descriptor);
    onStage("descriptor", descriptorArray.length === 128, `length ${descriptorArray.length}`);
    if (descriptorArray.length !== 128) {
        throw new Error(`The face model returned ${descriptorArray.length} values; expected 128.`);
    }

    const location = await getLocation(session);
    const requestBody = {
        session_id: session.id,
        descriptor: descriptorArray,
        liveness_passed: true,
        mode,
        ...(location || {})
    };
    onStage("request", null, `POST ${endpoint}`);
    try {
        const response = await apiRequest("/attendance/check-in/face", {
            method: "POST",
            body: JSON.stringify(requestBody),
            onResponse: ({ status, url, payload }) => {
                onStage("request", status >= 200 && status < 300,
                    `HTTP ${status} · ${url || endpoint} · ${JSON.stringify(payload)}`);
            }
        });
        const result = response.data;
        const studentName = result.student?.full_name || "student";
        onStage("result", true,
            `${studentName} · ${result.status} · ${result.distance?.toFixed?.(3) ?? "distance unavailable"} · ${result.alreadyCheckedIn ? "already checked in" : "saved"}`);
        return result;
    } catch (error) {
        onStage("request", false,
            `HTTP ${error.status || "network error"} · ${JSON.stringify(error.body || { code: error.code, message: error.message })}`);
        onStage("result", false, `${error.code || "REQUEST_FAILED"} · ${error.message}`);
        throw error;
    }
}
