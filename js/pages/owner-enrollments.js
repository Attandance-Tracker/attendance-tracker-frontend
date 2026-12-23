import { initPage } from "../core/page.js";

if (initPage(["owner"])) {
    document.title = "Enrollments · Attendance Tracker";

    const storageKey = "attendance-demo-enrollments";
    const defaultEnrollments = [
        { id: "1", student: "DS", className: "Web Development A", date: "2026-12-02", status: "Approved" },
        { id: "2", student: "SC", className: "Database B", date: "2026-12-04", status: "Pending" },
        { id: "3", student: "RK", className: "Networking A", date: "2026-12-08", status: "Approved" }
    ];
    const tableBody = document.getElementById("enrollment-table-body");
    const count = document.getElementById("enrollment-count");
    const search = document.getElementById("enrollment-search");
    const statusFilter = document.getElementById("enrollment-status-filter");
    const dialog = document.getElementById("enrollment-dialog");
    const form = document.getElementById("enrollment-form");
    const idInput = document.getElementById("enrollment-id");
    const studentInput = document.getElementById("enrollment-student");
    const classInput = document.getElementById("enrollment-class");
    const dateInput = document.getElementById("enrollment-date-input");
    const statusInput = document.getElementById("enrollment-status");

    let enrollments = loadEnrollments();

    function loadEnrollments() {
        try {
            const saved = JSON.parse(localStorage.getItem(storageKey));
            return Array.isArray(saved) ? saved : defaultEnrollments;
        } catch {
            return defaultEnrollments;
        }
    }

    function saveEnrollments() {
        localStorage.setItem(storageKey, JSON.stringify(enrollments));
    }

    function formatDate(value) {
        const date = new Date(`${value}T12:00:00`);
        return Number.isNaN(date.getTime())
            ? value
            : new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", year: "numeric" }).format(date);
    }

    function escapeHtml(value) {
        const element = document.createElement("div");
        element.textContent = value;
        return element.innerHTML;
    }

    function render() {
        const query = search.value.trim().toLowerCase();
        const status = statusFilter.value;
        const filtered = enrollments.filter((item) =>
            (status === "all" || item.status === status)
            && [item.student, item.className, item.status].some((value) => value.toLowerCase().includes(query))
        );

        count.textContent = `${filtered.length} ${filtered.length === 1 ? "record" : "records"}`;
        tableBody.innerHTML = filtered.length ? filtered.map((item) => `
            <tr>
                <td data-label="Student"><span class="enrollment-avatar">${escapeHtml(item.student)}</span></td>
                <td data-label="Class">${escapeHtml(item.className)}</td>
                <td data-label="Date">${formatDate(item.date)}</td>
                <td data-label="Status"><span class="enrollment-status ${item.status.toLowerCase()}">${escapeHtml(item.status)}</span></td>
                <td data-label="Actions">
                    <div class="enrollment-actions">
                        <button type="button" class="enrollment-edit" data-id="${escapeHtml(item.id)}">Edit</button>
                        <button type="button" class="enrollment-delete" data-id="${escapeHtml(item.id)}">Delete</button>
                    </div>
                </td>
            </tr>
        `).join("") : '<tr><td class="enrollment-empty" colspan="5">No enrollments match your filters.</td></tr>';
    }

    function openDialog(enrollment = null) {
        form.reset();
        idInput.value = enrollment?.id || "";
        studentInput.value = enrollment?.student || "";
        classInput.value = enrollment?.className || "";
        dateInput.value = enrollment?.date || new Date().toISOString().slice(0, 10);
        statusInput.value = enrollment?.status || "Pending";
        document.getElementById("enrollment-dialog-title").textContent = enrollment ? "Edit enrollment" : "Add enrollment";
        dialog.showModal();
    }

    function closeDialog() {
        dialog.close();
    }

    document.getElementById("add-enrollment").addEventListener("click", () => openDialog());
    document.querySelector(".enrollment-dialog-close").addEventListener("click", closeDialog);
    document.querySelector(".enrollment-cancel").addEventListener("click", closeDialog);
    search.addEventListener("input", render);
    statusFilter.addEventListener("change", render);

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const record = {
            id: idInput.value || String(Date.now()),
            student: studentInput.value.trim(),
            className: classInput.value.trim(),
            date: dateInput.value,
            status: statusInput.value
        };
        const existingIndex = enrollments.findIndex((item) => item.id === idInput.value);
        if (existingIndex >= 0) enrollments[existingIndex] = record;
        else enrollments.unshift(record);
        saveEnrollments();
        closeDialog();
        render();
    });

    tableBody.addEventListener("click", (event) => {
        const editButton = event.target.closest(".enrollment-edit");
        const deleteButton = event.target.closest(".enrollment-delete");
        if (editButton) {
            openDialog(enrollments.find((item) => item.id === editButton.dataset.id));
        } else if (deleteButton) {
            const item = enrollments.find((record) => record.id === deleteButton.dataset.id);
            if (item && window.confirm(`Delete ${item.student}'s enrollment?`)) {
                enrollments = enrollments.filter((record) => record.id !== deleteButton.dataset.id);
                saveEnrollments();
                render();
            }
        }
    });

    const date = new Date();
    document.getElementById("enrollment-date").textContent =
        new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "2-digit", year: "numeric" }).format(date);
    render();
}
