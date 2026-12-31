import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";

let loading = false;

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const retry = document.getElementById("teacher-dashboard-retry");
    const error = document.getElementById("teacher-dashboard-error");
    const empty = document.getElementById("teacher-dashboard-empty");
    const stats = document.getElementById("teacher-dashboard-stats");
    const summary = document.getElementById("teacher-dashboard-summary");
    retry.disabled = true;
    error.hidden = true;
    empty.hidden = true;
    stats.hidden = true;
    summary.hidden = true;
    document.getElementById("teacher-dashboard-loading").hidden = false;
    try {
        const response = await apiRequest("/dashboard");
        const data = response.data;
        document.getElementById("teacher-classes-count").textContent = String(data.total_classes ?? 0);
        document.getElementById("teacher-students-count").textContent = String(data.total_students ?? 0);
        document.getElementById("teacher-attendance-rate").textContent = `${Number(data.attendance_percentage ?? 0).toFixed(1)}%`;
        document.getElementById("teacher-sessions-count").textContent = String(data.sessions_this_week ?? 0);
        document.getElementById("teacher-dashboard-date").textContent = data.date || "";
        document.getElementById("teacher-recorded-count").textContent = String(data.recorded ?? 0);
        document.getElementById("teacher-unrecorded-count").textContent = String(data.unrecorded ?? 0);
        empty.hidden = Number(data.total_classes) > 0;
        stats.hidden = Number(data.total_classes) === 0;
        summary.hidden = Number(data.total_classes) === 0;
    } catch (requestError) {
        document.getElementById("teacher-dashboard-error-message").textContent = requestError.message;
        error.hidden = false;
    } finally {
        loading = false;
        retry.disabled = false;
        document.getElementById("teacher-dashboard-loading").hidden = true;
    }
}

if (initPage(["teacher"])) {
    document.title = "Teacher Dashboard · Attendance Tracker";
    document.getElementById("teacher-dashboard-retry").addEventListener("click", loadDashboard);
    loadDashboard();
}
