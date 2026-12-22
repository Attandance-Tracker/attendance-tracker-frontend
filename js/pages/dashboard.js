// Render school-level attendance metrics and charts from the batched dashboard API.
import { apiRequest } from "../core/api.js";
import { getRole } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";

let dashboardData = null;
let charts = [];
let loading = false;

function t(key) {
    return translate(key);
}

function text(tag, value, className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
}

function showEmpty(target, message) {
    target.replaceChildren(text("p", message, "empty-state-description"));
}

function statusColor(status) {
    const styles = getComputedStyle(document.documentElement);
    const key = ({ P: "--attendance-present", T: "--attendance-late", U: "--attendance-absent", E: "--attendance-excused" })[status];
    return styles.getPropertyValue(key).trim() || "#64748b";
}

function destroyCharts() {
    for (const chart of charts) chart.destroy();
    charts = [];
}

function renderCharts() {
    if (!dashboardData) return;
    destroyCharts();
    const chartUnavailable = document.getElementById("chart-unavailable");
    const Chart = window.Chart;
    if (!Chart) {
        chartUnavailable.hidden = false;
        chartUnavailable.textContent = t("chartUnavailable");
        return;
    }
    chartUnavailable.hidden = true;
    const textColor = getComputedStyle(document.documentElement).getPropertyValue("--color-text-muted").trim();
    const gridColor = getComputedStyle(document.documentElement).getPropertyValue("--color-border").trim();
    const chartDefaults = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textColor } } },
        scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { beginAtZero: true, max: 100, ticks: { color: textColor, callback: (value) => `${value}%` }, grid: { color: gridColor } }
        }
    };

    charts.push(new Chart(document.getElementById("trend-chart"), {
        type: "line",
        data: {
            labels: dashboardData.trend.map((item) => item.date),
            datasets: [{
                label: t("attendanceRate"),
                data: dashboardData.trend.map((item) => item.rate),
                borderColor: "#0284c7",
                backgroundColor: "rgba(56, 189, 248, 0.16)",
                spanGaps: true,
                fill: true,
                tension: 0.25
            }]
        },
        options: chartDefaults
    }));

    charts.push(new Chart(document.getElementById("class-chart"), {
        type: "bar",
        data: {
            labels: dashboardData.by_class.map((item) => item.name),
            datasets: [{
                label: t("attendanceRate"),
                data: dashboardData.by_class.map((item) => item.rate),
                backgroundColor: "#38bdf8",
                borderRadius: 5
            }]
        },
        options: {
            ...chartDefaults,
            scales: {
                ...chartDefaults.scales,
                x: { ...chartDefaults.scales.x, ticks: { ...chartDefaults.scales.x.ticks, autoSkip: false } }
            }
        }
    }));

    const labels = ["P", "T", "U", "E"];
    charts.push(new Chart(document.getElementById("status-chart"), {
        type: "doughnut",
        data: {
            labels: [t("present"), t("late"), t("absent"), t("excused")],
            datasets: [{
                data: labels.map((key) => dashboardData.status_split[key] || 0),
                backgroundColor: labels.map(statusColor),
                borderColor: getComputedStyle(document.documentElement).getPropertyValue("--color-surface").trim(),
                borderWidth: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: "bottom", labels: { color: textColor, padding: 14 } } }
        }
    }));
}

function renderSessions(items = []) {
    const target = document.getElementById("today-sessions");
    target.replaceChildren();
    if (!items.length) return showEmpty(target, t("noSessionsToday"));
    for (const item of items) {
        const row = document.createElement("div");
        row.className = "dashboard-list-row";
        const detail = document.createElement("div");
        detail.append(
            text("strong", item.class_name),
            text("small", `${new Date(item.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${t(item.status === "open" ? "sessionOpen" : item.status === "closed" ? "sessionClosed" : "sessionScheduled")}`)
        );
        const totals = item.counts;
        const countLabel = text("span", `${totals.present} ${t("present")} · ${totals.late} ${t("late")} · ${totals.absent} ${t("absent")} · ${totals.remaining} ${t("remaining")}`, "dashboard-row-counts");
        row.append(detail, countLabel);
        target.append(row);
    }
}

function renderPeople(targetId, items, emptyKey, showAbsences = false) {
    const target = document.getElementById(targetId);
    target.replaceChildren();
    if (!items.length) return showEmpty(target, t(emptyKey));
    for (const item of items) {
        const row = document.createElement("div");
        row.className = "dashboard-list-row";
        const detail = document.createElement("div");
        detail.append(
            text("strong", item.full_name),
            text("small", item.classes?.join(", ") || item.student_code || t("student"))
        );
        const value = showAbsences
            ? `${item.absent} ${t("absent")}`
            : item.rate === null ? "--" : `${item.rate.toFixed(1)}%`;
        row.append(detail, text("strong", value, "dashboard-row-value"));
        target.append(row);
    }
}

function renderActivity(items = []) {
    const target = document.getElementById("recent-activity");
    target.replaceChildren();
    if (!items.length) return showEmpty(target, t("noRecentActivity"));
    for (const item of items) {
        const row = document.createElement("div");
        row.className = "dashboard-list-row";
        const detail = document.createElement("div");
        detail.append(
            text("strong", item.description),
            text("small", `${item.actor} · ${item.class_name}`)
        );
        row.append(detail, text("time", new Date(item.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
        target.append(row);
    }
}

function renderDashboard() {
    if (!dashboardData) return;
    const requiredIds = [
        "stat-rate", "dashboard-stats", "stat-rate-note", "stat-present", "stat-late", "stat-absent",
        "stat-present-note", "stat-late-note", "stat-absent-note"
    ];
    if (requiredIds.some((id) => !document.getElementById(id))) return;
    const today = dashboardData.stats.today;
    document.getElementById("stat-rate").textContent = today.rate === null ? "--" : `${today.rate.toFixed(1)}%`;
    const change = dashboardData.stats.rate_change;
    const arrow = change === null ? "" : change > 0 ? "↑ " : change < 0 ? "↓ " : "→ ";
    const changeText = change === null
        ? t("noComparison")
        : `${arrow}${Math.abs(change).toFixed(1)} pp ${t("vsYesterday")}`;
    document.getElementById("stat-rate-note").textContent =
        `${changeText} · ${dashboardData.stats.today_sessions} ${t("sessions")}`;
    document.getElementById("stat-present").textContent = String(today.present);
    document.getElementById("stat-late").textContent = String(today.late);
    document.getElementById("stat-absent").textContent = String(today.absent);
    for (const status of ["present", "late", "absent"]) {
        const delta = today[status] - dashboardData.stats.yesterday[status];
        const countArrow = delta > 0 ? "↑ " : delta < 0 ? "↓ " : "→ ";
        document.getElementById(`stat-${status}-note`).textContent =
            `${countArrow}${delta > 0 ? "+" : ""}${delta} ${t("vsYesterday")}`;
    }
    renderSessions(dashboardData.today_sessions);
    renderPeople("risk-students", dashboardData.risk_students, "noStudentsAtRisk");
    renderPeople("top-absentees", dashboardData.top_absentees, "noAbsencesRecorded", true);
    renderActivity(dashboardData.recent_activity);
    renderCharts();
}

function renderQuickActions() {
    const addStudentLink = document.getElementById("add-student-link");
    if (!addStudentLink) return;
    if (getRole() === "teacher") {
        addStudentLink.href = "./students.html";
        addStudentLink.textContent = t("navStudents");
    } else {
        addStudentLink.href = "./users.html";
        addStudentLink.textContent = t("addStudent");
    }
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const errorPanel = document.getElementById("dashboard-error");
    errorPanel.hidden = true;
    const query = new URLSearchParams({
        from: document.getElementById("range-from").value,
        to: document.getElementById("range-to").value
    });
    try {
        const response = await apiRequest(`/reports/dashboard?${query}`);
        dashboardData = response.data;
        renderDashboard();
    } catch (error) {
        errorPanel.hidden = false;
        document.getElementById("dashboard-error-message").textContent = error.message;
    } finally {
        loading = false;
    }
}

function init() {
    if (!initPage(["admin", "teacher"])) return;
    const today = new Date();
    const from = new Date(today);
    from.setDate(from.getDate() - 29);
    document.getElementById("range-from").value = from.toISOString().slice(0, 10);
    document.getElementById("range-to").value = today.toISOString().slice(0, 10);
    document.getElementById("dashboard-range-form").addEventListener("submit", (event) => {
        event.preventDefault();
        loadDashboard();
    });
    document.getElementById("dashboard-retry").addEventListener("click", loadDashboard);
    document.addEventListener("themechange", renderCharts);
    document.addEventListener("localechange", () => {
        renderQuickActions();
        renderDashboard();
    });
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    renderQuickActions();
    loadDashboard();
}

init();
