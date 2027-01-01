// Load scoped attendance reports and export the selected dataset.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let summaryPage = 1;
let summaryPages = 1;
let summaryRows = [];
let monthlyData = null;
let summaryTotals = null;
let sortKey = "student_code";
let sortDirection = 1;
let summaryLoading = false;
let monthlyLoading = false;

const byId = (id) => document.getElementById(id);
const t = (key) => translate(key);

function node(tag, value = "", className = "") {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
}

function currentSummaryQuery(includePage = true) {
    const params = new URLSearchParams();
    const from = byId("summary-from").value;
    const to = byId("summary-to").value;
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (includePage) {
        params.set("page", String(summaryPage));
        params.set("limit", "100");
    }
    return params;
}

function normalizeStudentSummary(student) {
    return {
        ...student,
        student_code: student.student_id,
        gender: student.gender || null,
        class_names: Array.isArray(student.class_names) ? student.class_names.join(", ") : (student.class_names || ""),
        attendance_methods: Array.isArray(student.attendance_methods) ? student.attendance_methods : [],
        excused: Number(student.excused) || 0,
        rate: Number(student.total) ? Number(student.attendance_rate) : null
    };
}

function normalizeTotals(totals) {
    const total = Number(totals.total_records) || 0;
    const present = Number(totals.present) || 0;
    const late = Number(totals.late) || 0;
    const absent = Number(totals.absent) || 0;
    const excused = Number(totals.excused) || 0;
    return {
        present,
        late,
        absent,
        excused,
        total,
        rate: total > excused ? ((present + late) / (total - excused)) * 100 : null
    };
}

function setSummaryState(state) {
    byId("summary-loading").hidden = state !== "loading";
    byId("summary-error").hidden = state !== "error";
    byId("summary-empty").hidden = state !== "empty";
    byId("summary-table-wrap").hidden = state !== "data";
    byId("summary-pagination").hidden = state !== "data" || summaryPages <= 1;
}

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let rpCleanupController = null;
let rpTheme = "dark";

function isDarkRp() {
    return rpTheme !== "light";
}

function updateRpThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkRp();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyRpTheme(theme) {
    rpTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "reports") {
        document.body.dataset.overviewTheme = rpTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, rpTheme);
    updateRpThemeIcon();
}

function updateRpBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "reports") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("navReports") || "Reports";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "rp-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "rp-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "rp-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceRpTopbar(signal) {
    updateRpBreadcrumb();

    const bell = document.querySelector(".topbar-notifications");
    if (bell) {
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

    const langBtn = document.getElementById("language-toggle");
    if (langBtn && langBtn.dataset.rpEnhanced !== "true") {
        langBtn.dataset.rpEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="rp-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="rp-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "reports") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyRpTheme(isDarkRp() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateRpThemeIcon();
}

function cleanupRpChrome() {
    rpCleanupController?.abort();
    rpCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.rpEnhanced;
}

function rateCell(rate) {
    const cell = node("td");
    const value = rate === null ? "—" : `${Number(rate).toFixed(1)}%`;
    const label = node("span", value, "rate-value");
    cell.append(label);
    if (rate !== null) {
        const track = node("span", "", "rate-track");
        const fill = node("span", "", "rate-fill");
        fill.style.width = `${Math.max(0, Math.min(100, Number(rate) || 0))}%`;
        track.append(fill);
        cell.append(track);
    }
    return cell;
}

function methodLabel(method) {
    return ({
        manual: t("manual"),
        code: t("code"),
        qr: t("qr"),
        face: t("faceMethod"),
        face_manual_confirm: t("faceManualConfirm")
    })[method] || method || t("notAvailable");
}

function renderSummary(rows) {
    const body = byId("summary-table-body");
    body.replaceChildren();
    const sortedRows = [...rows].sort((left, right) => {
        const leftValue = left[sortKey] ?? "";
        const rightValue = right[sortKey] ?? "";
        const result = typeof leftValue === "number" && typeof rightValue === "number"
            ? leftValue - rightValue
            : String(leftValue).localeCompare(String(rightValue));
        return result * sortDirection;
    });
    for (const student of sortedRows) {
        const row = node("tr");
        const code = student.student_code || student.id;
        const details = node("button", t("details"), "button button-quiet button-small");
        details.type = "button";
        details.addEventListener("click", () => loadStudentDetails(student.id, student.full_name));
        row.append(
            node("td", code),
            node("td", student.full_name),
            node("td", student.gender || t("notAvailable")),
            node("td", student.class_names || t("notAvailable")),
            node("td", student.attendance_methods.length
                ? [...new Set(student.attendance_methods)].map(methodLabel).join(", ")
                : t("notAvailable")),
            node("td", String(student.present)),
            node("td", String(student.late)),
            node("td", String(student.absent)),
            node("td", String(student.excused)),
            node("td", String(student.total)),
            rateCell(student.rate),
            (() => { const cell = node("td"); cell.append(details); return cell; })()
        );
        body.append(row);
    }
}

function renderSummaryStats() {
    const target = byId("summary-stats");
    target.replaceChildren();
    if (!summaryTotals) return;
    for (const key of ["present", "late", "absent", "excused", "total", "rate"]) {
        const card = node("article", "", "report-stat-card");
        card.append(node("span", key === "rate" ? t("attendanceRate") : t(key), "field-hint"));
        card.append(node("strong", key === "rate"
            ? (summaryTotals.rate === null ? "—" : `${Number(summaryTotals.rate).toFixed(1)}%`)
            : String(summaryTotals[key])));
        target.append(card);
    }
}

async function loadSummary() {
    if (summaryLoading) return;
    summaryLoading = true;
    const submitButton = byId("summary-filters").querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    setSummaryState("loading");
    byId("summary-error-message").textContent = "";
    try {
        const response = await apiRequest(`/reports?${currentSummaryQuery()}`);
        summaryRows = (response.data.students || []).map(normalizeStudentSummary);
        summaryTotals = normalizeTotals(response.data.totals || {});
        summaryPage = 1;
        summaryPages = 1;
        renderSummary(summaryRows);
        renderSummaryStats();
        byId("summary-page-label").textContent = `${t("page")} ${summaryPage} ${t("of")} ${summaryPages}`;
        byId("summary-previous").disabled = summaryPage <= 1;
        byId("summary-next").disabled = summaryPage >= summaryPages;
        setSummaryState(summaryRows.length ? "data" : "empty");
    } catch (error) {
        byId("summary-error-message").textContent = error.message;
        setSummaryState("error");
    } finally {
        summaryLoading = false;
        if (submitButton) submitButton.disabled = false;
    }
}

async function loadStudentDetails(studentId, name) {
    const trigger = document.activeElement;
    if (trigger instanceof HTMLButtonElement) trigger.disabled = true;
    try {
        const params = currentSummaryQuery(false);
        const response = await apiRequest(`/reports/student/${encodeURIComponent(studentId)}?${params}`);
        const data = response.data;
        const studentSummary = {
            ...data.summary,
            excused: Number(data.summary.excused) || 0,
            total: Number(data.summary.total) || 0,
            rate: Number(data.summary.total) ? Number(data.summary.attendance_rate) : null
        };
        byId("student-report-subtitle").textContent = `${data.student.full_name || name} · ${data.student.student_id || data.student.id}`;
        const summary = byId("student-report-summary");
        summary.replaceChildren();
        for (const key of ["present", "late", "absent", "excused", "total", "rate"]) {
            const stat = node("div", "", "report-detail-stat");
            stat.append(node("span", key === "rate" ? t("attendanceRate") : t(key), "field-hint"));
            stat.append(node("strong", key === "rate"
                ? (studentSummary.rate === null ? "—" : `${Number(studentSummary.rate).toFixed(1)}%`)
                : String(studentSummary[key] ?? 0)));
            summary.append(stat);
        }
        const history = byId("student-report-history");
        history.replaceChildren();
        for (const item of data.history || []) {
            history.append(makeHistoryRow({
                date: item.attendance_date,
                status: ({ Present: "P", Late: "T", Absent: "U", Excused: "E" })[item.status] || item.status,
                class_name: item.class_name,
                method: item.method
            }));
        }
        byId("student-report-dialog").showModal();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        if (trigger instanceof HTMLButtonElement) trigger.disabled = false;
    }
}

function makeHistoryRow(item) {
    const method = methodLabel(item.method);
    const row = node("tr");
    row.append(
        node("td", item.date),
        node("td", item.class_name || t("notAvailable")),
        node("td", `${item.status} · ${t(({ P: "present", T: "late", U: "absent", E: "excused" })[item.status])}`),
        node("td", method)
    );
    return row;
}

function setMonthlyState(state) {
    byId("monthly-loading").hidden = state !== "loading";
    byId("monthly-error").hidden = state !== "error";
    byId("monthly-empty").hidden = state !== "empty";
    byId("monthly-table-wrap").hidden = state !== "data";
}

function renderMonthly(data) {
    const head = byId("monthly-table-head");
    const body = byId("monthly-table-body");
    const foot = byId("monthly-table-foot");
    head.replaceChildren();
    body.replaceChildren();
    foot.replaceChildren();
    const header = node("tr");
    header.append(node("th", t("studentCode"), "sticky-column sticky-id"));
    header.append(node("th", t("student"), "sticky-column sticky-name"));
    for (const day of data.days) {
        const cell = node("th", String(day.day), [
            "monthly-day-heading",
            day.is_weekend ? "is-weekend" : "",
            day.is_holiday ? "is-holiday" : ""
        ].filter(Boolean).join(" "));
        cell.title = day.holiday_name || day.date;
        cell.scope = "col";
        header.append(cell);
    }
    for (const key of ["present", "late", "absent", "excused", "total", "rate"]) {
        header.append(node("th", key === "rate" ? t("attendanceRate") : t(key), "is-numeric"));
    }
    head.append(header);
    for (const student of data.students) {
        const row = node("tr");
        row.append(node("td", student.student_code || student.id, "sticky-column sticky-id"));
        row.append(node("td", student.full_name, "sticky-column sticky-name"));
        for (const day of data.days) {
            const status = student.days[day.date] || "";
            const cell = node("td", status, `monthly-status-cell ${status ? `status-${status}` : ""} ${day.is_weekend ? "is-weekend" : ""} ${day.is_holiday ? "is-holiday" : ""}`);
            if (day.holiday_name) cell.title = day.holiday_name;
            row.append(cell);
        }
        for (const key of ["present", "late", "absent", "excused", "total"]) row.append(node("td", String(student[key]), "is-numeric"));
        row.append(rateCell(student.rate));
        body.append(row);
    }
    const totalRow = node("tr", "", "monthly-total-row");
    totalRow.append(node("th", t("total"), "sticky-column sticky-id"));
    totalRow.append(node("th", "", "sticky-column sticky-name"));
    for (const day of data.days) {
        const count = data.students.reduce((sum, student) => sum + (student.days[day.date] ? 1 : 0), 0);
        totalRow.append(node("td", count ? String(count) : "", "is-numeric"));
    }
    for (const key of ["present", "late", "absent", "excused", "total"]) {
        totalRow.append(node("td", String(data.totals[key] || 0), "is-numeric"));
    }
    totalRow.append(node("td", "", "is-numeric"));
    foot.append(totalRow);
}

async function loadMonthly() {
    if (monthlyLoading) return;
    const month = byId("monthly-month").value;
    const classId = byId("monthly-class").value;
    if (!month || !classId) {
        showToast(t(!month ? "selectMonth" : "selectClass"), "error");
        return;
    }
    monthlyLoading = true;
    const submitButton = byId("monthly-filters").querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    setMonthlyState("loading");
    byId("monthly-error-message").textContent = "";
    try {
        const query = new URLSearchParams({ class_id: classId, month });
        const response = await apiRequest(`/reports/monthly-sheet?${query}`);
        monthlyData = response.data;
        renderMonthly(monthlyData);
        setMonthlyState(monthlyData.students.length ? "data" : "empty");
    } catch (error) {
        byId("monthly-error-message").textContent = error.message;
        setMonthlyState("error");
    } finally {
        monthlyLoading = false;
        if (submitButton) submitButton.disabled = false;
    }
}

function summaryExportRows(items, totals) {
    return [
        ...items.map((item) => ({
            [t("studentCode")]: item.student_code || item.id,
            [t("student")]: item.full_name,
            [t("gender")]: item.gender || "",
            [t("className")]: item.class_names || "",
            [t("attendanceMethod")]: item.attendance_methods.map(methodLabel).join(", "),
            [t("present")]: item.present,
            [t("late")]: item.late,
            [t("absent")]: item.absent,
            [t("excused")]: item.excused,
            [t("total")]: item.total,
            [t("attendanceRate")]: item.rate === null ? "" : `${Number(item.rate).toFixed(2)}%`
        })),
        {
            [t("studentCode")]: "",
            [t("student")]: t("total"),
            [t("gender")]: "",
            [t("className")]: "",
            [t("attendanceMethod")]: "",
            [t("present")]: totals.present,
            [t("late")]: totals.late,
            [t("absent")]: totals.absent,
            [t("excused")]: totals.excused,
            [t("total")]: totals.total,
            [t("attendanceRate")]: totals.rate === null ? "" : `${Number(totals.rate).toFixed(2)}%`
        }
    ];
}

function monthlyExportRows(data) {
    const rows = data.students.map((student) => {
        const row = {
            [t("studentCode")]: student.student_code || student.id,
            [t("student")]: student.full_name,
            [t("gender")]: student.gender || ""
        };
        for (const day of data.days) {
            const suffix = day.is_holiday ? ` (${t("holiday")})` : day.is_weekend ? ` (${t("weekend")})` : "";
            row[`${day.date}${suffix}`] = student.days[day.date] || "";
        }
        for (const key of ["present", "late", "absent", "excused", "total"]) row[t(key)] = student[key];
        row[t("attendanceRate")] = student.rate === null ? "" : `${Number(student.rate).toFixed(2)}%`;
        return row;
    });
    const totalRow = { [t("studentCode")]: "", [t("student")]: t("total"), [t("gender")]: "" };
    for (const day of data.days) {
        const suffix = day.is_holiday ? ` (${t("holiday")})` : day.is_weekend ? ` (${t("weekend")})` : "";
        totalRow[`${day.date}${suffix}`] = data.students.reduce(
            (count, student) => count + (student.days[day.date] ? 1 : 0),
            0
        );
    }
    for (const key of ["present", "late", "absent", "excused", "total"]) totalRow[t(key)] = data.totals[key];
    const eligible = data.totals.total - data.totals.excused;
    totalRow[t("attendanceRate")] = eligible
        ? `${(((data.totals.present + data.totals.late) / eligible) * 100).toFixed(2)}%`
        : "";
    rows.push(totalRow);
    return rows;
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = node("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportExcel(rows, filename) {
    if (!window.XLSX) throw new Error(t("exportLibraryUnavailable"));
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(rows), "Attendance");
    window.XLSX.writeFile(workbook, filename);
}

function exportPdf(rows, filename, title) {
    if (!window.jspdf?.jsPDF) throw new Error(t("exportLibraryUnavailable"));
    const document = new window.jspdf.jsPDF({ orientation: "landscape" });
    document.text(title, 14, 14);
    const headers = Object.keys(rows[0] || {});
    if (!headers.length) throw new Error(t("reportsEmpty"));
    document.autoTable({
        head: [headers],
        body: rows.map((row) => headers.map((header) => String(row[header] ?? ""))),
        startY: 20,
        styles: { fontSize: 7, cellPadding: 1.5 },
        headStyles: { fillColor: [39, 91, 135] }
    });
    document.save(filename);
}

async function exportData(kind) {
    const [scope, format] = kind.split("-");
    const button = document.querySelector(`[data-export="${kind}"]`);
    if (button) button.disabled = true;
    try {
        let rows;
        let filename;
        let title;
        if (format === "csv") {
            let params;
            if (scope === "summary") {
                params = currentSummaryQuery(false);
                filename = "attendance-report.csv";
            } else {
                const month = byId("monthly-month").value;
                if (!month) throw new Error(t("selectMonth"));
                const [year, monthNumber] = month.split("-").map(Number);
                const lastDay = new Date(year, monthNumber, 0).getDate();
                params = new URLSearchParams({ from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` });
                filename = `attendance-${month}.csv`;
            }
            const response = await apiRequest(`/reports/export?${params}`, { responseType: "blob" });
            if (!response.data?.size) throw new Error(t("reportsEmpty"));
            downloadBlob(response.data, filename);
            return;
        }
        if (scope === "summary") {
            if (!summaryRows.length || !summaryTotals) throw new Error(t("reportsEmpty"));
            rows = summaryExportRows(summaryRows, summaryTotals);
            filename = "student-attendance-summary";
            title = t("studentSummaryReport");
        } else {
            if (!monthlyData?.students?.length) throw new Error(t("reportsEmpty"));
            rows = monthlyExportRows(monthlyData);
            filename = `attendance-${monthlyData.month}`;
            title = monthlyData.month;
        }
        if (!rows.length) throw new Error(t("reportsEmpty"));
        if (format === "xlsx") exportExcel(rows, `${filename}.xlsx`);
        else exportPdf(rows, `${filename}.pdf`, title);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        if (button) button.disabled = false;
    }
}

async function init() {
    if (!initPage(["admin", "teacher"])) return;
    rpCleanupController?.abort();
    rpCleanupController = new AbortController();
    const { signal } = rpCleanupController;

    applyRpTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceRpTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupRpChrome, { once: true, signal });

    byId("summary-class").closest("label").hidden = true;
    byId("summary-status").closest("label").hidden = true;
    const today = new Date();
    const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    byId("summary-from").value = localDate(new Date(today.getFullYear(), today.getMonth(), 1));
    byId("summary-to").value = localDate(today);
    byId("monthly-month").value = localDate(today).slice(0, 7);
    byId("summary-filters").addEventListener("submit", (event) => {
        event.preventDefault();
        summaryPage = 1;
        loadSummary();
    });
    byId("monthly-filters").addEventListener("submit", (event) => {
        event.preventDefault();
        loadMonthly();
    });
    byId("summary-retry").addEventListener("click", loadSummary);
    byId("monthly-retry").addEventListener("click", loadMonthly);
    byId("summary-previous").addEventListener("click", () => { summaryPage = Math.max(1, summaryPage - 1); loadSummary(); });
    byId("summary-next").addEventListener("click", () => { summaryPage = Math.min(summaryPages, summaryPage + 1); loadSummary(); });
    document.querySelectorAll("[data-sort]").forEach((button) => {
        button.addEventListener("click", () => {
            if (sortKey === button.dataset.sort) sortDirection *= -1;
            else {
                sortKey = button.dataset.sort;
                sortDirection = 1;
            }
            renderSummary(summaryRows);
        });
    });
    document.querySelectorAll("[data-export]").forEach((button) => {
        button.addEventListener("click", () => exportData(button.dataset.export));
    });
    byId("close-student-report").addEventListener("click", () => byId("student-report-dialog").close());
    byId("done-student-report").addEventListener("click", () => byId("student-report-dialog").close());
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "reports") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "reports") return;
            updateRpBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderSummary(summaryRows);
        if (monthlyData) renderMonthly(monthlyData);
    }, { signal });
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        const classResponse = await apiRequest("/classes");
        const classes = classResponse.data.items || classResponse.data.classes || [];
        const classSelect = byId("monthly-class");
        for (const item of classes) {
            const option = document.createElement("option");
            option.value = String(item.id);
            option.textContent = `${item.name}${item.subject ? ` · ${item.subject}` : ""}`;
            classSelect.append(option);
        }
        await loadSummary();
    } catch (error) {
        byId("summary-error-message").textContent = error.message;
        setSummaryState("error");
    }
}

init();
