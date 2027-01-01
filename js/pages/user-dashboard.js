// Live Student User Dashboard with KPIs, upcoming sessions, summary doughnut, recent attendance, and classes.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { initDarkChrome } from "../components/dark-chrome.js";
import { translate } from "../core/i18n.js";

const MINI_CIRC = 2 * Math.PI * 25;
const DONUT_CIRC = 2 * Math.PI * 70;

function byId(id) {
    return document.getElementById(id);
}

function formatMethod(method) {
    const map = {
        qr: "QR Check-in",
        face: "Face Kiosk",
        code: "Code Check-in",
        manual: "Manual"
    };
    return map[String(method || "manual").toLowerCase()] || "Manual";
}

function formatTimeRange(start, end) {
    const startDate = new Date(start);
    const endDate = new Date(end);
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    let dayLabel = startDate.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    if (startDate.toDateString() === today.toDateString()) dayLabel = "Today";
    else if (startDate.toDateString() === tomorrow.toDateString()) dayLabel = "Tomorrow";

    const fmt = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return `${dayLabel} · ${fmt(startDate)} – ${fmt(endDate)}`;
}

function renderKpis(attendance = {}) {
    const present = Number(attendance.present || 0);
    const late = Number(attendance.late || 0);
    const absent = Number(attendance.absent || 0);
    const total = Math.max(1, present + late + absent);
    const hasRate = attendance.rate !== null && attendance.rate !== undefined;
    const rate = hasRate ? Number(attendance.rate) : 0;
    const rateLabel = hasRate ? `${rate.toFixed(1)}%` : "--%";

    byId("ud-rate-value").textContent = rateLabel;
    byId("ud-mini-ring-text").textContent = rateLabel;
    byId("ud-donut-rate").textContent = rateLabel;
    byId("ud-present-value").textContent = String(present);
    byId("ud-late-value").textContent = String(late);
    byId("ud-absent-value").textContent = String(absent);
    byId("ud-pill-present-val").textContent = String(present);
    byId("ud-pill-late-val").textContent = String(late);
    byId("ud-pill-absent-val").textContent = String(absent);

    const miniArc = byId("ud-mini-ring-arc");
    if (miniArc) {
        const offset = MINI_CIRC * (1 - Math.max(0, Math.min(100, rate)) / 100);
        miniArc.style.strokeDashoffset = String(offset);
    }

    byId("ud-bar-present").style.width = `${Math.round((present / total) * 100)}%`;
    byId("ud-bar-late").style.width = `${Math.round((late / total) * 100)}%`;
    byId("ud-bar-absent").style.width = `${Math.round((absent / total) * 100)}%`;

    // Segmented doughnut
    const rawTotal = present + late + absent;
    const pLen = rawTotal ? (present / rawTotal) * DONUT_CIRC : 0;
    const lLen = rawTotal ? (late / rawTotal) * DONUT_CIRC : 0;
    const aLen = rawTotal ? (absent / rawTotal) * DONUT_CIRC : 0;

    const pSeg = byId("ud-donut-present");
    const lSeg = byId("ud-donut-late");
    const aSeg = byId("ud-donut-absent");
    pSeg.setAttribute("stroke-dasharray", `${pLen} ${DONUT_CIRC}`);
    pSeg.setAttribute("stroke-dashoffset", "0");
    lSeg.setAttribute("stroke-dasharray", `${lLen} ${DONUT_CIRC}`);
    lSeg.setAttribute("stroke-dashoffset", String(-pLen));
    aSeg.setAttribute("stroke-dasharray", `${aLen} ${DONUT_CIRC}`);
    aSeg.setAttribute("stroke-dashoffset", String(-(pLen + lLen)));
}

function renderUpcomingSessions(openSessions = [], scheduledSessions = []) {
    const container = byId("ud-upcoming-sessions");
    container.replaceChildren();
    const merged = [
        ...openSessions.map((s) => ({ ...s, _open: true })),
        ...scheduledSessions
            .filter((s) => s.status === "scheduled" && !openSessions.some((o) => String(o.id) === String(s.id)))
            .map((s) => ({ ...s, _open: false }))
    ].slice(0, 4);

    if (!merged.length) {
        const empty = document.createElement("p");
        empty.className = "ud-empty-copy";
        empty.textContent = translate("noOpenSessions") || "No upcoming sessions right now.";
        container.append(empty);
        return;
    }

    for (const session of merged) {
        const item = document.createElement("div");
        item.className = "ud-session-item";

        const info = document.createElement("div");
        info.className = "ud-session-info";
        const title = document.createElement("strong");
        title.textContent = session.class?.name || translate("className") || "Class";
        const time = document.createElement("small");
        time.textContent = formatTimeRange(session.start_time, session.end_time);
        info.append(title, time);

        const right = document.createElement("div");
        right.className = "ud-session-right";
        if (session._open) {
            const pill = document.createElement("span");
            pill.className = "ud-status-pill ud-status-open";
            pill.textContent = "Open now";
            const link = document.createElement("a");
            link.className = "button ud-checkin-btn";
            link.href = `./check-in.html?session_id=${encodeURIComponent(session.id)}`;
            link.textContent = "Check in";
            right.append(pill, link);
        } else {
            const pill = document.createElement("span");
            pill.className = "ud-status-pill ud-status-scheduled";
            pill.textContent = "⏱ Scheduled";
            right.append(pill);
        }

        item.append(info, right);
        container.append(item);
    }
}

function renderRecentAttendance(records = []) {
    const container = byId("ud-recent-attendance");
    container.replaceChildren();
    if (!records.length) {
        const empty = document.createElement("p");
        empty.className = "ud-empty-copy";
        empty.textContent = "No recent attendance records yet.";
        container.append(empty);
        return;
    }

    for (const rec of records.slice(0, 5)) {
        const row = document.createElement("div");
        row.className = "ud-recent-row";

        const cls = document.createElement("span");
        cls.className = "ud-recent-class";
        cls.textContent = rec.class_name || rec.class?.name || "Class";

        const dt = document.createElement("span");
        dt.className = "ud-recent-date";
        const rawDate = rec.attendance_date || rec.checked_in_at || rec.created_at;
        dt.textContent = rawDate ? new Date(rawDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";

        const method = document.createElement("span");
        method.className = "ud-recent-method";
        method.textContent = formatMethod(rec.method);

        const status = document.createElement("span");
        const st = String(rec.status || "").toLowerCase();
        if (st === "present" || st === "p") {
            status.className = "ud-pill ud-pill-present";
            status.textContent = `✓ ${translate("present") || "Present"}`;
        } else if (st === "late" || st === "t") {
            status.className = "ud-pill ud-pill-late";
            status.textContent = `⏱ ${translate("late") || "Late"}`;
        } else {
            status.className = "ud-pill ud-pill-absent";
            status.textContent = `✕ ${translate("absent") || "Absent"}`;
        }

        row.append(cls, dt, method, status);
        container.append(row);
    }
}

function renderMyClasses(classes = []) {
    const container = byId("ud-my-classes");
    byId("ud-classes-count").textContent = `${classes.length} enrolled`;
    container.replaceChildren();
    if (!classes.length) {
        const empty = document.createElement("p");
        empty.className = "ud-empty-copy";
        empty.textContent = translate("noSubjectsYet") || "No classes enrolled yet.";
        container.append(empty);
        return;
    }

    for (const cls of classes) {
        const item = document.createElement("div");
        item.className = "ud-class-item";

        const name = document.createElement("strong");
        name.textContent = cls.name || "Class";
        const subject = document.createElement("small");
        subject.textContent = cls.subject || "";

        const rateVal = cls.attendance?.rate !== null && cls.attendance?.rate !== undefined
            ? Math.round(Number(cls.attendance.rate))
            : 0;

        const barRow = document.createElement("div");
        barRow.className = "ud-class-bar-row";
        const bar = document.createElement("div");
        bar.className = "ud-class-bar";
        const fill = document.createElement("span");
        fill.style.width = `${Math.max(0, Math.min(100, rateVal))}%`;
        bar.append(fill);

        const pct = document.createElement("span");
        pct.className = "ud-class-rate";
        pct.textContent = cls.attendance?.rate === null || cls.attendance?.rate === undefined ? "--" : `${rateVal}%`;

        barRow.append(bar, pct);
        item.append(name, subject, barRow);
        container.append(item);
    }
}

async function loadUserDashboard() {
    try {
        const [dashRes, scheduledRes, recentRes] = await Promise.all([
            apiRequest("/reports/student-dashboard"),
            apiRequest("/sessions?status=scheduled&limit=8").catch(() => ({ data: { items: [] } })),
            apiRequest("/attendance?limit=5").catch(() => ({ data: { items: [] } }))
        ]);
        const data = dashRes.data || {};
        renderKpis(data.attendance || {});
        renderUpcomingSessions(data.open_sessions || [], scheduledRes?.data?.items || []);
        renderRecentAttendance(recentRes?.data?.items || []);
        renderMyClasses(data.classes || []);
    } catch {
        renderKpis({ present: 0, late: 0, absent: 0, rate: null });
        renderUpcomingSessions([], []);
        renderRecentAttendance([]);
        renderMyClasses([]);
    }
}

if (initPage(["user", "student"])) {
    initDarkChrome({
        pageKey: "user-dashboard",
        rootKey: "studentOverviewEyebrow",
        rootFallback: "Your Attendance",
        currentKey: "navStudentDashboard",
        currentFallback: "My dashboard"
    });
    document.title = "User Dashboard · Attendance Tracker";
    loadUserDashboard();
}
