// Manage classes, schedules, and student enrollment using the shared API and shell.
import { apiRequest } from "../core/api.js";
import { getProfile, getRole } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { readCsvRows } from "../core/csv.js";

const pageSize = 25;
const classesBody = document.getElementById("classes-table-body");
const classesFeedback = document.getElementById("classes-feedback");
const cardsPanel = document.getElementById("classes-card-panel");
const tablePanel = document.getElementById("classes-table-panel");
const paginationLabel = document.getElementById("classes-pagination-label");
const previousButton = document.getElementById("classes-previous");
const nextButton = document.getElementById("classes-next");
const classDialog = document.getElementById("class-dialog");
const classForm = document.getElementById("class-form");
const classFormFeedback = document.getElementById("class-form-feedback");
const classDrawer = document.getElementById("class-drawer");
const enrolledBody = document.getElementById("class-enrolled-body");
const availableBody = document.getElementById("class-available-body");
const enrollmentFeedback = document.getElementById("enrollment-feedback");
const enrollmentReport = document.getElementById("enrollment-report");
const addSelectedButton = document.getElementById("add-selected-students");
const archiveDialog = document.getElementById("archive-dialog");
const archiveFeedback = document.getElementById("archive-feedback");

let page = 1;
let totalPages = 1;
let classes = [];
let teachers = [];
let editingId = null;
let selectedClass = null;
let latestRequest = 0;

function t(key) {
    return translate(key);
}

function close(dialog) {
    if (dialog.open) dialog.close();
}

function show(dialog) {
    if (!dialog.open) dialog.showModal();
}

function actionButton(label, className, handler, ariaLabel) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.setAttribute("aria-label", ariaLabel);
    button.addEventListener("click", handler);
    return button;
}

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let classesCleanupController = null;
let classesTheme = "dark";

function isDarkClasses() {
    return classesTheme !== "light";
}

function updateClassesThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkClasses();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyClassesTheme(theme) {
    classesTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "classes") {
        document.body.dataset.overviewTheme = classesTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, classesTheme);
    updateClassesThemeIcon();
}

function updateClassesBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "classes") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("classesTitle") || "Classes";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "classes-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "classes-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "classes-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceClassesTopbar(signal) {
    updateClassesBreadcrumb();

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
    if (langBtn && langBtn.dataset.classesEnhanced !== "true") {
        langBtn.dataset.classesEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="classes-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="classes-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "classes") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyClassesTheme(isDarkClasses() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateClassesThemeIcon();
}

function cleanupClassesChrome() {
    classesCleanupController?.abort();
    classesCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.classesEnhanced;
}

function iconActionButton(svgMarkup, className, onClick, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = svgMarkup;
    button.addEventListener("click", onClick);
    return button;
}

const EYE_ICON_SVG = '<svg class="classes-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EDIT_ICON_SVG = '<svg class="classes-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const TRASH_ICON_SVG = '<svg class="classes-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';

function deleteClassButton(item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-danger button-small classes-icon-btn classes-icon-delete class-delete-button";
    button.setAttribute("aria-label", `${t("deleteClass")} ${item.name}`);
    button.title = `${t("deleteClass")} ${item.name}`;
    button.innerHTML = TRASH_ICON_SVG;
    button.addEventListener("click", () => removeClass(item, button));
    return button;
}

async function removeClass(item, button) {
    const confirmed = window.confirm(`${t("deleteClassConfirm")} “${item.name}”? ${t("deleteClassWarning")}`);
    if (!confirmed) return;
    button.disabled = true;
    try {
        await apiRequest(`/classes/${encodeURIComponent(item.id)}/permanent`, { method: "DELETE" });
        showToast(t("classDeleted"), "success");
        await loadClasses();
    } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
    }
}

function classSchedule(schedule = {}) {
    const days = Array.isArray(schedule.days) ? schedule.days.join(", ") : "";
    const time = schedule.start_time && schedule.end_time ? `${schedule.start_time}–${schedule.end_time}` : "";
    return [days, time].filter(Boolean).join(" · ") || t("notScheduled");
}

function renderState(target, columns, message, { error = false, retry = loadClasses } = {}) {
    target.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    const state = document.createElement("div");
    state.className = "empty-state";
    const title = document.createElement("h2");
    title.className = "empty-state-title";
    title.textContent = error ? t("couldNotLoadClasses") : t("noClassesFound");
    const copy = document.createElement("p");
    copy.className = "empty-state-description";
    copy.textContent = message;
    state.append(title, copy);
    if (error) state.append(actionButton(t("tryAgain"), "button button-secondary", retry, t("retryLoadingClasses")));
    cell.append(state);
    row.append(cell);
    target.append(row);
}

function setLoading() {
    classesBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    const wrapper = document.createElement("div");
    wrapper.className = "skeleton-list";
    for (let index = 0; index < 5; index += 1) {
        const line = document.createElement("span");
        line.className = "skeleton skeleton-line";
        wrapper.append(line);
    }
    cell.append(wrapper);
    row.append(cell);
    classesBody.append(row);
    classesFeedback.textContent = t("loadingClasses");
}

function renderClasses(items) {
    classesBody.replaceChildren();
    cardsPanel.replaceChildren();
    if (!items.length) {
        renderState(classesBody, 6, t("tryDifferentSearch"));
        cardsPanel.append(makeEmptyCard(t("noClassesFound"), t("tryDifferentSearch")));
        return;
    }
    for (const item of items) {
        const row = document.createElement("tr");
        const name = document.createElement("td");
        const nameWrap = document.createElement("div");
        nameWrap.className = "student-name-cell";
        const title = document.createElement("strong");
        title.textContent = item.name;
        const schedule = document.createElement("span");
        schedule.textContent = classSchedule(item.schedule);
        nameWrap.append(title, schedule);
        name.append(nameWrap);
        const subject = document.createElement("td");
        subject.textContent = item.subject;
        const teacher = document.createElement("td");
        teacher.textContent = item.teacher?.full_name || t("teacherUnavailable");
        const term = document.createElement("td");
        term.textContent = item.term;
        const count = document.createElement("td");
        count.textContent = String(item.student_count ?? item.enrolled_count ?? 0);
        const actions = document.createElement("td");
        const actionWrap = document.createElement("div");
        actionWrap.className = "table-actions";
        actionWrap.append(
            iconActionButton(EYE_ICON_SVG, "button button-secondary button-small classes-icon-btn classes-icon-view", () => openClass(item), `${t("details")} ${item.name}`),
            iconActionButton(EDIT_ICON_SVG, "button button-secondary button-small classes-icon-btn classes-icon-edit", () => openClassForm(item), `${t("edit")} ${item.name}`)
        );
        if (getRole() === "admin") actionWrap.append(deleteClassButton(item));
        actions.append(actionWrap);
        row.append(name, subject, teacher, term, count, actions);
        classesBody.append(row);
        cardsPanel.append(makeClassCard(item));
    }
}

function makeEmptyCard(titleText, message) {
    const card = document.createElement("div");
    card.className = "card empty-state";
    const title = document.createElement("h2");
    title.className = "empty-state-title";
    title.textContent = titleText;
    const description = document.createElement("p");
    description.className = "empty-state-description";
    description.textContent = message;
    card.append(title, description);
    return card;
}

function makeClassCard(item) {
    const card = document.createElement("article");
    card.className = "card class-card";
    const heading = document.createElement("div");
    heading.className = "class-card-heading";
    const name = document.createElement("h2");
    name.textContent = item.name;
    const count = document.createElement("span");
    count.className = "badge";
    count.textContent = `${item.student_count ?? item.enrolled_count ?? 0} ${t("students").toLowerCase()}`;
    heading.append(name, count);
    const subject = document.createElement("p");
    subject.className = "text-muted";
    subject.textContent = item.subject;
    const details = document.createElement("dl");
    details.className = "class-card-details";
    for (const [label, value] of [
        [t("teacher"), item.teacher?.full_name || t("teacherUnavailable")],
        [t("room"), item.room || t("notSet")],
        [t("term"), item.term],
        [t("schedule"), classSchedule(item.schedule)]
    ]) {
        const wrap = document.createElement("div");
        const term = document.createElement("dt");
        term.textContent = label;
        const desc = document.createElement("dd");
        desc.textContent = value;
        wrap.append(term, desc);
        details.append(wrap);
    }
    const actions = document.createElement("div");
    actions.className = "class-card-actions";
    actions.append(
        iconActionButton(EYE_ICON_SVG, "button classes-btn-dark button-small classes-icon-btn classes-icon-view", () => openClass(item), `${t("details")} ${item.name}`),
        iconActionButton(EDIT_ICON_SVG, "button classes-btn-dark button-small classes-icon-btn classes-icon-edit", () => openClassForm(item), `${t("edit")} ${item.name}`)
    );
    if (getRole() === "admin") actions.append(deleteClassButton(item));
    card.append(heading, subject, details, actions);
    return card;
}

async function loadClasses() {
    const requestId = ++latestRequest;
    setLoading();
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    const search = document.getElementById("classes-search").value.trim();
    if (search) params.set("search", search);
    try {
        const response = await apiRequest(`/classes?${params}`);
        if (requestId !== latestRequest) return;
        const result = response.data;
        classes = Array.isArray(result.items) ? result.items : [];
        page = Number(result.page) || page;
        totalPages = Math.max(1, Number(result.total_pages) || 1);
        renderClasses(classes);
        classesFeedback.textContent = `${Number(result.total) || 0} ${t("classesCount")}`;
        paginationLabel.textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        previousButton.disabled = page <= 1;
        nextButton.disabled = page >= totalPages;
    } catch (error) {
        if (requestId !== latestRequest) return;
        classes = [];
        classesFeedback.textContent = error.message;
        paginationLabel.textContent = t("classesUnavailable");
        previousButton.disabled = true;
        nextButton.disabled = true;
        renderState(classesBody, 6, error.message, { error: true });
        const errorCard = makeEmptyCard(t("couldNotLoadClasses"), error.message);
        errorCard.append(actionButton(t("tryAgain"), "button button-secondary", loadClasses, t("retryLoadingClasses")));
        cardsPanel.replaceChildren(errorCard);
        showToast(error.message, "error");
    }
}

async function loadTeachers(selectedId = "") {
    if (getRole() !== "admin") return;
    try {
        const response = await apiRequest("/users?role=teacher&is_active=true&limit=100");
        teachers = response.data.items || [];
        if (selectedId && !teachers.some((item) => item.id === selectedId)) {
            const selected = await apiRequest(`/users/${encodeURIComponent(selectedId)}`);
            if (selected.data?.role === "teacher" && selected.data.is_active) teachers.push(selected.data);
        }
    } catch (error) {
        classFormFeedback.textContent = error.message;
        showToast(error.message, "error");
    }
}

function populateTeacherOptions(selectedId = "") {
    const select = classForm.elements.teacher_id;
    select.replaceChildren();
    const prompt = document.createElement("option");
    prompt.value = "";
    prompt.textContent = t("selectTeacher");
    select.append(prompt);
    for (const teacher of teachers) {
        const option = document.createElement("option");
        option.value = teacher.id;
        option.textContent = teacher.full_name;
        select.append(option);
    }
    select.value = selectedId;
}

async function openClassForm(item = null) {
    editingId = item?.id || null;
    classForm.reset();
    classFormFeedback.textContent = "";
    document.getElementById("class-dialog-title").textContent = editingId ? t("editClass") : t("createClass");
    document.querySelector("#save-class-button span:last-child").textContent = editingId ? t("saveChanges") : t("saveClass");
    await loadTeachers(item?.teacher_id || "");
    document.getElementById("class-teacher-field").hidden = getRole() !== "admin";
    populateTeacherOptions(item?.teacher_id || "");
    if (item) {
        for (const field of ["name", "subject", "room", "term"]) classForm.elements[field].value = item[field] || "";
        const schedule = item.schedule || {};
        for (const input of classForm.querySelectorAll('input[name="days"]')) input.checked = (schedule.days || []).includes(input.value);
        classForm.elements.start_time.value = schedule.start_time || "";
        classForm.elements.end_time.value = schedule.end_time || "";
    }
    show(classDialog);
}

function scheduleFromForm() {
    const days = [...classForm.querySelectorAll('input[name="days"]:checked')].map((input) => input.value);
    const start = classForm.elements.start_time.value;
    const end = classForm.elements.end_time.value;
    if (Boolean(start) !== Boolean(end)) throw new Error(t("bothScheduleTimes"));
    const schedule = { days };
    if (start && end) {
        if (start >= end) throw new Error(t("scheduleTimeOrder"));
        schedule.start_time = start;
        schedule.end_time = end;
    }
    return schedule;
}

classForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    classFormFeedback.textContent = "";
    let schedule;
    try {
        schedule = scheduleFromForm();
    } catch (error) {
        classFormFeedback.textContent = error.message;
        return;
    }
    const payload = {
        name: classForm.elements.name.value.trim(),
        subject: classForm.elements.subject.value.trim(),
        room: classForm.elements.room.value.trim() || null,
        term: classForm.elements.term.value.trim(),
        schedule
    };
    if (getRole() === "admin") payload.teacher_id = classForm.elements.teacher_id.value || null;
    const button = document.getElementById("save-class-button");
    button.disabled = true;
    button.classList.add("is-loading");
    try {
        await apiRequest(editingId ? `/classes/${encodeURIComponent(editingId)}` : "/classes", {
            method: editingId ? "PATCH" : "POST",
            body: JSON.stringify(payload)
        });
        close(classDialog);
        showToast(editingId ? t("classUpdated") : t("classCreated"), "success");
        await loadClasses();
    } catch (error) {
        classFormFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
        button.classList.remove("is-loading");
    }
});

async function openClass(item) {
    selectedClass = item;
    enrollmentFeedback.textContent = "";
    enrollmentReport.replaceChildren();
    enrollmentReport.hidden = true;
    document.getElementById("class-drawer-title").textContent = item.name;
    document.getElementById("class-drawer-summary").textContent = `${item.subject} · ${item.term}`;
    const grid = document.getElementById("class-detail-grid");
    grid.replaceChildren();
    for (const [label, value] of [
        [t("teacher"), item.teacher?.full_name || t("teacherUnavailable")],
        [t("room"), item.room || t("notSet")],
        [t("schedule"), classSchedule(item.schedule)],
        [t("term"), item.term]
    ]) {
        const block = document.createElement("div");
        block.className = "detail-item";
        const key = document.createElement("span");
        key.textContent = label;
        const text = document.createElement("strong");
        text.textContent = value;
        block.append(key, text);
        grid.append(block);
    }
    show(classDrawer);
    await Promise.all([loadEnrolledStudents(), loadAvailableStudents()]);
}

async function loadEnrolledStudents() {
    if (!selectedClass) return;
    enrolledBody.replaceChildren();
    const loading = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    const skeleton = document.createElement("span");
    skeleton.className = "skeleton skeleton-line";
    cell.append(skeleton);
    loading.append(cell);
    enrolledBody.append(loading);
    try {
        const params = new URLSearchParams({ limit: "100", membership: "enrolled" });
        const response = await apiRequest(`/classes/${encodeURIComponent(selectedClass.id)}/students?${params}`);
        const students = response.data.items || [];
        document.getElementById("enrolled-count").textContent = `${response.data.total || 0} ${t("studentsEnrolled")}`;
        enrolledBody.replaceChildren();
        if (students.length === 0) {
            renderState(enrolledBody, 3, t("classHasNoStudents"));
            return;
        }
        for (const student of students) {
            const row = document.createElement("tr");
            const nameCell = document.createElement("td");
            nameCell.textContent = student.full_name;
            const codeCell = document.createElement("td");
            codeCell.textContent = student.student_code || t("notSet");
            const removeCell = document.createElement("td");
            removeCell.append(actionButton(t("remove"), "button button-danger button-small", () => removeStudent(student), `${t("remove")} ${student.full_name}`));
            row.append(nameCell, codeCell, removeCell);
            enrolledBody.append(row);
        }
        const hint = document.getElementById("enrolled-list-hint");
        hint.hidden = students.length >= Number(response.data.total || 0);
        hint.textContent = hint.hidden ? "" : t("firstOneHundred");
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        renderState(enrolledBody, 3, error.message, { error: true, retry: loadEnrolledStudents });
        showToast(error.message, "error");
    }
}

async function loadAvailableStudents() {
    if (!selectedClass) return;
    availableBody.replaceChildren();
    const loading = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    const skeleton = document.createElement("span");
    skeleton.className = "skeleton skeleton-line";
    cell.append(skeleton);
    loading.append(cell);
    availableBody.append(loading);
    const params = new URLSearchParams({
        class_id: selectedClass.id,
        membership: "available",
        limit: "100",
        search: document.getElementById("available-students-search").value.trim()
    });
    try {
        const response = await apiRequest(`/students?${params}`);
        const students = response.data.items || [];
        availableBody.replaceChildren();
        addSelectedButton.disabled = true;
        if (!students.length) {
            renderState(availableBody, 3, t("noAvailableStudents"));
            return;
        }
        for (const student of students) {
            const row = document.createElement("tr");
            const selectCell = document.createElement("td");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.value = student.id;
            checkbox.setAttribute("aria-label", `${t("selectStudent")} ${student.full_name}`);
            checkbox.addEventListener("change", updateSelectedCount);
            selectCell.append(checkbox);
            const nameCell = document.createElement("td");
            nameCell.textContent = student.full_name;
            const codeCell = document.createElement("td");
            codeCell.textContent = student.student_code || t("notSet");
            row.append(selectCell, nameCell, codeCell);
            availableBody.append(row);
        }
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        renderState(availableBody, 3, error.message, { error: true, retry: loadAvailableStudents });
        showToast(error.message, "error");
    }
}

function updateSelectedCount() {
    const count = availableBody.querySelectorAll('input[type="checkbox"]:checked').length;
    addSelectedButton.disabled = count === 0;
    addSelectedButton.textContent = count ? `${t("addSelected")} (${count})` : t("addSelected");
}

async function enrollSelected() {
    if (!selectedClass) return;
    const studentIds = [...availableBody.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
    if (!studentIds.length) return;
    addSelectedButton.disabled = true;
    addSelectedButton.classList.add("is-loading");
    try {
        const response = await apiRequest("/enrollments", {
            method: "POST",
            body: JSON.stringify({ class_id: selectedClass.id, student_ids: studentIds })
        });
        const result = response.data;
        const summary = `${t("enrolledCount")}: ${result.enrolled_count}; ${t("failedCount")}: ${result.failed_count}; ${t("alreadyEnrolledCount")}: ${result.already_enrolled_count}.`;
        enrollmentFeedback.textContent = summary;
        enrollmentReport.replaceChildren();
        for (const item of (result.rows || []).filter((row) => row.status !== "enrolled")) {
            const li = document.createElement("li");
            li.textContent = `${item.student_id}: ${item.message || item.status}`;
            enrollmentReport.append(li);
        }
        enrollmentReport.hidden = enrollmentReport.childElementCount === 0;
        showToast(summary, result.failed_count ? "warning" : "success");
        await Promise.all([loadEnrolledStudents(), loadAvailableStudents(), loadClasses()]);
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        addSelectedButton.classList.remove("is-loading");
        updateSelectedCount();
    }
}

async function removeStudent(student) {
    if (!selectedClass || !window.confirm(`${t("removeStudentConfirm")} ${student.full_name}?`)) return;
    try {
        await apiRequest(`/enrollments/${encodeURIComponent(selectedClass.id)}/${encodeURIComponent(student.id)}`, { method: "DELETE" });
        showToast(t("studentRemoved"), "success");
        await Promise.all([loadEnrolledStudents(), loadAvailableStudents(), loadClasses()]);
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        showToast(error.message, "error");
    }
}

document.getElementById("enrollment-csv-file").addEventListener("change", async (event) => {
    if (!selectedClass) return;
    const file = event.target.files?.[0];
    if (!file) return;
    enrollmentFeedback.textContent = "";
    enrollmentReport.replaceChildren();
    enrollmentReport.hidden = true;
    let rows;
    try {
        if (file.size > 1_000_000) throw new Error("Choose a CSV file smaller than 1 MB.");
        rows = await readCsvRows(file);
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        return;
    }
    try {
        const response = await apiRequest("/enrollments/import", {
            method: "POST",
            body: JSON.stringify({ class_id: selectedClass.id, rows })
        });
        const result = response.data;
        enrollmentFeedback.textContent = `${t("enrolledCount")}: ${result.enrolled_count}; ${t("failedCount")}: ${result.failed_count}; ${t("alreadyEnrolledCount")}: ${result.already_enrolled_count}.`;
        const problemRows = (result.rows || []).filter((row) => row.status !== "enrolled");
        for (const item of problemRows) {
            const li = document.createElement("li");
            li.textContent = `${t("row")} ${item.row} (${item.identifier || t("unknownStudent")}): ${item.message || item.status}`;
            enrollmentReport.append(li);
        }
        enrollmentReport.hidden = problemRows.length === 0;
        showToast(enrollmentFeedback.textContent, result.failed_count ? "warning" : "success");
        await Promise.all([loadEnrolledStudents(), loadAvailableStudents(), loadClasses()]);
    } catch (error) {
        enrollmentFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        event.target.value = "";
    }
});

document.getElementById("archive-class-button").addEventListener("click", () => {
    if (!selectedClass) return;
    document.getElementById("archive-class-copy").textContent = `${selectedClass.name} · ${selectedClass.term}`;
    archiveFeedback.textContent = "";
    close(classDrawer);
    show(archiveDialog);
});

document.getElementById("confirm-archive").addEventListener("click", async () => {
    if (!selectedClass) return;
    const button = document.getElementById("confirm-archive");
    button.disabled = true;
    try {
        await apiRequest(`/classes/${encodeURIComponent(selectedClass.id)}`, { method: "DELETE" });
        close(archiveDialog);
        showToast(t("classArchived"), "success");
        selectedClass = null;
        await loadClasses();
    } catch (error) {
        archiveFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
});

function initEvents() {
    document.getElementById("create-class-button").addEventListener("click", () => openClassForm());
    document.getElementById("close-class-dialog").addEventListener("click", () => close(classDialog));
    document.getElementById("cancel-class-dialog").addEventListener("click", () => close(classDialog));
    document.getElementById("close-class-drawer").addEventListener("click", () => close(classDrawer));
    document.getElementById("done-class-drawer").addEventListener("click", () => close(classDrawer));
    document.getElementById("cancel-archive").addEventListener("click", () => {
        close(archiveDialog);
        if (selectedClass) show(classDrawer);
    });
    document.getElementById("classes-filter-form").addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadClasses();
    });
    document.getElementById("available-students-form").addEventListener("submit", (event) => {
        event.preventDefault();
        loadAvailableStudents();
    });
    addSelectedButton.addEventListener("click", enrollSelected);
    previousButton.addEventListener("click", () => {
        if (page > 1) {
            page -= 1;
            loadClasses();
        }
    });
    nextButton.addEventListener("click", () => {
        if (page < totalPages) {
            page += 1;
            loadClasses();
        }
    });
    document.getElementById("classes-table-view").addEventListener("click", () => setView("table"));
    document.getElementById("classes-card-view").addEventListener("click", () => setView("cards"));
    document.addEventListener("localechange", () => {
        if (!document.getElementById("classes-table-body") || document.body.dataset.spaPage !== "classes") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "classes") return;
            updateClassesBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderClasses(classes);
        if (selectedClass && classDrawer.open) {
            openClass(selectedClass);
        }
    }, { signal: classesCleanupController?.signal });
}

function setView(view) {
    const table = view === "table";
    tablePanel.hidden = !table;
    cardsPanel.hidden = table;
    document.getElementById("classes-table-view").classList.toggle("is-active", table);
    document.getElementById("classes-table-view").setAttribute("aria-pressed", String(table));
    document.getElementById("classes-card-view").classList.toggle("is-active", !table);
    document.getElementById("classes-card-view").setAttribute("aria-pressed", String(!table));
}

async function init() {
    if (!initPage(["admin", "owner", "teacher"])) return;
    classesCleanupController?.abort();
    classesCleanupController = new AbortController();
    const { signal } = classesCleanupController;

    applyClassesTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceClassesTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupClassesChrome, { once: true, signal });

    initEvents();
    try {
        await setLocale(localStorage.getItem("attendance_locale") || getProfile()?.language || "en");
    } catch (error) {
        console.error("Language setup failed:", error);
    }
    await loadClasses();
}

init();
