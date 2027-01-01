// Load student records and attendance summaries from the backend API.
import { apiRequest } from "../core/api.js";
import { getProfile, getRole } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { hydrateStudentAvatar } from "../core/studentPhotos.js";

const tableBody = document.getElementById("students-table-body");
const feedback = document.getElementById("students-feedback");
const studentDrawer = document.getElementById("student-drawer");
const filterForm = document.getElementById("students-filter-form");
const createStudentButton = document.getElementById("create-student-button");
const createStudentDialog = document.getElementById("create-student-dialog");
const createStudentForm = document.getElementById("create-student-form");
const createStudentFeedback = document.getElementById("create-student-feedback");
const saveStudentButton = document.getElementById("save-student-button");
let students = [];
let latestRequest = 0;
let page = 1;
let totalPages = 1;
let totalStudents = 0;
const pageSize = 25;

const t = (key) => translate(key);
const canDeleteStudents = () => getRole() === "admin";
const canManageStudents = () => ["admin", "teacher"].includes(getRole());
const studentTableColumnCount = () => canManageStudents() ? 7 : 6;
let editingStudentId = null;

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
const RATE_RING_CIRCUMFERENCE = 2 * Math.PI * 18;
let studentsCleanupController = null;
let studentsTheme = "dark";

function isDarkStudents() {
    return studentsTheme !== "light";
}

function updateStudentsThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkStudents();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyStudentsTheme(theme) {
    studentsTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "students") {
        document.body.dataset.overviewTheme = studentsTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, studentsTheme);
    updateStudentsThemeIcon();
}

function updateStudentsBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "students") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("studentsTitle") || "Student Management";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "students-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "students-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "students-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceStudentsTopbar(signal) {
    updateStudentsBreadcrumb();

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
    if (langBtn && langBtn.dataset.studentsEnhanced !== "true") {
        langBtn.dataset.studentsEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="students-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="students-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "students") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyStudentsTheme(isDarkStudents() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateStudentsThemeIcon();
}

function cleanupStudentsChrome() {
    studentsCleanupController?.abort();
    studentsCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.studentsEnhanced;
}

function buildRateRing(rateValue) {
    const num = Math.max(0, Math.min(100, Number(rateValue)));
    const offset = RATE_RING_CIRCUMFERENCE * (1 - num / 100);
    const tone = num >= 50 ? "good" : num >= 30 ? "warn" : "low";
    const wrap = document.createElement("span");
    wrap.className = "student-rate-ring";
    wrap.dataset.tone = tone;
    wrap.setAttribute("aria-label", `${t("attendanceRate")}: ${rateValue}%`);
    wrap.innerHTML = `<svg viewBox="0 0 42 42" aria-hidden="true"><circle class="student-rate-track" cx="21" cy="21" r="18"></circle><circle class="student-rate-arc" cx="21" cy="21" r="18" stroke-dasharray="${RATE_RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle></svg>`;
    const text = document.createElement("span");
    text.textContent = `${rateValue}%`;
    wrap.append(text);
    return wrap;
}

function closeDrawer() {
    if (studentDrawer.open) studentDrawer.close();
}

async function openCreateStudentDialog(student = null) {
    createStudentForm.reset();
    createStudentFeedback.textContent = "";
    editingStudentId = student ? Number(student.id) : null;
    const isEditing = editingStudentId !== null;
    const classField = createStudentForm.querySelector('label[for="new-student-class"]');
    classField.hidden = isEditing;
    createStudentForm.elements.class_id.required = !isEditing && getRole() === "teacher";
    document.getElementById("create-student-title").textContent = t(isEditing ? "editStudent" : "addStudent");
    document.getElementById("create-student-description").textContent = t(isEditing ? "editStudentHelp" : "addStudentHelp");
    saveStudentButton.querySelector("span:last-child").textContent = t(isEditing ? "saveChanges" : "addStudent");
    if (isEditing) {
        createStudentForm.elements.student_id.value = student.student_id || "";
        createStudentForm.elements.full_name.value = student.full_name || "";
        createStudentForm.elements.gender.value = student.gender || "";
        createStudentForm.elements.email.value = student.email || "";
        createStudentForm.elements.phone.value = student.phone || "";
    }
    if (!createStudentDialog.open) createStudentDialog.showModal();
    if (isEditing) {
        createStudentForm.elements.full_name.focus();
        return;
    }
    saveStudentButton.disabled = true;
    try {
        await loadClasses();
    } catch (error) {
        createStudentFeedback.textContent = error.message;
    } finally {
        saveStudentButton.disabled = false;
    }
    createStudentForm.elements.student_id.focus();
}

function closeCreateStudentDialog() {
    if (createStudentDialog.open) createStudentDialog.close();
    editingStudentId = null;
}

function initials(name = "") {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function stateRow(message, error = false) {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = studentTableColumnCount();
    const state = document.createElement("div");
    state.className = "empty-state";
    const title = document.createElement("h2");
    title.className = "empty-state-title";
    title.textContent = error ? t("couldNotLoadStudents") : t("noStudentsFound");
    const copy = document.createElement("p");
    copy.className = "empty-state-description";
    copy.textContent = message;
    state.append(title, copy);
    if (error) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "button button-secondary";
        retry.textContent = t("tryAgain");
        retry.addEventListener("click", loadStudents);
        state.append(retry);
    }
    cell.append(state);
    row.append(cell);
    tableBody.append(row);
}

function setLoading() {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = studentTableColumnCount();
    const wrapper = document.createElement("div");
    wrapper.className = "skeleton-list";
    for (let index = 0; index < 5; index += 1) {
        const line = document.createElement("span");
        line.className = "skeleton skeleton-line";
        wrapper.append(line);
    }
    cell.append(wrapper);
    row.append(cell);
    tableBody.append(row);
    feedback.textContent = t("loadingStudents");
    document.getElementById("students-previous").disabled = true;
    document.getElementById("students-next").disabled = true;
    document.getElementById("students-pagination-label").textContent = t("loading");
}

function renderStudents(items) {
    tableBody.replaceChildren();
    if (!items.length) {
        stateRow(t("tryDifferentFilters"));
        return;
    }
    for (const student of items) {
        const row = document.createElement("tr");
        row.className = "student-directory-row";
        const nameCell = document.createElement("td");
        const nameWrap = document.createElement("div");
        nameWrap.className = "student-name-cell";
        const avatar = document.createElement("span");
        avatar.className = "avatar";
        avatar.setAttribute("aria-hidden", "true");
        hydrateStudentAvatar(avatar, student, initials(student.full_name));
        nameWrap.append(avatar);

        const link = document.createElement("button");
        link.type = "button";
        link.className = "student-name-link";
        link.textContent = student.full_name;
        link.addEventListener("click", () => loadStudentDetails(student.id, link));
        const email = document.createElement("span");
        email.textContent = student.email || "";
        const nameText = document.createElement("span");
        nameText.className = "student-name-text";
        nameText.append(link, email);
        nameWrap.append(nameText);
        nameCell.append(nameWrap);

        const code = document.createElement("td");
        code.textContent = student.student_id || t("notSet");
        const gender = document.createElement("td");
        gender.textContent = student.gender || t("notSet");
        const classes = document.createElement("td");
        classes.textContent = Array.isArray(student.class_names) && student.class_names.length
            ? student.class_names.join(", ")
            : t("notSet");
        const rateCell = document.createElement("td");
        if (Number.isNaN(student.attendance_rate)) {
            const empty = document.createElement("span");
            empty.className = "student-rate-empty";
            empty.textContent = t("notAvailable");
            rateCell.append(empty);
        } else if (student.attendance_rate === null || student.attendance_rate === undefined) {
            const empty = document.createElement("span");
            empty.className = "student-rate-empty";
            empty.textContent = t("noAttendanceYet");
            rateCell.append(empty);
        } else {
            rateCell.append(buildRateRing(student.attendance_rate));
        }
        const status = document.createElement("td");
        if (student.is_active === null || student.is_active === undefined) {
            const pill = document.createElement("span");
            pill.className = "student-status-pill is-unset";
            pill.textContent = t("usersNotSet");
            status.append(pill);
            if (getRole() === "admin" && student.student_id) {
                const createLogin = document.createElement("button");
                createLogin.type = "button";
                createLogin.className = "button students-btn-dark button-small";
                createLogin.textContent = t("usersCreateUser");
                createLogin.setAttribute("aria-label", `${t("usersCreateUser")} login for ${student.full_name}`);
                createLogin.addEventListener("click", () => {
                    const usersUrl = new URL("../../pages/users.html", import.meta.url);
                    usersUrl.searchParams.set("student_login", String(student.id));
                    window.location.assign(usersUrl.href);
                });
                status.append(document.createElement("br"), createLogin);
            }
        } else {
            const pill = document.createElement("span");
            pill.className = `student-status-pill ${student.is_active ? "is-active" : "is-inactive"}`;
            pill.textContent = t(student.is_active ? "active" : "inactive");
            status.append(pill);
        }
        if (canManageStudents()) {
            const actions = document.createElement("td");
            const actionsGroup = document.createElement("div");
            actionsGroup.className = "student-actions-group";
            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "button student-action-edit";
            edit.title = `${t("editStudent")} ${student.full_name}`;
            edit.setAttribute("aria-label", edit.title);
            edit.innerHTML = '<svg class="student-action-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
            edit.addEventListener("click", () => openCreateStudentDialog(student));
            actionsGroup.append(edit);
            if (canDeleteStudents()) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "button student-action-delete";
                remove.setAttribute("aria-label", `${t("deleteStudent")} ${student.full_name}`);
                remove.title = `${t("deleteStudent")} ${student.full_name}`;
                remove.innerHTML = '<svg class="student-action-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
                remove.addEventListener("click", async () => {
                    if (!window.confirm(`${t("confirmDeleteStudent")} ${student.full_name}?`)) return;
                    remove.disabled = true;
                    try {
                        await apiRequest(`/students/${encodeURIComponent(student.id)}`, { method: "DELETE" });
                        showToast(t("studentDeleted"), "success");
                        await loadStudents();
                    } catch (error) {
                        showToast(error.message, "error");
                        remove.disabled = false;
                    }
                });
                actionsGroup.append(remove);
            }
            actions.append(actionsGroup);
            row.append(nameCell, code, gender, classes, rateCell, status, actions);
        } else {
            row.append(nameCell, code, gender, classes, rateCell, status);
        }
        tableBody.append(row);
    }
}

async function loadStudents() {
    const requestId = ++latestRequest;
    const submitButton = filterForm.querySelector('button[type="submit"]');
    const previousButton = document.getElementById("students-previous");
    const nextButton = document.getElementById("students-next");
    if (submitButton) submitButton.disabled = true;
    previousButton.disabled = true;
    nextButton.disabled = true;
    setLoading();
    const params = new URLSearchParams();
    const search = filterForm.elements.search.value.trim();
    if (search) params.set("search", search);
    if (filterForm.elements.class_id.value) params.set("class_id", filterForm.elements.class_id.value);
    if (filterForm.elements.is_active.value) params.set("is_active", filterForm.elements.is_active.value);
    params.set("exclude_staff", "true");
    params.set("page", String(page));
    params.set("limit", String(pageSize));
    try {
        const [studentResult, reportResult] = await Promise.allSettled([
            apiRequest(`/students?${params}`),
            apiRequest("/reports")
        ]);
        if (requestId !== latestRequest) return;
        if (studentResult.status === "rejected") throw studentResult.reason;

        const reportStudents = reportResult.status === "fulfilled"
            ? reportResult.value.data?.students || []
            : [];
        const rateById = new Map(reportStudents.map((record) => [String(record.id), Number(record.attendance_rate)]));
        const result = studentResult.value.data || {};
        const items = Array.isArray(result.items) ? result.items : (Array.isArray(result.students) ? result.students : []);
        totalStudents = Number(result.total ?? items.length);
        totalPages = Math.max(1, Number(result.total_pages) || Math.ceil(totalStudents / pageSize) || 1);
        page = Math.min(page, totalPages);
        students = items.map((student) => ({
            ...student,
            attendance_rate: rateById.has(String(student.id))
                ? rateById.get(String(student.id))
                : reportResult.status === "rejected" ? Number.NaN : null
        }));
        renderStudents(students);
        feedback.textContent = `${totalStudents} ${t("studentsFound")}`;
        if (reportResult.status === "rejected") feedback.textContent += ` (${t("notAvailable")})`;
        document.getElementById("students-pagination-label").textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        previousButton.disabled = page <= 1;
        nextButton.disabled = page >= totalPages;
    } catch (error) {
        if (requestId !== latestRequest) return;
        students = [];
        feedback.textContent = error.message;
        document.getElementById("students-pagination-label").textContent = "";
        stateRow(error.message, true);
        showToast(error.message, "error");
    } finally {
        if (requestId === latestRequest && submitButton) submitButton.disabled = false;
    }
}

async function loadClasses() {
    const classFilter = filterForm.elements.class_id;
    const selectedClass = classFilter.value;
    const createClassFilter = createStudentForm.elements.class_id;
    const selectedCreateClass = createClassFilter.value;
    const result = await apiRequest("/classes?page=1&limit=500");
    const items = Array.isArray(result.data?.items) ? result.data.items : [];
    document.getElementById("new-student-class-help").hidden = items.length > 0;
    classFilter.replaceChildren(new Option(t("allClasses"), ""));
    createClassFilter.replaceChildren(new Option(getRole() === "teacher" ? t("selectClass") : t("noClass"), ""));
    for (const item of items) {
        classFilter.add(new Option(item.name || t("notSet"), String(item.id)));
        createClassFilter.add(new Option(item.name || t("notSet"), String(item.id)));
    }
    if (items.some((item) => String(item.id) === selectedClass)) classFilter.value = selectedClass;
    if (items.some((item) => String(item.id) === selectedCreateClass)) createClassFilter.value = selectedCreateClass;
}
function addDetail(target, label, value, extraClass = "") {
    const block = document.createElement("div");
    block.className = extraClass ? `detail-item ${extraClass}` : "detail-item";
    const title = document.createElement("span");
    title.textContent = label;
    const text = document.createElement("strong");
    text.textContent = value || t("notSet");
    block.append(title, text);
    target.append(block);
}

function addSummaryStat(target, label, value, indicatorHtml) {
    const card = document.createElement("div");
    card.className = "student-summary-card";
    const copy = document.createElement("div");
    copy.className = "student-summary-copy";
    const title = document.createElement("span");
    title.textContent = label;
    const val = document.createElement("strong");
    val.textContent = value;
    copy.append(title, val);
    const indicator = document.createElement("span");
    indicator.className = "student-summary-indicator";
    indicator.setAttribute("aria-hidden", "true");
    indicator.innerHTML = indicatorHtml;
    card.append(copy, indicator);
    target.append(card);
}

async function loadStudentDetails(studentId, trigger) {
    trigger.disabled = true;
    const profileSummary = document.getElementById("student-profile-summary");
    profileSummary.replaceChildren();
    const loading = document.createElement("span");
    loading.className = "skeleton skeleton-avatar";
    profileSummary.append(loading);
    if (!studentDrawer.open) studentDrawer.showModal();
    try {
        const [studentResponse, reportResponse] = await Promise.all([
            apiRequest(`/students/${encodeURIComponent(studentId)}`),
            apiRequest(`/reports/student/${encodeURIComponent(studentId)}`)
        ]);
        const student = studentResponse.data.student;
        const report = reportResponse.data;
        document.getElementById("student-drawer-subtitle").textContent = student.email || "";
        profileSummary.replaceChildren();

        const hero = document.createElement("div");
        hero.className = "student-detail-hero";
        const avatar = document.createElement("span");
        avatar.className = "avatar avatar-large student-detail-avatar";
        hydrateStudentAvatar(avatar, student, initials(student.full_name));
        const heroText = document.createElement("div");
        heroText.className = "student-detail-hero-text";
        const name = document.createElement("h3");
        name.textContent = student.full_name;
        heroText.append(name);
        const listMatch = students.find((s) => String(s.id) === String(student.id));
        const activeFlag = student.is_active ?? listMatch?.is_active;
        if (activeFlag !== null && activeFlag !== undefined) {
            const statusPill = document.createElement("span");
            statusPill.className = `student-status-pill ${activeFlag ? "is-active" : "is-inactive"}`;
            statusPill.textContent = t(activeFlag ? "active" : "inactive");
            heroText.append(statusPill);
        }
        hero.append(avatar, heroText);

        const details = document.createElement("div");
        details.className = "student-detail-fields";
        addDetail(details, t("studentCode"), student.student_id);
        addDetail(details, t("gender"), student.gender);
        addDetail(details, t("phone"), student.phone, "detail-item-full");

        profileSummary.append(hero, details);

        const classList = document.getElementById("student-class-list");
        classList.replaceChildren();
        if (Array.isArray(student.class_names) && student.class_names.length) {
            for (const className of student.class_names) {
                const item = document.createElement("span");
                item.className = "class-chip";
                item.textContent = className;
                classList.append(item);
            }
        } else {
            const empty = document.createElement("p");
            empty.className = "empty-state-description";
            empty.textContent = t("noClasses");
            classList.append(empty);
        }

        const summary = report.summary || {};
        const summaryGrid = document.getElementById("student-attendance-summary");
        summaryGrid.replaceChildren();
        const hasTotal = Number(summary.total || 0) > 0;
        const rateNum = hasTotal ? Math.max(0, Math.min(100, Number(summary.attendance_rate || 0))) : 0;
        const miniCirc = 2 * Math.PI * 10;
        const miniOffset = miniCirc * (1 - rateNum / 100);
        const rateColor = rateNum >= 50 ? "#2dd4bf" : rateNum >= 30 ? "#fbbf24" : "#fb6b6b";

        addSummaryStat(summaryGrid, t("present"), String(summary.present || 0), '<span class="student-summary-dot is-green"></span>');
        addSummaryStat(summaryGrid, t("late"), String(summary.late || 0), '<span class="student-summary-dot is-amber"></span>');
        addSummaryStat(summaryGrid, t("absent"), String(summary.absent || 0), '<span class="student-summary-dot is-red"></span>');
        addSummaryStat(
            summaryGrid,
            t("attendanceRate"),
            hasTotal ? `${summary.attendance_rate}%` : t("noAttendanceYet"),
            `<svg class="student-summary-ring" viewBox="0 0 28 28"><circle cx="14" cy="14" r="10" class="student-summary-ring-track"></circle><circle cx="14" cy="14" r="10" class="student-summary-ring-arc" style="stroke:${hasTotal ? rateColor : "transparent"}" stroke-dasharray="${miniCirc.toFixed(2)}" stroke-dashoffset="${miniOffset.toFixed(2)}"></circle></svg>`
        );
    } catch (error) {
        profileSummary.replaceChildren();
        const state = document.createElement("div");
        state.className = "empty-state";
        const message = document.createElement("p");
        message.textContent = error.message;
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "button button-secondary";
        retry.textContent = t("tryAgain");
        retry.addEventListener("click", () => loadStudentDetails(studentId, retry));
        state.append(message, retry);
        profileSummary.append(state);
        showToast(error.message, "error");
    } finally {
        trigger.disabled = false;
    }
}

function initEvents() {
    filterForm.addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadStudents();
    });
    document.getElementById("students-previous").addEventListener("click", () => {
        if (page > 1) {
            page -= 1;
            loadStudents();
        }
    });
    document.getElementById("students-next").addEventListener("click", () => {
        if (page < totalPages) {
            page += 1;
            loadStudents();
        }
    });
    document.getElementById("close-student-drawer").addEventListener("click", closeDrawer);
    document.getElementById("done-student-drawer").addEventListener("click", closeDrawer);
    createStudentButton.addEventListener("click", () => openCreateStudentDialog());
    document.getElementById("close-create-student").addEventListener("click", closeCreateStudentDialog);
    document.getElementById("cancel-create-student").addEventListener("click", closeCreateStudentDialog);
    createStudentForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        createStudentFeedback.textContent = "";
        const formData = new FormData(createStudentForm);
        const payload = {
            student_id: String(formData.get("student_id") || "").trim(),
            full_name: String(formData.get("full_name") || "").trim(),
            gender: String(formData.get("gender") || "") || null,
            email: String(formData.get("email") || "").trim() || null,
            phone: String(formData.get("phone") || "").trim() || null
        };
        const classId = String(formData.get("class_id") || "");
        const targetId = editingStudentId;
        if (targetId === null && classId) payload.class_id = Number(classId);
        saveStudentButton.disabled = true;
        saveStudentButton.classList.add("is-loading");
        try {
            await apiRequest(targetId === null ? "/students" : `/students/${encodeURIComponent(targetId)}`, {
                method: targetId === null ? "POST" : "PUT",
                body: JSON.stringify(payload)
            });
            closeCreateStudentDialog();
            showToast(targetId === null
                ? (classId ? t("studentAddedToClass") : t("studentCreated"))
                : t("studentUpdated"), "success");
            page = 1;
            await loadStudents();
        } catch (error) {
            createStudentFeedback.textContent = error.message;
            showToast(error.message, "error");
        } finally {
            saveStudentButton.disabled = false;
            saveStudentButton.classList.remove("is-loading");
        }
    });
    document.addEventListener("localechange", () => {
        if (!document.getElementById("students-table-body") || document.body.dataset.spaPage !== "students") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "students") return;
            updateStudentsBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderStudents(students);
    }, { signal: studentsCleanupController?.signal });
}

async function init() {
    if (!initPage(["admin", "owner", "teacher"])) return;
    studentsCleanupController?.abort();
    studentsCleanupController = new AbortController();
    const { signal } = studentsCleanupController;

    applyStudentsTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceStudentsTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupStudentsChrome, { once: true, signal });

    const canManage = canManageStudents();
    createStudentButton.hidden = !canManage;
    const addLabel = createStudentButton.querySelector("span");
    if (addLabel) addLabel.textContent = t("addStudent");
    else createStudentButton.textContent = t("addStudent");
    document.querySelector(".student-table thead th[data-i18n='actions']").hidden = !canManage;
    document.getElementById("student-face-status").closest("section").hidden = true;

    const initialSearch = new URLSearchParams(window.location.search).get("search")?.trim() || "";
    if (initialSearch && filterForm?.elements?.search) {
        filterForm.elements.search.value = initialSearch;
    }

    initEvents();
    try {
        await setLocale(localStorage.getItem("attendance_locale") || getProfile()?.language || "en");
    } catch (error) {
        console.error("Language setup failed:", error);
    }
    try {
        await loadClasses();
    } catch (error) {
        showToast(error.message, "error");
    }
    await loadStudents();
}

init();
