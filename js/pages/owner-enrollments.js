// Load enrollment records only from the API; never seed browser-only records.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";

if (initPage(["admin", "teacher"])) {
    const tableBody = document.getElementById("enrollment-table-body");
    const count = document.getElementById("enrollment-count");
    const search = document.getElementById("enrollment-search");
    const statusFilter = document.getElementById("enrollment-status-filter");
    const addButton = document.getElementById("add-enrollment");
    const dialog = document.getElementById("enrollment-dialog");
    let enrollments = [];

    addButton.hidden = true;
    dialog.hidden = true;
    document.querySelector(".enrollment-tools").hidden = true;
    document.getElementById("enrollment-date").textContent = new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "2-digit",
        year: "numeric"
    }).format(new Date());

    function showState(message, error = false) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.className = "enrollment-empty";
        cell.colSpan = 5;
        cell.textContent = message;
        if (error) {
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "button button-secondary";
            retry.textContent = "Try again";
            retry.addEventListener("click", loadEnrollments);
            cell.append(document.createElement("br"), retry);
        }
        row.append(cell);
        tableBody.replaceChildren(row);
    }

    function render() {
        const query = search.value.trim().toLowerCase();
        const status = statusFilter.value;
        const filtered = enrollments.filter((item) =>
            (status === "all" || item.status === status)
            && [item.student_name, item.class_name, item.status]
                .some((value) => String(value || "").toLowerCase().includes(query))
        );
        tableBody.replaceChildren();
        count.textContent = `${filtered.length} ${filtered.length === 1 ? "record" : "records"}`;
        if (!filtered.length) {
            showState("No enrollment records were returned.");
            return;
        }
        for (const item of filtered) {
            const row = document.createElement("tr");
            for (const value of [item.student_name, item.class_name, item.date, item.status]) {
                const cell = document.createElement("td");
                cell.textContent = value || "—";
                row.append(cell);
            }
            const actionCell = document.createElement("td");
            actionCell.textContent = "—";
            row.append(actionCell);
            tableBody.append(row);
        }
    }

    async function loadEnrollments() {
        count.textContent = "Loading...";
        showState("Loading enrollment records...");
        try {
            const response = await apiRequest("/enrollments");
            enrollments = response.data.enrollments || response.data.items || [];
            render();
        } catch (error) {
            enrollments = [];
            count.textContent = "";
            showState(error.message, true);
        }
    }

    search.addEventListener("input", render);
    statusFilter.addEventListener("change", render);
    loadEnrollments();
}
