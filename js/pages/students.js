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
        const rate = document.createElement("span");
        rate.className = "attendance-rate";
        if (Number.isNaN(student.attendance_rate)) {
            rate.classList.add("attendance-rate-empty");
            rate.textContent = t("notAvailable");
        } else if (student.attendance_rate === null || student.attendance_rate === undefined) {
            rate.classList.add("attendance-rate-empty");
            rate.textContent = t("noAttendanceYet");
        } else {
            rate.style.setProperty("--attendance-percent", `${student.attendance_rate}%`);
            rate.textContent = `${student.attendance_rate}%`;
            rate.setAttribute("aria-label", `${t("attendanceRate")}: ${student.attendance_rate}%`);
        }
        rateCell.append(rate);
        const status = document.createElement("td");
        if (student.is_active === null || student.is_active === undefined) {
            status.textContent = t("usersNotSet");
            if (getRole() === "admin" && student.student_id) {
                const createLogin = document.createElement("button");
                createLogin.type = "button";
                createLogin.className = "button button-secondary button-small";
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
            status.textContent = t(student.is_active ? "active" : "inactive");
        }
        if (canManageStudents()) {
            const actions = document.createElement("td");
            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "button button-secondary button-icon";
            edit.title = `${t("editStudent")} ${student.full_name}`;
            edit.setAttribute("aria-label", edit.title);
            const editIcon = document.createElement("box-icon");
            editIcon.setAttribute("type", "solid");
            editIcon.setAttribute("name", "edit");
            editIcon.setAttribute("size", "16px");
            editIcon.setAttribute("color", "#075985");
            editIcon.setAttribute("aria-hidden", "true");
            edit.append(editIcon);
            edit.addEventListener("click", () => openCreateStudentDialog(student));
            actions.append(edit);
            if (canDeleteStudents()) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "button button-danger button-icon";
                const deleteIcon = document.createElement("box-icon");
                deleteIcon.setAttribute("type", "solid");
                deleteIcon.setAttribute("name", "trash");
                deleteIcon.setAttribute("size", "16px");
                deleteIcon.setAttribute("color", "#ffffff");
                deleteIcon.setAttribute("aria-hidden", "true");
                deleteIcon.className = "student-delete-icon";
                remove.setAttribute("aria-label", `${t("deleteStudent")} ${student.full_name}`);
                remove.title = `${t("deleteStudent")} ${student.full_name}`;
                remove.append(deleteIcon);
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
                actions.append(remove);
            }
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
function addDetail(target, label, value) {
    const block = document.createElement("div");
    block.className = "detail-item";
    const title = document.createElement("span");
    title.textContent = label;
    const text = document.createElement("strong");
    text.textContent = value || t("notSet");
    block.append(title, text);
    target.append(block);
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
        const avatar = document.createElement("span");
        avatar.className = "avatar avatar-large";
        hydrateStudentAvatar(avatar, student, initials(student.full_name));
        profileSummary.append(avatar);
        const info = document.createElement("div");
        info.className = "student-profile-info";
        const name = document.createElement("h3");
        name.textContent = student.full_name;
        info.append(name);
        const details = document.createElement("div");
        details.className = "student-profile-fields";
        addDetail(details, t("studentCode"), student.student_id);
        addDetail(details, t("gender"), student.gender);
        addDetail(details, t("phone"), student.phone);
        info.append(details);
        profileSummary.append(info);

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
        for (const [label, value] of [
            [t("present"), summary.present || 0],
            [t("late"), summary.late || 0],
            [t("absent"), summary.absent || 0],
            [t("attendanceRate"), summary.total ? `${summary.attendance_rate}%` : t("noAttendanceYet")]
        ]) addDetail(summaryGrid, label, String(value));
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
        if (!document.getElementById("students-table-body")) return;
        renderStudents(students);
    });
}

async function init() {
    if (!initPage(["admin", "owner", "teacher"])) return;
    const canManage = canManageStudents();
    createStudentButton.hidden = !canManage;
    createStudentButton.textContent = t("addStudent");
    document.querySelector(".student-table thead th[data-i18n='actions']").hidden = !canManage;
    document.getElementById("student-face-status").closest("section").hidden = true;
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
