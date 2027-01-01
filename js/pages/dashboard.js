// Render the Overview (Dashboard) with KPI summary cards and dual charts.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";

const RING_CIRCUMFERENCE = 2 * Math.PI * 14;
const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";

let dashboardData = null;
let weeklyData = [];
let statusChart = null;
let weeklyChart = null;
let loading = false;
let cleanupController = null;
let overviewTheme = "dark";

const isGarbled = (value) => typeof value !== "string" || !value.trim() || /^[?\s]+$/.test(value);

function safeT(key, fallback) {
    const value = translate(key);
    if (!value || value === key || isGarbled(value)) return fallback;
    return value;
}

function formatDateLocal(dateObj) {
    return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}-${String(dateObj.getDate()).padStart(2, "0")}`;
}

function formatDateDisplay(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "—";
    const [year, month, day] = isoDate.split("-");
    return `${month}/${day}/${year}`;
}

function getWeekBounds(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const base = new Date(y, m - 1, d);
    const dayOfWeek = base.getDay(); // 0 = Sun, 1 = Mon, ...
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(y, m - 1, d + diffToMonday);
    const days = [];
    for (let i = 0; i < 5; i += 1) {
        const current = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        days.push(formatDateLocal(current));
    }
    return { from: days[0], to: days[4], days };
}

function destroyCharts() {
    statusChart?.destroy();
    statusChart = null;
    weeklyChart?.destroy();
    weeklyChart = null;
}

function isDarkOverview() {
    return overviewTheme !== "light";
}

function applyOverviewTheme(theme) {
    overviewTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "dashboard") {
        document.body.dataset.overviewTheme = overviewTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, overviewTheme);
    updateThemeIcon();
    if (dashboardData) renderStatusChart();
    renderWeeklyChart();
}

function updateThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkOverview();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function updateBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "dashboard") return;
    const rootText = safeT("overviewEyebrow", "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = safeT("dashboard", "Dashboard");
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "overview-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "overview-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "overview-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceLanguageButton() {
    const langBtn = document.getElementById("language-toggle");
    if (!langBtn || langBtn.dataset.overviewEnhanced === "true") return;
    langBtn.dataset.overviewEnhanced = "true";
    const locale = localStorage.getItem("attendance_locale") || "en";
    langBtn.innerHTML = `
        <svg class="overview-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
        <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
        <svg class="overview-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    `;
}

function enhanceNotificationButton() {
    const bell = document.querySelector(".topbar-notifications");
    if (!bell) return;
    bell.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
    apiRequest("/notifications")
        .then((res) => {
            const unread = res?.data?.unread_count ?? res?.data?.unread ?? (Array.isArray(res?.data?.items) ? res.data.items.filter((n) => !n.is_read).length : 0);
            bell.classList.toggle("is-read", unread === 0);
        })
        .catch(() => {
            bell.classList.add("is-read");
        });
}

function enhanceTopbar(signal) {
    updateBreadcrumb();
    enhanceNotificationButton();
    enhanceLanguageButton();


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "dashboard") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyOverviewTheme(isDarkOverview() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateThemeIcon();
}

function cleanupOverviewChrome() {
    cleanupController?.abort();
    cleanupController = null;
    destroyCharts();
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.overviewEnhanced;
}

function renderStatusChart() {
    statusChart?.destroy();
    statusChart = null;
    const unavailable = document.getElementById("chart-unavailable");
    const stage = document.getElementById("donut-stage");
    const canvas = document.getElementById("status-chart");
    const center = document.getElementById("donut-center");
    if (!canvas || !stage || !unavailable) return;

    const total = Number(dashboardData?.total_students ?? 0);
    const present = Number(dashboardData?.present ?? 0);
    const late = Number(dashboardData?.late ?? 0);
    const absent = Number(dashboardData?.absent ?? 0);
    const recorded = Number(dashboardData?.recorded ?? 0);
    const rate = Number(dashboardData?.attendance_percentage ?? 0);

    document.getElementById("donut-center-total").textContent = `${total} / ${safeT("total", "Total")}`;
    document.getElementById("donut-center-rate").textContent = `${rate.toFixed(1)}% Rate`;

    if (!recorded || (present + late + absent) === 0) {
        unavailable.textContent = safeT("noAttendanceYet", "No attendance records for this date.");
        unavailable.hidden = false;
        stage.hidden = true;
        return;
    }

    const Chart = window.Chart;
    if (!Chart) {
        unavailable.textContent = safeT("chartUnavailable", "Charts are unavailable because the chart library did not load.");
        unavailable.hidden = false;
        stage.hidden = true;
        return;
    }

    unavailable.hidden = true;
    stage.hidden = false;
    if (center) center.hidden = false;

    const ctx = canvas.getContext("2d");
    const dark = isDarkOverview();

    const makeGradient = (top, bottom) => {
        const grad = ctx.createLinearGradient(0, 0, 0, 240);
        grad.addColorStop(0, top);
        grad.addColorStop(1, bottom);
        return grad;
    };

    const presentColor = makeGradient("#3ee598", "#10b981");
    const lateColor = makeGradient("#fcd34d", "#f59e0b");
    const absentColor = makeGradient("#fb7185", "#f43f5e");
    const glowColors = [
        "rgba(52, 211, 153, 0.45)",
        "rgba(251, 191, 36, 0.42)",
        "rgba(251, 113, 133, 0.46)"
    ];

    const glowPlugin = {
        id: "overviewArcColorGlow",
        beforeDatasetDraw(chartInstance) {
            if (!dark) return;
            const meta = chartInstance.getDatasetMeta(0);
            const c = chartInstance.ctx;
            const values = chartInstance.data.datasets[0].data;
            meta.data.forEach((arc, i) => {
                if (!values[i]) return;
                const midRadius = (arc.outerRadius + arc.innerRadius) / 2;
                const thickness = Math.max(8, arc.outerRadius - arc.innerRadius - 6);
                c.save();
                c.beginPath();
                c.arc(arc.x, arc.y, midRadius, arc.startAngle + 0.04, arc.endAngle - 0.04);
                c.strokeStyle = glowColors[i] || "rgba(56, 189, 248, 0.35)";
                c.lineWidth = thickness;
                c.lineCap = "round";
                c.shadowColor = glowColors[i] || "rgba(56, 189, 248, 0.4)";
                c.shadowBlur = 22;
                c.shadowOffsetX = 0;
                c.shadowOffsetY = 2;
                c.globalAlpha = 0.55;
                c.stroke();
                c.restore();
            });
        }
    };

    statusChart = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: [
                safeT("present", "Present"),
                safeT("late", "Late"),
                safeT("absent", "Absent")
            ],
            datasets: [{
                data: [present, late, absent],
                backgroundColor: [presentColor, lateColor, absentColor],
                hoverBackgroundColor: [presentColor, lateColor, absentColor],
                borderColor: "transparent",
                borderWidth: 0,
                borderRadius: 10,
                spacing: 5,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "67%",
            rotation: -12,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(15, 23, 42, 0.94)",
                    titleColor: "#f8fafc",
                    bodyColor: "#cbd5e1",
                    borderColor: "rgba(148, 163, 184, 0.25)",
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 10,
                    displayColors: true,
                    callbacks: {
                        label: (item) => {
                            const value = Number(item.raw || 0);
                            const sum = present + late + absent;
                            const pct = sum > 0 ? ((value / sum) * 100).toFixed(1) : "0.0";
                            return ` ${item.label}: ${value} (${pct}%)`;
                        }
                    }
                }
            },
            animation: { duration: 480 }
        },
        plugins: [glowPlugin]
    });
}

function renderWeeklyChart() {
    weeklyChart?.destroy();
    weeklyChart = null;
    const canvas = document.getElementById("weekly-trend-chart");
    const unavailable = document.getElementById("weekly-chart-unavailable");
    if (!canvas || !unavailable) return;

    const Chart = window.Chart;
    if (!Chart) {
        unavailable.textContent = safeT("chartUnavailable", "Charts are unavailable because the chart library did not load.");
        unavailable.hidden = false;
        canvas.hidden = true;
        return;
    }

    unavailable.hidden = true;
    canvas.hidden = false;

    const ctx = canvas.getContext("2d");
    const dark = isDarkOverview();
    const labels = [
        safeT("monday", "Mon"),
        safeT("tuesday", "Tue"),
        safeT("wednesday", "Wed"),
        safeT("thursday", "Thu"),
        safeT("friday", "Fri")
    ];

    const values = weeklyData.length === 5 ? weeklyData.map((d) => d.rate) : [0, 0, 0, 0, 0];

    const barGradient = ctx.createLinearGradient(0, 0, 0, 260);
    barGradient.addColorStop(0, "#46f0b0");
    barGradient.addColorStop(0.5, "#2ad194");
    barGradient.addColorStop(1, "#0ea574");

    const barGlowPlugin = {
        id: "overviewBarGlow",
        beforeDatasetsDraw(chartInstance) {
            if (!dark) return;
            const c = chartInstance.ctx;
            c.save();
            c.shadowColor = "rgba(45, 212, 160, 0.45)";
            c.shadowBlur = 16;
            c.shadowOffsetX = 0;
            c.shadowOffsetY = 2;
        },
        afterDatasetsDraw(chartInstance) {
            if (!dark) return;
            chartInstance.ctx.restore();
        }
    };

    weeklyChart = new Chart(ctx, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                label: safeT("attendanceRate", "Attendance rate"),
                data: values,
                backgroundColor: barGradient,
                hoverBackgroundColor: "#5ef2ba",
                borderRadius: { topLeft: 9, topRight: 9, bottomLeft: 4, bottomRight: 4 },
                borderSkipped: false,
                maxBarThickness: 24,
                categoryPercentage: 0.56,
                barPercentage: 0.72
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    grid: { display: false },
                    border: { display: false },
                    ticks: {
                        color: dark ? "#9fb0c8" : "#64748b",
                        font: { family: "Inter, system-ui, sans-serif", size: 12, weight: "500" },
                        padding: 8
                    }
                },
                y: {
                    min: 0,
                    max: 100,
                    border: { display: false },
                    grid: {
                        color: dark ? "rgba(148, 163, 184, 0.14)" : "rgba(15, 23, 42, 0.08)",
                        drawTicks: false
                    },
                    ticks: {
                        stepSize: 25,
                        color: dark ? "#7e91ad" : "#64748b",
                        font: { family: "Inter, system-ui, sans-serif", size: 11, weight: "500" },
                        padding: 10,
                        callback: (value) => `${value}%`
                    }
                }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(15, 23, 42, 0.94)",
                    titleColor: "#f8fafc",
                    bodyColor: "#cbd5e1",
                    borderColor: "rgba(148, 163, 184, 0.25)",
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 10,
                    callbacks: {
                        label: (item) => {
                            const dayInfo = weeklyData[item.dataIndex];
                            if (!dayInfo || dayInfo.recorded === 0) return ` ${item.raw}% (no records)`;
                            return ` ${item.raw}% · P: ${dayInfo.present} · L: ${dayInfo.late} · A: ${dayInfo.absent}`;
                        }
                    }
                }
            },
            animation: { duration: 480 }
        },
        plugins: [barGlowPlugin]
    });
}

function guardOverviewI18nText() {
    if (document.body.dataset.spaPage !== "dashboard") return;
    const totalLabel = document.querySelector("#kpi-total-card .overview-kpi-label");
    if (totalLabel) totalLabel.textContent = safeT("totalStudents", "Total Students");
    const splitTitle = document.querySelector(".overview-chart-card .card-title");
    if (splitTitle) splitTitle.textContent = safeT("statusSplit", "Daily status split");
    const subtitle = document.querySelector(".overview-subtitle");
    if (subtitle) subtitle.textContent = safeT("dashboardIntro", "Daily attendance status for the selected date.");
}

function renderDashboard() {
    if (!dashboardData) return;
    const total = Number(dashboardData.total_students ?? 0);
    const present = Number(dashboardData.present ?? 0);
    const late = Number(dashboardData.late ?? 0);
    const absent = Number(dashboardData.absent ?? 0);
    const recorded = Number(dashboardData.recorded ?? 0);
    const unrecorded = Number(dashboardData.unrecorded ?? 0);
    const rate = Math.max(0, Math.min(100, Number(dashboardData.attendance_percentage ?? 0)));
    const studentsWord = safeT("students", "students").toLowerCase();
    const isoDate = dashboardData.date || document.getElementById("range-to")?.value || "";
    const slashDate = formatDateDisplay(isoDate);

    guardOverviewI18nText();

    // Card 1: Total Students
    document.getElementById("stat-total").textContent = String(total);
    document.getElementById("stat-total-bar").style.width = total > 0 ? "100%" : "0%";
    document.getElementById("stat-total-note").textContent = isoDate;
    const totalCard = document.getElementById("kpi-total-card");
    if (totalCard) totalCard.title = `Recorded: ${recorded} · Unrecorded: ${unrecorded}`;

    // Card 2: Attendance rate + mini ring
    document.getElementById("stat-rate").textContent = `${rate.toFixed(1)}%`;
    document.getElementById("stat-rate-pill").textContent = `${present} ${studentsWord}`;
    document.getElementById("stat-rate-note").textContent = slashDate;
    const ring = document.getElementById("stat-rate-ring");
    if (ring) {
        ring.setAttribute("stroke-dasharray", RING_CIRCUMFERENCE.toFixed(2));
        ring.setAttribute("stroke-dashoffset", (RING_CIRCUMFERENCE * (1 - rate / 100)).toFixed(2));
    }

    // Cards 3-5: Present, Late, Absent
    const pctOf = (count) => (total > 0 ? `${Math.min(100, Math.round((count / total) * 100))}%` : "0%");
    for (const [status, count] of [["present", present], ["late", late], ["absent", absent]]) {
        document.getElementById(`stat-${status}`).textContent = String(count);
        document.getElementById(`stat-${status}-bar`).style.width = pctOf(count);
        document.getElementById(`stat-${status}-note`).textContent = isoDate;
        const legendEl = document.getElementById(`legend-${status}`);
        if (legendEl) legendEl.textContent = `${count} ${studentsWord}`;
    }

    document.getElementById("status-selected-date").textContent = slashDate;
    updateBreadcrumb();
    renderStatusChart();
    renderWeeklyChart();
}

function aggregateWeeklyTrend(days, records) {
    const map = new Map(days.map((day) => [day, { date: day, present: 0, late: 0, absent: 0, excused: 0, recorded: 0, rate: 0 }]));
    for (const record of records) {
        const key = typeof record.attendance_date === "string" ? record.attendance_date.slice(0, 10) : "";
        const bucket = map.get(key);
        if (!bucket) continue;
        bucket.recorded += 1;
        if (record.status === "Present") bucket.present += 1;
        else if (record.status === "Late") bucket.late += 1;
        else if (record.status === "Absent") bucket.absent += 1;
        else if (record.status === "Excused") bucket.excused += 1;
    }
    return days.map((day) => {
        const bucket = map.get(day);
        const eligible = bucket.recorded - bucket.excused;
        bucket.rate = eligible > 0 ? Math.round(((bucket.present + bucket.late) / eligible) * 1000) / 10 : 0;
        return bucket;
    });
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const errorPanel = document.getElementById("dashboard-error");
    const submit = document.querySelector("#dashboard-range-form button[type='submit']");
    if (submit) submit.disabled = true;
    errorPanel.hidden = true;
    dashboardData = null;
    weeklyData = [];
    destroyCharts();
    document.getElementById("chart-unavailable").hidden = true;
    document.getElementById("donut-stage").hidden = false;
    for (const id of ["stat-total", "stat-rate", "stat-present", "stat-late", "stat-absent"]) {
        document.getElementById(id).textContent = "—";
    }

    const date = document.getElementById("range-to").value;
    const { from, to, days } = getWeekBounds(date);

    try {
        const [dashResult, trendResult] = await Promise.allSettled([
            apiRequest(`/dashboard?${new URLSearchParams({ date })}`),
            apiRequest(`/attendance?${new URLSearchParams({ from, to })}`)
        ]);
        if (dashResult.status === "rejected") throw dashResult.reason;
        dashboardData = dashResult.value.data;

        const records = trendResult.status === "fulfilled"
            ? (trendResult.value?.data?.attendance || [])
            : [];
        weeklyData = aggregateWeeklyTrend(days, records);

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
    cleanupController?.abort();
    cleanupController = new AbortController();
    const { signal } = cleanupController;

    const savedOverviewTheme = sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark";
    applyOverviewTheme(savedOverviewTheme);
    enhanceTopbar(signal);

    const today = new Date();
    document.getElementById("range-to").value = formatDateLocal(today);
    document.getElementById("dashboard-range-form").addEventListener("submit", (event) => {
        event.preventDefault();
        loadDashboard();
    }, { signal });
    document.getElementById("dashboard-retry").addEventListener("click", loadDashboard, { signal });
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "dashboard") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "dashboard") return;
            updateBreadcrumb();
            guardOverviewI18nText();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        if (dashboardData) renderDashboard();
    }, { signal });
    window.addEventListener(CLEANUP_EVENT, cleanupOverviewChrome, { once: true, signal });

    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    loadDashboard();
}

init();
