// Load the role-scoped student directory and attendance summaries.
import { apiRequest } from "../core/api.js";
import { getProfile } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

const pageSize = 25;
const tableBody = document.getElementById("students-table-body");
const feedback = document.getElementById("students-feedback");
const paginationLabel = document.getElementById("students-pagination-label");
const previousButton = document.getElementById("students-previous");
const nextButton = document.getElementById("students-next");
const studentDrawer = document.getElementById("student-drawer");
let page = 1;
let totalPages = 1;
let students = [];
let latestRequest = 0;
let selectedStudentId = null;

function t(key) {
    return translate(key);
}

function closeDrawer() {
    if (studentDrawer.open) studentDrawer.close();
}

function openDrawer() {
    if (!studentDrawer.open) studentDrawer.showModal();
}

function initials(name = "") {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function stateRow(message, error = false) {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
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
    tableBody.append(row);
    feedback.textContent = t("loadingStudents");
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
        if (student.photo_url) {
            const image = document.createElement("img");
            image.className = "avatar";
            image.src = student.photo_url;
            image.alt = "";
            image.loading = "lazy";
            image.addEventListener("error", () => {
                const fallback = document.createElement("span");
                fallback.className = "avatar";
                fallback.textContent = initials(student.full_name);
                image.replaceWith(fallback);
            }, { once: true });
            nameWrap.append(image);
        } else {
            const avatar = document.createElement("span");
            avatar.className = "avatar";
            avatar.setAttribute("aria-hidden", "true");
            avatar.textContent = initials(student.full_name);
            nameWrap.append(avatar);
        }
        const link = document.createElement("button");
        link.type = "button";
        link.className = "student-name-link";
        link.textContent = student.full_name;
        link.addEventListener("click", () => loadStudentDetails(student.id));
        const email = document.createElement("span");
        email.textContent = student.email || "";
        const nameText = document.createElement("span");
        nameText.className = "student-name-text";
        nameText.append(link, email);
        nameWrap.append(nameText);
        nameCell.append(nameWrap);
        const code = document.createElement("td");
        code.textContent = student.student_code || t("notSet");
        const gender = document.createElement("td");
        gender.textContent = student.gender || t("notSet");
        const classesCell = document.createElement("td");
        const classNames = (student.classes || []).map((item) => item.name);
        classesCell.textContent = classNames.length ? classNames.join(", ") : t("noClasses");
        const rateCell = document.createElement("td");
        const rate = document.createElement("span");
        rate.className = "attendance-rate";
        if (student.attendance_rate === null) {
            rate.classList.add("attendance-rate-empty");
            rate.textContent = t("noAttendanceYet");
        } else {
            rate.style.setProperty("--attendance-percent", `${student.attendance_rate}%`);
            rate.textContent = `${student.attendance_rate}%`;
            rate.setAttribute("aria-label", `${t("attendanceRate")}: ${student.attendance_rate}%`);
        }
        rateCell.append(rate);
        const statusCell = document.createElement("td");
        const status = document.createElement("span");
        status.className = student.is_active ? "badge status-approved" : "badge status-rejected";
        status.textContent = student.is_active ? t("active") : t("inactive");
        statusCell.append(status);
        row.append(nameCell, code, gender, classesCell, rateCell, statusCell);
        tableBody.append(row);
    }
}

async function loadStudents() {
    const requestId = ++latestRequest;
    setLoading();
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    const formData = new FormData(document.getElementById("students-filter-form"));
    const search = String(formData.get("search") || "").trim();
    const classId = String(formData.get("class_id") || "");
    const active = String(formData.get("is_active") || "");
    if (search) params.set("search", search);
    if (classId) params.set("class_id", classId);
    if (active) params.set("is_active", active);
    try {
        const response = await apiRequest(`/students?${params}`);
        if (requestId !== latestRequest) return;
        const result = response.data;
        students = Array.isArray(result.items) ? result.items : [];
        page = Number(result.page) || page;
        totalPages = Math.max(1, Number(result.total_pages) || 1);
        renderStudents(students);
        feedback.textContent = `${Number(result.total) || 0} ${t("studentsFound")}`;
        paginationLabel.textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        previousButton.disabled = page <= 1;
        nextButton.disabled = page >= totalPages;
    } catch (error) {
        if (requestId !== latestRequest) return;
        students = [];
        feedback.textContent = error.message;
        paginationLabel.textContent = t("studentsUnavailable");
        previousButton.disabled = true;
        nextButton.disabled = true;
        stateRow(error.message, true);
        showToast(error.message, "error");
    }
}

async function loadClassFilter() {
    try {
        const response = await apiRequest("/classes?limit=100");
        const select = document.getElementById("students-class-filter");
        for (const item of response.data.items || []) {
            const option = document.createElement("option");
            option.value = item.id;
            option.textContent = `${item.name} · ${item.term}`;
            select.append(option);
        }
    } catch (error) {
        showToast(error.message, "error");
    }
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

async function loadStudentDetails(studentId) {
    selectedStudentId = studentId;
    const profileSummary = document.getElementById("student-profile-summary");
    profileSummary.replaceChildren();
    profileSummary.append(Object.assign(document.createElement("span"), { className: "skeleton skeleton-avatar" }));
    openDrawer();
    try {
        const response = await apiRequest(`/students/${encodeURIComponent(studentId)}`);
        const student = response.data;
        document.getElementById("student-drawer-subtitle").textContent = student.email || "";
        profileSummary.replaceChildren();
        if (student.photo_url) {
            const image = document.createElement("img");
            image.src = student.photo_url;
            image.alt = "";
            image.className = "avatar avatar-large";
            profileSummary.append(image);
        } else {
            const avatar = document.createElement("span");
            avatar.className = "avatar avatar-large";
            avatar.textContent = initials(student.full_name);
            profileSummary.append(avatar);
        }
        const info = document.createElement("div");
        info.className = "student-profile-info";
        const name = document.createElement("h3");
        name.textContent = student.full_name;
        info.append(name);
        const details = document.createElement("div");
        details.className = "student-profile-fields";
        addDetail(details, t("studentCode"), student.student_code);
        addDetail(details, t("gender"), student.gender);
        addDetail(details, t("phone"), student.phone);
        addDetail(details, t("status"), student.is_active ? t("active") : t("inactive"));
        info.append(details);
        profileSummary.append(info);

        const classList = document.getElementById("student-class-list");
        classList.replaceChildren();
        if (!student.classes?.length) {
            classList.textContent = t("noClasses");
        } else {
            for (const item of student.classes) {
                const chip = document.createElement("span");
                chip.className = "badge";
                chip.textContent = `${item.name} · ${item.subject}`;
                classList.append(chip);
            }
        }
        const summary = student.attendance_summary || {};
        const summaryGrid = document.getElementById("student-attendance-summary");
        summaryGrid.replaceChildren();
        for (const [label, value] of [
            [t("present"), summary.present || 0],
            [t("late"), summary.late || 0],
            [t("absent"), summary.absent || 0],
            [t("excused"), summary.excused || 0],
            [t("attendanceRate"), student.attendance_rate === null ? t("notAvailable") : `${student.attendance_rate}%`]
        ]) addDetail(summaryGrid, label, String(value));
        document.getElementById("student-face-status").textContent = student.face_data_status === "registered" ? t("faceRegistered") : t("faceNotRegistered");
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
        retry.addEventListener("click", () => loadStudentDetails(studentId));
        state.append(message, retry);
        profileSummary.append(state);
        showToast(error.message, "error");
    }
}

function initEvents() {
    document.getElementById("students-filter-form").addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadStudents();
    });
    for (const name of ["class_id", "is_active"]) {
        document.getElementById("students-filter-form").elements[name].addEventListener("change", () => {
            page = 1;
            loadStudents();
        });
    }
    previousButton.addEventListener("click", () => {
        if (page > 1) {
            page -= 1;
            loadStudents();
        }
    });
    nextButton.addEventListener("click", () => {
        if (page < totalPages) {
            page += 1;
            loadStudents();
        }
    });
    document.getElementById("close-student-drawer").addEventListener("click", closeDrawer);
    document.getElementById("done-student-drawer").addEventListener("click", closeDrawer);
    document.addEventListener("localechange", () => {
        if (!document.getElementById("students-table-body")) return;
        renderStudents(students);
        if (selectedStudentId && studentDrawer.open) loadStudentDetails(selectedStudentId);
    });
}

async function init() {
    if (!initPage(["admin", "owner", "teacher"])) return;
    initEvents();
    try {
        await setLocale(localStorage.getItem("attendance_locale") || getProfile()?.language || "en");
    } catch (error) {
        console.error("Language setup failed:", error);
    }
    await loadClassFilter();
    await loadStudents();
}

init();
