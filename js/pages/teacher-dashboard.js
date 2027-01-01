// Live Teacher Dashboard with KPIs, today's sessions, pending leave actions, weekly trend chart, and class overview.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { initDarkChrome } from "../components/dark-chrome.js";
import { showToast } from "../core/toast.js";

let loading = false;
let weeklyChart = null;
const RING_CIRC = 2 * Math.PI * 17;

const byId = (id) => document.getElementById(id);

function formatDateIso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function getCurrentWorkweek() {
    const today = new Date();
    const day = today.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMon);
    const days = [];
    const labels = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    for (let i = 0; i < 5; i += 1) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        days.push({ iso: formatDateIso(d), label: labels[i] });
    }
    return days;
}

function formatSessionTime(start, end) {
    const fmt = (v) => new Date(v).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return `${fmt(start)} – ${fmt(end)}`;
}

function renderTodaySessions(sessions = []) {
    const target = byId("td-today-sessions");
    target.replaceChildren();
    if (!sessions.length) {
        const empty = document.createElement("p");
        empty.className = "td-empty-copy";
        empty.textContent = "No sessions scheduled for today.";
        target.append(empty);
        return;
    }

    for (const session of sessions.slice(0, 6)) {
        const row = document.createElement("div");
        row.className = "td-session-row";

        const name = document.createElement("span");
        name.className = "td-session-name";
        name.textContent = session.class?.name || "Class";

        const time = document.createElement("span");
        time.className = "td-session-time";
        time.textContent = formatSessionTime(session.start_time, session.end_time);

        const subject = document.createElement("span");
        subject.className = "td-session-subject";
        subject.textContent = session.class?.subject || "—";

        const badge = document.createElement("span");
        const btn = document.createElement("a");
        const status = String(session.status || "").toLowerCase();

        if (status === "closed") {
            badge.className = "td-status-badge td-status-completed";
            badge.textContent = "Completed";
            btn.className = "button button-secondary td-row-btn";
            btn.href = "./reports.html";
            btn.textContent = "View record";
        } else if (status === "open") {
            badge.className = "td-status-badge td-status-waiting";
            badge.textContent = "Waiting for attendance";
            btn.className = "button td-row-btn";
            btn.href = `./take-attendance.html?session_id=${encodeURIComponent(session.id)}`;
            btn.textContent = "Take attendance";
        } else {
            badge.className = "td-status-badge td-status-upcoming";
            badge.textContent = "Scheduled / Upcoming";
            btn.className = "button button-secondary td-row-btn";
            btn.href = `./take-attendance.html?session_id=${encodeURIComponent(session.id)}`;
            btn.textContent = "Take attendance";
        }

        row.append(name, subject, time, badge, btn);
        target.append(row);
    }
}

async function reviewLeave(requestId, decision, approveBtn, rejectBtn) {
    approveBtn.disabled = true;
    rejectBtn.disabled = true;
    try {
        await apiRequest(`/leave/${encodeURIComponent(requestId)}/${decision}`, {
            method: "PATCH",
            body: JSON.stringify({ review_note: "" })
        });
        showToast(decision === "approve" ? "Leave request approved." : "Leave request rejected.", "success");
        await loadPendingLeaves();
    } catch (error) {
        showToast(error.message || "Could not update leave request.", "error");
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
    }
}

function renderPendingLeaves(items = []) {
    const pending = items.filter((item) => String(item.status || "").toLowerCase() === "pending");
    byId("td-pending-leave-count").textContent = `${pending.length} pending`;
    const target = byId("td-pending-leaves");
    target.replaceChildren();
    if (!pending.length) {
        const empty = document.createElement("p");
        empty.className = "td-empty-copy";
        empty.textContent = "No pending leave requests.";
        target.append(empty);
        return;
    }

    for (const req of pending.slice(0, 4)) {
        const item = document.createElement("div");
        item.className = "td-leave-item";

        const info = document.createElement("div");
        info.className = "td-leave-info";
        const student = document.createElement("strong");
        student.textContent = req.student?.full_name || req.student_name || "Student";
        const cls = document.createElement("small");
        cls.textContent = req.class?.name || req.class_name || "Class";
        const reason = document.createElement("small");
        const dateStr = req.start_date
            ? new Date(req.start_date).toLocaleDateString(undefined, { month: "short", day: "numeric" })
            : "";
        reason.textContent = [req.reason || "Leave request", dateStr].filter(Boolean).join(" · ");
        info.append(student, cls, reason);

        const actions = document.createElement("div");
        actions.className = "td-leave-actions";
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "td-approve-btn";
        approve.textContent = "Approve";
        const reject = document.createElement("button");
        reject.type = "button";
        reject.className = "td-reject-btn";
        reject.textContent = "Reject";
        approve.addEventListener("click", () => reviewLeave(req.id, "approve", approve, reject));
        reject.addEventListener("click", () => reviewLeave(req.id, "reject", approve, reject));
        actions.append(approve, reject);

        item.append(info, actions);
        target.append(item);
    }
}

async function loadPendingLeaves() {
    try {
        const res = await apiRequest("/leave?page=1&limit=20");
        renderPendingLeaves(res?.data?.items || []);
    } catch {
        renderPendingLeaves([]);
    }
}

function renderWeeklyTrend(records = [], days = []) {
    const byDay = new Map(days.map((d) => [d.iso, { attended: 0, total: 0 }]));
    for (const rec of records) {
        const key = String(rec.attendance_date || "").slice(0, 10);
        const bucket = byDay.get(key);
        if (!bucket) continue;
        const st = String(rec.status || "").toLowerCase();
        if (st === "excused" || st === "e") continue;
        bucket.total += 1;
        if (st === "present" || st === "late" || st === "p" || st === "t") bucket.attended += 1;
    }

    const values = days.map((d) => {
        const b = byDay.get(d.iso);
        return b && b.total > 0 ? Number(((b.attended / b.total) * 100).toFixed(1)) : 0;
    });
    const nonZero = values.filter((v) => v > 0);
    const avg = nonZero.length ? (nonZero.reduce((a, b) => a + b, 0) / nonZero.length) : 0;
    byId("td-weekly-avg").textContent = nonZero.length ? `Average: ${avg.toFixed(1)}%` : "Average: —";

    const canvas = byId("td-weekly-chart");
    if (!canvas || !window.Chart) return;
    if (weeklyChart) {
        weeklyChart.destroy();
        weeklyChart = null;
    }

    const ctx = canvas.getContext("2d");
    const barGrad = ctx.createLinearGradient(0, 0, 0, 210);
    barGrad.addColorStop(0, "rgba(79, 156, 255, 0.85)");
    barGrad.addColorStop(1, "rgba(59, 130, 246, 0.16)");

    const isLight = document.body.dataset.overviewTheme === "light";
    const tickColor = isLight ? "#64748b" : "#93a4be";
    const gridColor = isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(148, 163, 184, 0.12)";

    weeklyChart = new window.Chart(ctx, {
        data: {
            labels: days.map((d) => d.label),
            datasets: [
                {
                    type: "bar",
                    label: "Attendance %",
                    data: values,
                    backgroundColor: barGrad,
                    borderColor: "rgba(125, 211, 252, 0.55)",
                    borderWidth: 1,
                    borderRadius: 8,
                    barThickness: 28
                },
                {
                    type: "line",
                    label: "Trend",
                    data: values,
                    borderColor: "#7dd3fc",
                    borderWidth: 2.4,
                    tension: 0.42,
                    pointRadius: 4,
                    pointBackgroundColor: "#38bdf8",
                    pointBorderColor: "#ffffff",
                    pointBorderWidth: 1.5,
                    fill: false
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: { label: (item) => `${item.raw}%` }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                        color: tickColor,
                        font: { size: 11 },
                        callback: (v) => `${v}%`
                    },
                    grid: { color: gridColor }
                },
                x: {
                    ticks: { color: tickColor, font: { size: 11 } },
                    grid: { display: false }
                }
            }
        }
    });
}

function renderClassOverview(classes = [], fallbackRate = 0) {
    const target = byId("td-class-overview");
    target.replaceChildren();
    if (!classes.length) {
        const empty = document.createElement("p");
        empty.className = "td-empty-copy";
        empty.textContent = "No classes assigned yet.";
        target.append(empty);
        return;
    }

    for (const cls of classes.slice(0, 5)) {
        const rate = cls.attendance_rate !== undefined && cls.attendance_rate !== null
            ? Number(cls.attendance_rate)
            : Number(fallbackRate || 0);
        const pctText = `${rate.toFixed(1)}%`;

        const row = document.createElement("div");
        row.className = "td-class-row";

        const meta = document.createElement("div");
        meta.className = "td-class-meta";
        const name = document.createElement("strong");
        name.textContent = cls.name || "Class";
        const sub = document.createElement("small");
        sub.textContent = `${pctText} attendance rate`;
        meta.append(name, sub);

        const right = document.createElement("div");
        right.className = "td-class-right";
        const pct = document.createElement("span");
        pct.className = "td-class-pct";
        pct.textContent = pctText;
        const bar = document.createElement("div");
        bar.className = "td-class-bar";
        const fill = document.createElement("span");
        fill.style.width = `${Math.max(0, Math.min(100, rate))}%`;
        bar.append(fill);
        right.append(pct, bar);

        row.append(meta, right);
        target.append(row);
    }
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    const retry = byId("teacher-dashboard-retry");
    const error = byId("teacher-dashboard-error");
    const empty = byId("teacher-dashboard-empty");
    const stats = byId("teacher-dashboard-stats");
    const summary = byId("teacher-dashboard-summary");
    retry.disabled = true;
    error.hidden = true;
    empty.hidden = true;
    stats.hidden = true;
    summary.hidden = true;
    byId("teacher-dashboard-loading").hidden = false;

    const weekDays = getCurrentWorkweek();
    try {
        const [dashRes, sessionsRes, weekRes] = await Promise.all([
            apiRequest("/dashboard"),
            apiRequest("/sessions?limit=12").catch(() => ({ data: { items: [] } })),
            apiRequest(`/attendance?from=${weekDays[0].iso}&to=${weekDays[4].iso}&limit=500`).catch(() => ({ data: { items: [] } }))
        ]);

        const data = dashRes.data || {};
        const rate = Number(data.attendance_percentage ?? 0);
        byId("teacher-classes-count").textContent = String(data.total_classes ?? 0);
        byId("teacher-students-count").textContent = String(data.total_students ?? 0);
        byId("td-students-mini-pill").textContent = String(data.total_students ?? 0);
        byId("teacher-attendance-rate").textContent = `${rate.toFixed(1)}%`;
        byId("teacher-sessions-count").textContent = String(data.sessions_this_week ?? 0);
        byId("teacher-dashboard-date").textContent = data.date || "";
        byId("teacher-recorded-count").textContent = String(data.recorded ?? 0);
        byId("teacher-unrecorded-count").textContent = String(data.unrecorded ?? 0);

        const ring = byId("td-attendance-ring-arc");
        if (ring) {
            ring.style.strokeDashoffset = String(RING_CIRC * (1 - Math.max(0, Math.min(100, rate)) / 100));
        }

        const hasClasses = Number(data.total_classes) > 0;
        empty.hidden = hasClasses;
        stats.hidden = !hasClasses;
        summary.hidden = !hasClasses;

        if (hasClasses) {
            renderTodaySessions(sessionsRes?.data?.items || []);
            renderWeeklyTrend(weekRes?.data?.items || [], weekDays);
        }
    } catch (requestError) {
        byId("teacher-dashboard-error-message").textContent = requestError.message;
        error.hidden = false;
    } finally {
        loading = false;
        retry.disabled = false;
        byId("teacher-dashboard-loading").hidden = true;
    }
}

if (initPage(["teacher"])) {
    initDarkChrome({
        pageKey: "teacher-dashboard",
        rootKey: "",
        rootFallback: "Teacher Overview",
        currentKey: "navOverview",
        currentFallback: "Overview"
    });
    document.title = "Teacher Dashboard · Attendance Tracker";
    byId("teacher-dashboard-retry").addEventListener("click", loadDashboard);
    window.addEventListener("attendance:pagewillchange", () => {
        if (weeklyChart) {
            weeklyChart.destroy();
            weeklyChart = null;
        }
    }, { once: true });
    loadDashboard();
}
