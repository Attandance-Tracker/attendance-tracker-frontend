import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { detect, init as initFaceEngine } from "../core/faceEngine.js";

const byId = (id) => document.getElementById(id);
const testSamples = [];
let students = [];
let currentSettings = null;
let calibration = null;
let engineReady = false;

function clearResults() {
    calibration = null;
    byId("calibration-results").hidden = true;
    byId("calibration-save").disabled = true;
}

function renderSamples() {
    const body = byId("calibration-samples");
    body.replaceChildren();
    if (!testSamples.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 3;
        cell.textContent = "No test photos added.";
        row.append(cell);
        body.append(row);
    }
    testSamples.forEach((sample, index) => {
        const row = document.createElement("tr");
        const student = document.createElement("td");
        student.textContent = sample.studentName;
        const photo = document.createElement("td");
        photo.textContent = sample.fileName;
        const action = document.createElement("td");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button button-quiet button-small";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => {
            testSamples.splice(index, 1);
            clearResults();
            renderSamples();
        });
        action.append(remove);
        row.append(student, photo, action);
        body.append(row);
    });
    const distinctPeople = new Set(testSamples.map((sample) => sample.studentId)).size;
    byId("calibration-sample-status").textContent = `${testSamples.length} photo${testSamples.length === 1 ? "" : "s"} added for ${distinctPeople} enrolled student${distinctPeople === 1 ? "" : "s"}. Add photos for at least two different students.`;
    byId("calibration-run").disabled = testSamples.length < 2 || distinctPeople < 2;
    byId("calibration-clear").disabled = testSamples.length === 0;
}

async function loadClasses() {
    const response = await apiRequest("/classes?page=1&limit=500");
    const classes = response.data?.items || [];
    const select = byId("calibration-class");
    select.replaceChildren(new Option("Choose a class…", ""));
    for (const item of classes) select.add(new Option(item.name || `Class ${item.id}`, String(item.id)));
}

async function loadStudents() {
    const classId = byId("calibration-class").value;
    const select = byId("calibration-student");
    select.replaceChildren(new Option("Choose an enrolled student…", ""));
    students = [];
    testSamples.splice(0, testSamples.length);
    clearResults();
    renderSamples();
    select.disabled = true;
    byId("calibration-add-photo").disabled = true;
    if (!classId) return;
    const response = await apiRequest(`/face/roster?class_id=${encodeURIComponent(classId)}&face_status=registered&page=1&limit=500`);
    students = response.data?.items || [];
    for (const student of students) {
        select.add(new Option(`${student.full_name} · ${student.student_code || student.id}`, String(student.id)));
    }
    select.disabled = students.length === 0;
    byId("calibration-add-photo").disabled = students.length === 0;
    byId("calibration-sample-status").textContent = students.length
        ? `${students.length} enrolled students are available for this class.`
        : "This class has no enrolled Human face data yet.";
}

async function ensureEngine() {
    if (engineReady) return;
    byId("calibration-model-status").textContent = "Loading Human face models…";
    await initFaceEngine({
        onProgress: (progress) => {
            byId("calibration-model-status").textContent = progress.percentage == null
                ? progress.message
                : `${progress.message} · ${progress.percentage}%`;
        }
    });
    engineReady = true;
    byId("calibration-model-status").textContent = "Human models are ready. Test photos are processed in this browser.";
}

async function addTestPhoto() {
    const file = byId("calibration-photo").files?.[0];
    const studentId = byId("calibration-student").value;
    const student = students.find((item) => String(item.id) === studentId);
    if (!file || !student) {
        showToast("Choose an enrolled student and one test photo.", "error");
        return;
    }
    if (!new Set(["image/jpeg", "image/png"]).has(file.type)) {
        showToast("Choose a JPG or PNG image.", "error");
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        showToast("Choose a test photo smaller than 10 MB.", "error");
        return;
    }
    if (testSamples.length >= 40) {
        showToast("The calibration set is limited to 40 photos.", "error");
        return;
    }
    const button = byId("calibration-add-photo");
    button.disabled = true;
    try {
        await ensureEngine();
        const objectUrl = URL.createObjectURL(file);
        try {
            const image = new Image();
            await new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error("Could not read the selected photo."));
                image.src = objectUrl;
            });
            const width = image.naturalWidth || image.width;
            const height = image.naturalHeight || image.height;
            const scale = Math.min(1, 1280 / Math.max(width, height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Could not prepare the photo for face detection.");
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            const detected = await detect(canvas, { requireLiveness: false });
            if (!detected.ok || detected.embedding.length !== 1024) {
                const hint = detected.reasons.includes("TOO_SMALL") ? "Choose a photo where the face is larger." :
                    detected.reasons.includes("BAD_POSE") ? "Choose a more front-facing photo." :
                    detected.reasons.includes("MULTIPLE_FACES") ? "Use a photo with one person only." :
                    detected.reasons.includes("NO_FACE") ? "No face was found in this photo." :
                    `Photo needs attention: ${detected.reasons.join(", ")}`;
                throw new Error(hint);
            }
            testSamples.push({
                studentId: Number(student.id),
                studentName: student.full_name,
                fileName: file.name,
                embedding: Array.from(detected.embedding)
            });
            clearResults();
            renderSamples();
            byId("calibration-model-status").textContent = `Photo checked in browser · face score ${Math.round(detected.faceScore * 100)}%. Photo bytes were not uploaded.`;
            byId("calibration-photo").value = "";
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    } catch (error) {
        byId("calibration-model-status").textContent = error.message;
        showToast(error.message, "error");
    } finally {
        button.disabled = students.length === 0;
    }
}

function histogramValues(scores, bins = 20) {
    const counts = Array(bins).fill(0);
    for (const score of scores) {
        const index = Math.min(bins - 1, Math.max(0, Math.floor(Number(score) * bins)));
        counts[index] += 1;
    }
    return counts;
}

function drawHistogram(result) {
    const canvas = byId("calibration-chart");
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.width;
    const height = canvas.height;
    const left = 42;
    const right = 16;
    const top = 12;
    const bottom = 34;
    const bins = 20;
    const same = histogramValues(result.same_scores, bins);
    const different = histogramValues(result.different_scores, bins);
    const maximum = Math.max(1, ...same, ...different);
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    context.clearRect(0, 0, width, height);
    context.font = "12px system-ui, sans-serif";
    context.strokeStyle = "#cbd5e1";
    context.fillStyle = "#52647a";
    context.beginPath();
    context.moveTo(left, top);
    context.lineTo(left, height - bottom);
    context.lineTo(width - right, height - bottom);
    context.stroke();
    for (let tick = 0; tick <= 4; tick += 1) {
        const score = tick / 4;
        const x = left + plotWidth * score;
        context.fillText(score.toFixed(2), x - 12, height - 12);
        context.strokeStyle = "#e8edf4";
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x, height - bottom);
        context.stroke();
    }
    const binWidth = plotWidth / bins;
    for (let index = 0; index < bins; index += 1) {
        const x = left + index * binWidth;
        const sameHeight = (same[index] / maximum) * plotHeight;
        const differentHeight = (different[index] / maximum) * plotHeight;
        context.fillStyle = "#2563eb";
        context.fillRect(x + 1, height - bottom - sameHeight, binWidth * 0.44, sameHeight);
        context.fillStyle = "#f59e0b";
        context.fillRect(x + binWidth * 0.5, height - bottom - differentHeight, binWidth * 0.44, differentHeight);
    }
    if (Number.isFinite(result.suggested_threshold)) {
        const x = left + plotWidth * result.suggested_threshold;
        context.strokeStyle = "#b91c1c";
        context.setLineDash([5, 4]);
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x, height - bottom);
        context.stroke();
        context.setLineDash([]);
    }
}

function showCalibrationResult(data) {
    calibration = data;
    byId("calibration-results").hidden = false;
    byId("calibration-threshold").textContent = Number(data.suggested_threshold).toFixed(3);
    byId("calibration-summary").textContent = `${data.sample_count} photos · ${data.same_matches_retained}/${data.same_matches_total} genuine scores meet the suggestion · ${data.false_matches} wrong matches remain.`;
    byId("calibration-guidance").textContent = data.zero_false_match_threshold_found
        ? `This threshold is set just above the highest different-person score (${Math.max(...data.different_scores).toFixed(3)}) and produces zero wrong matches in this test set. Compare the genuine scores before saving; results depend on the photos you provided.`
        : "The test scores do not produce a useful threshold that has zero wrong matches while retaining genuine matches. Add more varied test photos or re-enroll low-quality samples.";
    const rows = byId("calibration-score-rows");
    rows.replaceChildren();
    data.scores.forEach((score, index) => {
        const row = document.createElement("tr");
        const name = document.createElement("td");
        name.textContent = `${testSamples[index]?.studentName || `Student ${score.student_id}`} · ${testSamples[index]?.fileName || "test photo"}`;
        const same = document.createElement("td");
        same.textContent = Number(score.same_person_score).toFixed(4);
        const different = document.createElement("td");
        different.textContent = Number(score.different_person_score).toFixed(4);
        row.append(name, same, different);
        rows.append(row);
    });
    drawHistogram(data);
    byId("calibration-save").disabled = !data.zero_false_match_threshold_found;
}

async function runCalibration() {
    if (new Set(testSamples.map((sample) => sample.studentId)).size < 2) {
        showToast("Add test photos for at least two different students.", "error");
        return;
    }
    clearResults();
    byId("calibration-error").hidden = true;
    const button = byId("calibration-run");
    button.disabled = true;
    button.textContent = "Comparing…";
    try {
        const response = await apiRequest("/face/calibrate", {
            method: "POST",
            body: JSON.stringify({
                class_id: Number(byId("calibration-class").value),
                samples: testSamples.map((sample) => ({ student_id: sample.studentId, embedding: Array.from(sample.embedding) }))
            })
        });
        showCalibrationResult(response.data);
    } catch (error) {
        byId("calibration-error-message").textContent = `${error.code || "ERROR"}: ${error.message}`;
        byId("calibration-error").hidden = false;
        showToast(error.message, "error");
    } finally {
        button.disabled = testSamples.length < 2 || new Set(testSamples.map((sample) => sample.studentId)).size < 2;
        button.textContent = "Compare face scores";
    }
}

async function saveThreshold() {
    if (!calibration?.zero_false_match_threshold_found) return;
    const button = byId("calibration-save");
    button.disabled = true;
    try {
        const response = await apiRequest("/settings");
        const settings = response.data;
        await apiRequest("/settings", {
            method: "PUT",
            body: JSON.stringify({
                school_name: settings.school_name,
                late_after_minutes_default: Number(settings.late_after_minutes_default),
                min_attendance_rate: Number(settings.min_attendance_rate),
                face_match_threshold: Number(calibration.suggested_threshold),
                face_match_margin: Number(settings.face_match_margin ?? 0.05),
                consecutive_absence_alert: Number(settings.consecutive_absence_alert),
                geofence_enabled: Boolean(settings.geofence_enabled),
                geofence_lat: settings.geofence_lat ?? null,
                geofence_lng: settings.geofence_lng ?? null,
                geofence_radius_m: settings.geofence_radius_m ?? null,
                email_notifications_enabled: false
            })
        });
        currentSettings.face_match_threshold = Number(calibration.suggested_threshold);
        byId("calibration-current-settings").textContent = `Current threshold: ${Number(currentSettings.face_match_threshold).toFixed(3)} · margin: ${Number(currentSettings.face_match_margin ?? 0.05).toFixed(3)}`;
        showToast("Calibration threshold saved to Settings.", "success");
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = !calibration?.zero_false_match_threshold_found;
    }
}

async function init() {
    if (!initPage(["admin"])) return;
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        const settingsResponse = await apiRequest("/settings");
        currentSettings = settingsResponse.data;
        byId("calibration-current-settings").textContent = `Current threshold: ${Number(currentSettings.face_match_threshold).toFixed(3)} · margin: ${Number(currentSettings.face_match_margin ?? 0.05).toFixed(3)}`;
        await loadClasses();
    } catch (error) {
        byId("calibration-error-message").textContent = error.message;
        byId("calibration-error").hidden = false;
    }
    byId("calibration-class").addEventListener("change", () => loadStudents().catch((error) => showToast(error.message, "error")));
    byId("calibration-add-photo").addEventListener("click", addTestPhoto);
    byId("calibration-run").addEventListener("click", runCalibration);
    byId("calibration-clear").addEventListener("click", () => {
        testSamples.splice(0, testSamples.length);
        clearResults();
        renderSamples();
    });
    byId("calibration-save").addEventListener("click", saveThreshold);
    byId("calibration-class").addEventListener("change", () => {
        byId("calibration-student").value = "";
        byId("calibration-photo").value = "";
    });
    renderSamples();
}

init();
