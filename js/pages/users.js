// Admin account management with search, editing, disabling, and CSV import.
import { apiRequest } from "../core/api.js";
import { getProfile, getRole } from "../core/auth.js";
import { initPage } from "../core/page.js";
import { showToast } from "../core/toast.js";
import { translate } from "../core/i18n.js";
import { readCsvRows } from "../core/csv.js";

const pageSize = 25;
const tableBody = document.getElementById("users-table-body");
const filterForm = document.getElementById("users-filter-form");
const feedback = document.getElementById("users-feedback");
const paginationLabel = document.getElementById("users-pagination-label");
const previousButton = document.getElementById("users-previous");
const nextButton = document.getElementById("users-next");
const userDialog = document.getElementById("user-dialog");
const userForm = document.getElementById("user-form");
const userFeedback = document.getElementById("user-form-feedback");
const saveUserButton = document.getElementById("save-user");
const userPasswordField = document.getElementById("user-password-field");
const selectStudentButton = document.getElementById("select-user-student");
const studentCodePicker = document.getElementById("user-student-picker");
const studentPickerFeedback = document.getElementById("user-student-picker-feedback");
const importDialog = document.getElementById("import-dialog");
const importForm = document.getElementById("import-form");
const importFeedback = document.getElementById("import-feedback");
const importReport = document.getElementById("import-report");
const importButton = document.getElementById("submit-import");
const disableDialog = document.getElementById("disable-dialog");
const disableFeedback = document.getElementById("disable-feedback");
const confirmDisableButton = document.getElementById("confirm-disable");

let page = 1;
let totalPages = 1;
let currentUsers = [];
let editingUserId = null;
let changingUserId = null;
let targetActiveStatus = false;
let latestRequest = 0;

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
const USER_ACTION_ICONS = {
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
    "user-minus": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 11h-6"/></svg>',
    "user-check": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/></svg>'
};
let usersCleanupController = null;
let usersTheme = "dark";

function isDarkUsers() {
    return usersTheme !== "light";
}

function updateUsersThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkUsers();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyUsersTheme(theme) {
    usersTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "users") {
        document.body.dataset.overviewTheme = usersTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, usersTheme);
    updateUsersThemeIcon();
}

function updateUsersBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "users") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("usersTitle") || "Users";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "users-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "users-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "users-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceUsersTopbar(signal) {
    updateUsersBreadcrumb();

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
    if (langBtn && langBtn.dataset.usersEnhanced !== "true") {
        langBtn.dataset.usersEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="users-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="users-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "users") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyUsersTheme(isDarkUsers() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateUsersThemeIcon();
}

function cleanupUsersChrome() {
    usersCleanupController?.abort();
    usersCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.usersEnhanced;
}

function setButtonBusy(button, busy, label) {
    button.disabled = busy;
    button.classList.toggle("is-loading", busy);
    if (busy) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
    const text = button.querySelector("span:last-child");
    if (text) {
        if (busy) button.dataset.idleLabel = text.textContent;
        text.textContent = busy ? label : button.dataset.idleLabel || label;
    }
}

function setTableMessage(message, { isError = false, retry = false } = {}) {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    const state = document.createElement("div");
    state.className = "empty-state";
    const icon = document.createElement("span");
    icon.className = "empty-state-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = isError ? "!" : "*";
    const title = document.createElement("h2");
    title.className = "empty-state-title";
    title.textContent = translate(isError ? "usersLoadErrorTitle" : "usersEmptyTitle");
    const description = document.createElement("p");
    description.className = "empty-state-description";
    description.textContent = message;
    state.append(icon, title, description);
    if (retry) {
        const button = document.createElement("button");
        button.className = "button users-btn-dark";
        button.type = "button";
        button.textContent = translate("usersTryAgain");
        button.addEventListener("click", () => loadUsers());
        state.append(button);
    }
    cell.append(state);
    row.append(cell);
    tableBody.append(row);
}

function setLoading() {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    const skeletons = document.createElement("div");
    skeletons.className = "users-skeleton-row";
    for (let index = 0; index < 5; index += 1) {
        const skeleton = document.createElement("span");
        skeleton.className = "skeleton skeleton-line";
        skeletons.append(skeleton);
    }
    cell.append(skeletons);
    row.append(cell);
    tableBody.append(row);
    feedback.textContent = translate("usersLoadingAccounts");
}

function makeAction(label, className, onClick, ariaLabel, iconName) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = iconName ? `button user-action-btn ${className}` : className;
    button.setAttribute("aria-label", ariaLabel);
    button.title = ariaLabel;
    if (iconName && USER_ACTION_ICONS[iconName]) {
        button.innerHTML = USER_ACTION_ICONS[iconName];
    } else {
        button.textContent = label;
    }
    button.addEventListener("click", onClick);
    return button;
}

function renderUsers(users) {
    tableBody.replaceChildren();
    if (users.length === 0) {
        setTableMessage(translate("usersEmptyDescription"));
        return;
    }

    for (const user of users) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const nameWrap = document.createElement("div");
        nameWrap.className = "user-name-cell";
        const name = document.createElement("strong");
        name.textContent = user.full_name || translate("usersUnnamedUser");
        const email = document.createElement("span");
        email.textContent = user.email || "";
        nameWrap.append(name, email);
        nameCell.append(nameWrap);

        const roleCell = document.createElement("td");
        roleCell.className = "user-role";
        const roleLabels = {
            admin: translate("usersRoleAdmin"),
            teacher: translate("usersRoleTeacher"),
            student: translate("usersRoleStudent")
        };
        roleCell.textContent = roleLabels[user.role] || translate("usersNotSet");
        const codeCell = document.createElement("td");
        codeCell.textContent = user.student_code || translate("usersNotSet");
        const statusCell = document.createElement("td");
        const status = document.createElement("span");
        status.className = `user-status-pill ${user.is_active ? "is-active" : "is-disabled"}`;
        status.textContent = translate(user.is_active ? "usersActive" : "usersDisabled");
        statusCell.append(status);
        const actionsCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "table-actions";
        actions.append(makeAction(translate("usersEdit"), "user-action-edit", () => openEditDialog(user), `${translate("usersEdit")} ${user.full_name}`, "edit"));
        if (getRole() === "admin" && user.id !== getProfile()?.id) {
            actions.append(makeAction(translate("usersDelete"), "user-action-delete", async (event) => {
                if (!window.confirm(`${translate("usersConfirmDelete")} ${user.full_name || user.email}?`)) return;
                const button = event.currentTarget;
                button.disabled = true;
                try {
                    await apiRequest(`/users/${encodeURIComponent(user.id)}`, { method: "DELETE" });
                    showToast(translate("usersDeleted"), "success");
                    await loadUsers();
                } catch (error) {
                    showToast(error.message, "error");
                    button.disabled = false;
                }
            }, `${translate("usersDelete")} ${user.full_name || user.email}`, "trash"));
        }
        if (user.id !== getProfile()?.id) {
            const actionLabel = translate(user.is_active ? "usersDisable" : "usersEnable");
            const actionClass = user.is_active ? "user-action-disable" : "user-action-enable";
            actions.append(makeAction(actionLabel, actionClass, () => openStatusDialog(user, !user.is_active), `${actionLabel} ${user.full_name}`, user.is_active ? "user-minus" : "user-check"));
        }
        actionsCell.append(actions);
        row.append(nameCell, roleCell, codeCell, statusCell, actionsCell);
        tableBody.append(row);
    }
}

function readFilters() {
    const data = new FormData(filterForm);
    return {
        search: String(data.get("search") || "").trim(),
        role: String(data.get("role") || ""),
        is_active: String(data.get("is_active") || "")
    };
}

async function loadUsers() {
    const requestId = ++latestRequest;
    setLoading();
    const filters = readFilters();
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (filters.search) params.set("search", filters.search);
    if (filters.role) params.set("role", filters.role);
    if (filters.is_active) params.set("is_active", filters.is_active);

    try {
        const response = await apiRequest(`/users?${params.toString()}`);
        if (requestId !== latestRequest) return;
        const result = response.data;
        currentUsers = Array.isArray(result.items) ? result.items : [];
        totalPages = Math.max(1, Number(result.total_pages) || 1);
        page = Number(result.page) || page;
        renderUsers(currentUsers);
        const locale = localStorage.getItem("attendance_locale") || "en";
        feedback.textContent = locale === "km"
            ? `${Number(result.total) || 0} គណនី`
            : `${Number(result.total) || 0} account${Number(result.total) === 1 ? "" : "s"}`;
        paginationLabel.textContent = locale === "km" ? `ទំព័រ ${page} នៃ ${totalPages}` : `Page ${page} of ${totalPages}`;
        previousButton.disabled = page <= 1;
        nextButton.disabled = page >= totalPages;
    } catch (error) {
        if (requestId !== latestRequest) return;
        currentUsers = [];
        feedback.textContent = error.message;
        paginationLabel.textContent = translate("usersLoadError");
        previousButton.disabled = true;
        nextButton.disabled = true;
        setTableMessage(error.message, { isError: true, retry: true });
    }
}

function clearUserForm() {
    userForm.reset();
    userForm.elements.language.value = "en";
    userForm.elements.role.querySelector('option[value="admin"]').hidden = true;
    studentCodePicker.replaceChildren(new Option(translate("usersChooseStudent"), ""));
    studentCodePicker.hidden = true;
    studentPickerFeedback.textContent = "";
    studentPickerFeedback.hidden = true;
    userForm.elements.role.value = "student";
    userForm.elements.email.readOnly = false;
    userForm.elements.role.disabled = false;
    userForm.elements.password.required = true;
    userForm.elements.password.value = "";
    userForm.elements.student_code.required = userForm.elements.role.value === "student";
    userPasswordField.hidden = false;
    userFeedback.textContent = "";
}

function showDialog(dialog) {
    if (!dialog.open) dialog.showModal();
}

function openCreateDialog() {
    editingUserId = null;
    clearUserForm();
    document.getElementById("user-dialog-title").textContent = translate("usersCreateUser");
    document.getElementById("user-dialog-description").textContent = translate("usersCreateUserDescription");
    saveUserButton.querySelector("span:last-child").textContent = translate("usersCreateUser");
    showDialog(userDialog);
    userForm.elements.email.focus();
}

async function openStudentLoginDialog(studentId) {
    openCreateDialog();
    setButtonBusy(saveUserButton, true, "Loading...");
    userFeedback.textContent = translate("usersLoadingAccounts");
    try {
        const response = await apiRequest(`/students/${encodeURIComponent(studentId)}`);
        const student = response.data?.student;
        if (!student) throw new Error("Student record could not be loaded.");
        if (student.is_active !== null && student.is_active !== undefined) {
            throw new Error("This student already has a login account.");
        }
        if (!student.student_id) throw new Error("Add a student code before creating a login account.");

        userForm.elements.role.value = "student";
        userForm.elements.student_code.value = student.student_id;
        userForm.elements.full_name.value = student.full_name || "";
        userForm.elements.email.value = student.email || "";
        userForm.elements.gender.value = student.gender || "";
        userForm.elements.phone.value = student.phone || "";
        userFeedback.textContent = "Enter or confirm the student's email, then set a password for sign-in.";
        (student.email ? userForm.elements.password : userForm.elements.email).focus();
    } catch (error) {
        userFeedback.textContent = error.message;
    } finally {
        setButtonBusy(saveUserButton, false, "Save user");
    }
}

function openEditDialog(user) {
    editingUserId = user.id;
    clearUserForm();
    document.getElementById("user-dialog-title").textContent = translate("usersEdit");
    document.getElementById("user-dialog-description").textContent = `${translate("usersUpdate")} ${user.full_name || user.email}.`;
    saveUserButton.querySelector("span:last-child").textContent = translate("usersSaveChanges");
    userForm.elements.email.value = user.email || "";
    userForm.elements.email.readOnly = true;
    userForm.elements.password.required = false;
    userPasswordField.hidden = true;
    userForm.elements.full_name.value = user.full_name || "";
    userForm.elements.role.querySelector('option[value="admin"]').hidden = user.role !== "admin";
    userForm.elements.role.value = user.role || "student";
    userForm.elements.role.disabled = user.id === getProfile()?.id || user.role === "admin";
    userForm.elements.student_code.required = userForm.elements.role.value === "student";
    userForm.elements.student_code.value = user.student_code || "";
    userForm.elements.gender.value = user.gender || "";
    userForm.elements.phone.value = user.phone || "";
    userForm.elements.language.value = user.language || "en";
    showDialog(userDialog);
    userForm.elements.full_name.focus();
}

function closeDialog(dialog) {
    if (dialog.open) dialog.close();
}

async function openStudentPicker() {
    selectStudentButton.disabled = true;
    studentCodePicker.hidden = false;
    studentPickerFeedback.hidden = false;
    studentPickerFeedback.textContent = translate("usersLoadingAccounts");
    studentCodePicker.replaceChildren(new Option(translate("usersChooseStudent"), ""));
    try {
        const response = await apiRequest("/students?page=1&limit=500");
        const result = response.data || {};
        const students = Array.isArray(result.items) ? result.items : (Array.isArray(result.students) ? result.students : []);
        for (const student of students) {
            const code = String(student.student_code || student.student_id || "").trim();
            if (!code) continue;
            studentCodePicker.add(new Option(`${student.full_name || translate("usersUnnamedUser")} · ${code}`, code));
        }
        const currentCode = String(userForm.elements.student_code.value || "").trim();
        studentCodePicker.value = Array.from(studentCodePicker.options).some((option) => option.value === currentCode) ? currentCode : "";
        studentPickerFeedback.textContent = students.length ? "" : translate("usersNoStudentsToSelect");
        studentPickerFeedback.hidden = students.length > 0;
        studentCodePicker.focus();
    } catch (error) {
        studentPickerFeedback.textContent = error.message;
        studentPickerFeedback.hidden = false;
    } finally {
        selectStudentButton.disabled = false;
    }
}

function cleanOptional(value) {
    const trimmed = String(value || "").trim();
    return trimmed || null;
}

userForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    userFeedback.textContent = "";
    const formData = new FormData(userForm);
    const payload = {
        full_name: String(formData.get("full_name") || "").trim(),
        student_code: cleanOptional(formData.get("student_code")),
        gender: cleanOptional(formData.get("gender")),
        phone: cleanOptional(formData.get("phone")),
        language: String(formData.get("language") || "en")
    };
    // Leave immutable admin roles out; the backend only permits creating teacher/student roles.
    if (!editingUserId || !userForm.elements.role.disabled) {
        payload.role = String(formData.get("role") || "");
    }
    if (!editingUserId) {
        payload.email = String(formData.get("email") || "").trim();
        payload.password = String(formData.get("password") || "");
    }

    setButtonBusy(saveUserButton, true, editingUserId ? "Saving..." : "Creating...");
    try {
        const response = await apiRequest(editingUserId ? `/users/${encodeURIComponent(editingUserId)}` : "/users", {
            method: editingUserId ? "PUT" : "POST",
            body: JSON.stringify(payload)
        });
        closeDialog(userDialog);
        showToast(editingUserId ? "User updated." : "User account created.", "success");
        await loadUsers();
        if (response.data?.id) {
            const updated = currentUsers.find((item) => item.id === response.data.id);
            if (!updated && page !== 1) {
                page = 1;
                await loadUsers();
            }
        }
    } catch (error) {
        userFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        setButtonBusy(saveUserButton, false, "Save user");
    }
});

function openStatusDialog(user, shouldEnable) {
    changingUserId = user.id;
    targetActiveStatus = shouldEnable;
    disableFeedback.textContent = "";
    document.getElementById("disable-dialog-title").textContent = shouldEnable ? translate("usersEnableAccountQuestion") : translate("usersDisableAccountQuestion");
    document.getElementById("disable-dialog-copy").textContent = shouldEnable
        ? `${user.full_name || user.email} ${translate("usersEnableCopy")}`
        : `${user.full_name || user.email} ${translate("usersDisableCopy")}`;
    confirmDisableButton.textContent = shouldEnable ? translate("usersEnableAccount") : translate("usersDisableAccount");
    confirmDisableButton.className = shouldEnable ? "button users-btn-primary" : "button users-btn-danger";
    showDialog(disableDialog);
}

confirmDisableButton.addEventListener("click", async () => {
    if (!changingUserId) return;
    confirmDisableButton.disabled = true;
    confirmDisableButton.classList.add("is-loading");
    try {
        await apiRequest(`/users/${encodeURIComponent(changingUserId)}`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: targetActiveStatus })
        });
        closeDialog(disableDialog);
        showToast(targetActiveStatus ? "Account enabled." : "Account disabled.", "success");
        await loadUsers();
    } catch (error) {
        disableFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        confirmDisableButton.disabled = false;
        confirmDisableButton.classList.remove("is-loading");
        changingUserId = null;
    }
});

importForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    importFeedback.textContent = "";
    importReport.replaceChildren();
    importReport.hidden = true;
    const file = importForm.elements.file.files?.[0];
    if (!file) {
        importFeedback.textContent = "Choose a CSV file to import.";
        return;
    }

    let rows;
    try {
        if (file.size > 1_000_000) throw new Error("Choose a CSV file smaller than 1 MB.");
        rows = await readCsvRows(file);
    } catch (error) {
        importFeedback.textContent = error.message;
        return;
    }
    setButtonBusy(importButton, true, "Importing...");
    try {
        const response = await apiRequest("/users/import", { method: "POST", body: JSON.stringify({ rows }) });
        const result = response.data;
        importFeedback.textContent = `Created ${result.created_count}; failed ${result.failed_count}.`;
        const failedRows = (result.rows || []).filter((row) => row.status === "failed");
        for (const item of failedRows) {
            const line = document.createElement("li");
            line.textContent = `Row ${item.row}${item.email ? ` (${item.email})` : ""}: ${(item.errors || []).join(" ")}`;
            importReport.append(line);
        }
        importReport.hidden = failedRows.length === 0;
        if (result.failed_count === 0) {
            importForm.reset();
            showToast(`Imported ${result.created_count} user accounts.`, "success");
        } else {
            showToast("Import finished with some rows needing attention.", "warning");
        }
        await loadUsers();
    } catch (error) {
        importFeedback.textContent = error.message;
        showToast(error.message, "error");
    } finally {
        setButtonBusy(importButton, false, "Import users");
    }
});

function init() {
    if (!initPage(["admin", "owner"])) return;
    usersCleanupController?.abort();
    usersCleanupController = new AbortController();
    const { signal } = usersCleanupController;

    applyUsersTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceUsersTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupUsersChrome, { once: true, signal });

    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "users") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "users") return;
            updateUsersBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderUsers(currentUsers);
        if (currentUsers.length === 0 && tableBody.textContent.trim()) loadUsers();
    }, { signal });
    document.getElementById("open-create-user").addEventListener("click", openCreateDialog);
    document.getElementById("open-import").addEventListener("click", () => {
        importForm.reset();
        importFeedback.textContent = "";
        importReport.replaceChildren();
        importReport.hidden = true;
        showDialog(importDialog);
    });
    document.getElementById("close-user-dialog").addEventListener("click", () => closeDialog(userDialog));
    document.getElementById("cancel-user-dialog").addEventListener("click", () => closeDialog(userDialog));
    document.getElementById("close-import-dialog").addEventListener("click", () => closeDialog(importDialog));
    document.getElementById("cancel-import-dialog").addEventListener("click", () => closeDialog(importDialog));
    document.getElementById("cancel-disable").addEventListener("click", () => closeDialog(disableDialog));
    selectStudentButton.addEventListener("click", openStudentPicker);
    studentCodePicker.addEventListener("change", () => {
        if (!studentCodePicker.value) return;
        userForm.elements.student_code.value = studentCodePicker.value;
        studentCodePicker.hidden = true;
        studentPickerFeedback.textContent = "";
        studentPickerFeedback.hidden = true;
    });
    userForm.elements.role.addEventListener("change", () => {
        const isStudent = userForm.elements.role.value === "student";
        userForm.elements.student_code.required = isStudent;
    });
    filterForm.addEventListener("submit", (event) => {
        event.preventDefault();
        page = 1;
        loadUsers();
    });
    for (const name of ["role", "is_active"]) {
        filterForm.elements[name].addEventListener("change", () => {
            page = 1;
            loadUsers();
        });
    }
    previousButton.addEventListener("click", () => {
        if (page > 1) {
            page -= 1;
            loadUsers();
        }
    });
    nextButton.addEventListener("click", () => {
        if (page < totalPages) {
            page += 1;
            loadUsers();
        }
    });
    const studentLoginId = new URLSearchParams(window.location.search).get("student_login");
    if (studentLoginId) {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete("student_login");
        window.history.replaceState({}, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
        if (/^\d+$/.test(studentLoginId)) openStudentLoginDialog(studentLoginId);
        else showToast("The student ID is invalid.", "error");
    }
    loadUsers();
}

init();

