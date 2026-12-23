// Load scoped attendance reports and export the selected dataset.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let summaryPage = 1;
let summaryPages = 1;
let summaryRows = [];
let monthlyData = null;
let classes = [];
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
    const classId = byId("summary-class").value;
    const from = byId("summary-from").value;
    const to = byId("summary-to").value;
    const status = byId("summary-status").value;
    if (classId) params.set("class_id", classId);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (status) params.set("status", status);
    if (includePage) {
        params.set("page", String(summaryPage));
        params.set("limit", "100");
    }
    return params;
}

function currentMonthlyQuery() {
    const params = new URLSearchParams({
        class_id: byId("monthly-class").value,
        month: byId("monthly-month").value
    });
    return params;
}

function setSummaryState(state) {
    byId("summary-loading").hidden = state !== "loading";
    byId("summary-error").hidden = state !== "error";
    byId("summary-empty").hidden = state !== "empty";
    byId("summary-table-wrap").hidden = state !== "data";
    byId("summary-pagination").hidden = state !== "data" || summaryPages <= 1;
}

function rateCell(rate) {
    const cell = node("td");
    const value = rate === null ? "—" : `${Number(rate).toFixed(1)}%`;
    const label = node("span", value, "rate-value");
    const track = node("span", "", "rate-track");
    const fill = node("span", "", "rate-fill");
    fill.style.width = `${Math.max(0, Math.min(100, Number(rate) || 0))}%`;
    track.append(fill);
    cell.append(label, track);
    return cell;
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
    setSummaryState("loading");
    byId("summary-error-message").textContent = "";
    try {
        const response = await apiRequest(`/reports/student-summary?${currentSummaryQuery()}`);
        summaryRows = response.data.items || [];
        summaryTotals = response.data.totals || null;
        summaryPage = response.data.page || 1;
        summaryPages = Math.max(1, response.data.total_pages || 1);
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
    }
}

async function loadStudentDetails(studentId, name) {
    try {
        const response = await apiRequest(`/reports/student/${encodeURIComponent(studentId)}`);
        const data = response.data;
        byId("student-report-subtitle").textContent = `${name} · ${data.student.student_code || data.student.id}`;
        const summary = byId("student-report-summary");
        summary.replaceChildren();
        for (const key of ["present", "late", "absent", "excused", "total", "rate"]) {
            const stat = node("div", "", "report-detail-stat");
            stat.append(node("span", key === "rate" ? t("attendanceRate") : t(key), "field-hint"));
            stat.append(node("strong", key === "rate"
                ? (data.summary.rate === null ? "—" : `${Number(data.summary.rate).toFixed(1)}%`)
                : String(data.summary[key])));
            summary.append(stat);
        }
        const history = byId("student-report-history");
        history.replaceChildren();
        for (const item of data.attendance_dates || []) {
            history.append(makeHistoryRow(item));
        }
        byId("student-report-dialog").showModal();
    } catch (error) {
        showToast(error.message, "error");
    }
}

function makeHistoryRow(item) {
    const row = node("tr");
    row.append(
        node("td", item.date),
        node("td", item.class_name || t("notAvailable")),
        node("td", `${item.status} · ${t(({ P: "present", T: "late", U: "absent", E: "excused" })[item.status])}`),
        node("td", item.method || t("notAvailable"))
    );
    return row;
}

function populateClassSelects() {
    for (const id of ["summary-class", "monthly-class"]) {
        const select = byId(id);
        const selected = select.value;
        while (select.options.length > 1) select.remove(1);
        for (const classRecord of classes) {
            select.add(new Option(`${classRecord.name} · ${classRecord.subject}`, classRecord.id));
        }
        if (classes.some((item) => item.id === selected)) select.value = selected;
    }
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
    if (!byId("monthly-class").value || !byId("monthly-month").value) {
        showToast(t("selectClassAndMonth"), "error");
        return;
    }
    monthlyLoading = true;
    setMonthlyState("loading");
    byId("monthly-error-message").textContent = "";
    try {
        const response = await apiRequest(`/reports/monthly-sheet?${currentMonthlyQuery()}`);
        monthlyData = response.data;
        renderMonthly(monthlyData);
        setMonthlyState(monthlyData.students.length ? "data" : "empty");
    } catch (error) {
        byId("monthly-error-message").textContent = error.message;
        setMonthlyState("error");
    } finally {
        monthlyLoading = false;
    }
}

function summaryExportRows(items, totals) {
    return [
        ...items.map((item) => ({
            [t("studentCode")]: item.student_code || item.id,
            [t("student")]: item.full_name,
            [t("gender")]: item.gender || "",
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

function downloadCsv(rows, filename) {
    if (!rows.length) throw new Error(t("reportsEmpty"));
    const headers = Object.keys(rows[0]);
    const quote = (value) => {
        let text = String(value ?? "");
        if (typeof value === "string" && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows.map((row) => headers.map((header) => row[header]))]
        .map((row) => row.map(quote).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, filename);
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
    try {
        let rows;
        let filename;
        let title;
        if (scope === "summary") {
            const params = currentSummaryQuery(false);
            params.set("type", "summary");
            const response = await apiRequest(`/reports/export?${params}`);
            const items = response.data.items || [];
            if (!items.length) throw new Error(t("reportsEmpty"));
            rows = summaryExportRows(items, response.data.totals);
            filename = "student-attendance-summary";
            title = t("studentSummaryReport");
        } else {
            const params = currentMonthlyQuery();
            params.set("type", "monthly");
            const response = await apiRequest(`/reports/export?${params}`);
            if (!response.data.students.length) throw new Error(t("reportsEmpty"));
            rows = monthlyExportRows(response.data);
            filename = `attendance-${response.data.month}`;
            title = `${response.data.class.name} · ${response.data.month}`;
        }
        if (!rows.length) throw new Error(t("reportsEmpty"));
        if (format === "csv") downloadCsv(rows, `${filename}.csv`);
        else if (format === "xlsx") exportExcel(rows, `${filename}.xlsx`);
        else exportPdf(rows, `${filename}.pdf`, title);
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function loadClasses() {
    const response = await apiRequest("/classes?limit=100");
    classes = response.data.items || [];
    populateClassSelects();
}

async function init() {
    if (!initPage(["admin", "owner", "teacher"])) return;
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
        renderSummary(summaryRows);
        if (monthlyData) renderMonthly(monthlyData);
    });
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await loadClasses();
        await loadSummary();
    } catch (error) {
        byId("summary-error-message").textContent = error.message;
        setSummaryState("error");
    }
}

init();
