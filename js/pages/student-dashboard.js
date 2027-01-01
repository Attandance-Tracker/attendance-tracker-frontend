// Show a student's attendance rate, daily history, subjects, and available sessions.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { initDarkChrome } from "../components/dark-chrome.js";
import { setLocale, translate } from "../core/i18n.js";

let dashboardData = null;
let loading = false;

function t(key) {
    return translate(key);
}

function statusName(status) {
    return ({ P: t("present"), T: t("late"), U: t("absent"), E: t("excused") })[status] || t("noAttendance");
}

function renderHeatmap(items = []) {
    const target = document.getElementById("attendance-heatmap");
    target.replaceChildren();
    for (const item of items) {
        const cell = document.createElement("span");
        cell.className = `heatmap-cell${item.status ? ` status-${item.status}` : ""}`;
        cell.title = item.status
            ? `${item.date}: ${statusName(item.status)} (${item.session_count})`
            : `${item.date}: ${t("noAttendance")}`;
        cell.setAttribute("aria-label", cell.title);
        target.append(cell);
    }

    const legend = document.getElementById("heatmap-legend");
    legend.replaceChildren();
    for (const [status, key] of [["P", "present"], ["T", "late"], ["U", "absent"], ["E", "excused"]]) {
        const item = document.createElement("span");
        item.className = "heatmap-legend-item";
        const swatch = document.createElement("i");
        swatch.className = `heatmap-cell status-${status}`;
        const label = document.createElement("span");
        label.textContent = t(key);
        item.append(swatch, label);
        legend.append(item);
    }
}

function renderSubjects(items = []) {
    const target = document.getElementById("subject-cards");
    target.replaceChildren();
    if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state-description";
        empty.textContent = t("noSubjectsYet");
        target.append(empty);
        return;
    }
    for (const item of items) {
        const card = document.createElement("article");
        card.className = "subject-card";
        const heading = document.createElement("h3");
        heading.textContent = item.subject || item.name;
        const subheading = document.createElement("p");
        subheading.textContent = item.name;
        const rate = document.createElement("strong");
        rate.textContent = item.attendance.rate === null ? "--" : `${item.attendance.rate.toFixed(1)}%`;
        const stats = document.createElement("small");
        stats.textContent = `${item.attendance.present + item.attendance.late}/${Math.max(0, item.attendance.total - item.attendance.excused)} ${t("attended")}`;
        card.append(heading, subheading, rate, stats);
        target.append(card);
    }
}

function renderOpenSessions(items = []) {
    const target = document.getElementById("student-open-sessions");
    target.replaceChildren();
    if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state-description";
        empty.textContent = t("noOpenSessions");
        target.append(empty);
        return;
    }
    for (const item of items) {
        const row = document.createElement("div");
        row.className = "dashboard-list-row";
        const detail = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.class?.name || t("className");
        const subtitle = document.createElement("small");
        subtitle.textContent = `${item.class?.subject || ""} · ${new Date(item.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
        detail.append(title, subtitle);
        const link = document.createElement("a");
        link.className = "button button-small";
        link.href = `./check-in.html?session_id=${encodeURIComponent(item.id)}`;
        link.textContent = t("checkInNow");
        row.append(detail, link);
        target.append(row);
    }
}

function renderDashboard() {
    if (!dashboardData) return;
    const { attendance, classes = [], heatmap = [], open_sessions = [] } = dashboardData;
    const rate = attendance.rate;
    const ring = document.getElementById("student-attendance-ring");
    const visibleRate = rate === null ? 0 : rate;
    ring.style.setProperty("--attendance-rate", `${visibleRate}%`);
    ring.setAttribute("aria-label", rate === null
        ? t("noAttendance")
        : `${t("attendanceRate")}: ${rate.toFixed(1)}%`);
    document.getElementById("student-rate").textContent = rate === null ? "--%" : `${rate.toFixed(1)}%`;
    document.getElementById("student-attendance-counts").textContent =
        `${attendance.present} ${t("present")} · ${attendance.late} ${t("late")} · ${attendance.absent} ${t("absent")} · ${attendance.excused} ${t("excused")}`;

    const warning = document.getElementById("student-warning");
    warning.hidden = !dashboardData.below_minimum;
    document.getElementById("minimum-rate-copy").textContent =
        `${t("minimumAttendanceRate")}: ${dashboardData.minimum_attendance_rate}%`;
    renderHeatmap(heatmap);
    renderSubjects(classes);
    renderOpenSessions(open_sessions);
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const errorSection = document.getElementById("student-dashboard-error");
    errorSection.hidden = true;
    try {
        const response = await apiRequest("/reports/student-dashboard");
        dashboardData = response.data;
        renderDashboard();
    } catch (error) {
        errorSection.hidden = false;
        document.getElementById("student-dashboard-error-message").textContent = error.message;
    } finally {
        loading = false;
    }
}

function init() {
    if (!initPage(["student"])) return;
    initDarkChrome({
        pageKey: "student-dashboard",
        rootKey: "studentOverviewEyebrow",
        rootFallback: "Your Attendance",
        currentKey: "navStudentDashboard",
        currentFallback: "My dashboard"
    });
    document.getElementById("student-dashboard-retry").addEventListener("click", loadDashboard);
    document.addEventListener("localechange", renderDashboard);
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadDashboard();
}

init();
