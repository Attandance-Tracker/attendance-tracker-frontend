// Render daily school attendance from the backend dashboard endpoint.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";

let dashboardData = null;
let chart = null;
let loading = false;

const t = (key) => translate(key);

function destroyChart() {
    chart?.destroy();
    chart = null;
}

function renderChart() {
    destroyChart();
    const unavailable = document.getElementById("chart-unavailable");
    const canvas = document.getElementById("status-chart");
    if (!dashboardData?.recorded) {
        unavailable.textContent = t("noAttendanceYet");
        unavailable.hidden = false;
        canvas.hidden = true;
        return;
    }
    const Chart = window.Chart;
    if (!Chart) {
        unavailable.textContent = t("chartUnavailable");
        unavailable.hidden = false;
        canvas.hidden = true;
        return;
    }
    unavailable.hidden = true;
    canvas.hidden = false;
    const styles = getComputedStyle(document.documentElement);
    const colors = ["--attendance-present", "--attendance-late", "--attendance-absent"]
        .map((key) => styles.getPropertyValue(key).trim() || "#64748b");
    chart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels: [t("present"), t("late"), t("absent")],
            datasets: [{
                data: [dashboardData.present, dashboardData.late, dashboardData.absent],
                backgroundColor: colors,
                borderColor: styles.getPropertyValue("--color-surface").trim() || "#fff",
                borderWidth: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: "bottom" } }
        }
    });
}

function renderDailySummary() {
    const target = document.getElementById("daily-summary");
    target.replaceChildren();
    for (const [label, value] of [
        [t("totalStudents"), dashboardData.total_students],
        [t("recorded"), dashboardData.recorded],
        [t("unrecorded"), dashboardData.unrecorded]
    ]) {
        const row = document.createElement("div");
        row.className = "dashboard-list-row";
        const title = document.createElement("strong");
        title.textContent = label;
        const count = document.createElement("span");
        count.className = "dashboard-row-value";
        count.textContent = String(value);
        row.append(title, count);
        target.append(row);
    }
}

function renderDashboard() {
    if (!dashboardData) return;
    document.getElementById("stat-rate").textContent = `${Number(dashboardData.attendance_percentage).toFixed(1)}%`;
    document.getElementById("stat-rate-note").textContent = `${dashboardData.total_students} ${t("students").toLowerCase()}`;
    for (const status of ["present", "late", "absent"]) {
        document.getElementById(`stat-${status}`).textContent = String(dashboardData[status]);
        document.getElementById(`stat-${status}-note`).textContent = dashboardData.date;
    }
    renderDailySummary();
    renderChart();
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const errorPanel = document.getElementById("dashboard-error");
    const submit = document.querySelector("#dashboard-range-form button[type='submit']");
    if (submit) submit.disabled = true;
    errorPanel.hidden = true;
    dashboardData = null;
    destroyChart();
    document.getElementById("chart-unavailable").hidden = true;
    document.getElementById("status-chart").hidden = false;
    for (const id of ["stat-rate", "stat-present", "stat-late", "stat-absent"]) {
        document.getElementById(id).textContent = "—";
    }
    document.getElementById("daily-summary").replaceChildren();
    const date = document.getElementById("range-to").value;
    try {
        const response = await apiRequest(`/dashboard?${new URLSearchParams({ date })}`);
        dashboardData = response.data;
        renderDashboard();
    } catch (error) {
        errorPanel.hidden = false;
        document.getElementById("dashboard-error-message").textContent = error.message;
    } finally {
        loading = false;
        if (submit) submit.disabled = false;
    }
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    const today = new Date();
    document.getElementById("range-to").value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    document.getElementById("dashboard-range-form").addEventListener("submit", (event) => {
        event.preventDefault();
        loadDashboard();
    });
    document.getElementById("dashboard-retry").addEventListener("click", loadDashboard);
    document.addEventListener("themechange", renderChart);
    document.addEventListener("localechange", renderDashboard);
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadDashboard();
}

init();
