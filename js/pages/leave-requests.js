// Submit student leave requests and let staff review only their authorized classes.
import { getRole } from "../core/auth.js";
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let page = 1;
let totalPages = 1;
let loading = false;

function t(key) {
    return translate(key);
}

function makeElement(tag, text = "", className = "") {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function statusKey(status) {
    return ({ pending: "leavePending", approved: "leaveApproved", rejected: "leaveRejected" })[status] || status;
}

function renderRequests(items) {
    const target = document.getElementById("leave-request-list");
    target.replaceChildren();
    const isStaff = ["admin", "teacher"].includes(getRole());
    for (const request of items) {
        const card = makeElement("article", "", "workflow-record");
        const top = makeElement("div", "", "workflow-record-heading");
        const title = makeElement("h3", request.student?.full_name || t("leaveRequestTitle"));
        const badge = makeElement("span", t(statusKey(request.status)), `badge leave-status-${request.status}`);
        top.append(title, badge);
        const classLine = makeElement("p", request.class?.name || t("leaveAllClasses"), "workflow-meta");
        const dates = makeElement("p", `${request.start_date} – ${request.end_date}`, "workflow-dates");
        const reason = makeElement("p", request.reason, "workflow-reason");
        card.append(top, classLine, dates, reason);
        if (request.review_note) {
            card.append(makeElement("p", `${t("leaveReviewNote")}: ${request.review_note}`, "workflow-meta"));
        }
        if (request.attachment_url) {
            const attachment = makeElement("button", t("leaveViewAttachment"), "button button-quiet button-small");
            attachment.type = "button";
            attachment.addEventListener("click", async () => {
                attachment.disabled = true;
                try {
                    const response = await apiRequest(request.attachment_url, { responseType: "blob" });
                    const url = URL.createObjectURL(response.data);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "leave-attachment";
                    link.click();
                    URL.revokeObjectURL(url);
                } catch (error) {
                    showToast(error.message, "error");
                } finally {
                    attachment.disabled = false;
                }
            });
            card.append(attachment);
        }
        if (isStaff && request.status === "pending") {
            const review = makeElement("div", "", "leave-review");
            const noteLabel = makeElement("label", t("leaveReviewNote"), "field-label");
            const note = makeElement("textarea");
            note.maxLength = 1000;
            note.rows = 2;
            noteLabel.append(note);
            const approve = makeElement("button", t("leaveApprove"), "button");
            approve.type = "button";
            approve.addEventListener("click", () => reviewRequest(request.id, "approve", note.value, approve));
            const reject = makeElement("button", t("leaveReject"), "button button-danger");
            reject.type = "button";
            reject.addEventListener("click", () => reviewRequest(request.id, "reject", note.value, reject));
            const actions = makeElement("div", "", "workflow-actions");
            actions.append(approve, reject);
            review.append(noteLabel, actions);
            card.append(review);
        }
        target.append(card);
    }
}

async function loadRequests() {
    if (loading) return;
    loading = true;
    document.getElementById("leave-error").hidden = true;
    document.getElementById("leave-loading").hidden = false;
    try {
        const response = await apiRequest(`/leave?page=${page}&limit=20`);
        const data = response.data;
        totalPages = Math.max(1, data.total_pages || 1);
        renderRequests(data.items || []);
        document.getElementById("leave-empty").hidden = Boolean(data.items?.length);
        document.getElementById("leave-pagination").hidden = totalPages <= 1;
        document.getElementById("leave-page-label").textContent = `${t("page")} ${page} ${t("of")} ${totalPages}`;
        document.getElementById("leave-previous").disabled = page <= 1;
        document.getElementById("leave-next").disabled = page >= totalPages;
    } catch (error) {
        document.getElementById("leave-error-message").textContent = error.message;
        document.getElementById("leave-error").hidden = false;
    } finally {
        document.getElementById("leave-loading").hidden = true;
        loading = false;
    }
}

async function loadStudentClasses() {
    const response = await apiRequest("/reports/student-dashboard");
    const select = document.getElementById("leave-class");
    for (const classRecord of response.data.classes || []) {
        select.append(new Option(`${classRecord.name} · ${classRecord.subject || ""}`, classRecord.id));
    }
}

async function submitRequest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    const file = document.getElementById("leave-attachment").files[0];
    if (file && file.size > 5 * 1024 * 1024) {
        showToast(t("leaveFileTooLarge"), "error");
        return;
    }
    const body = {
        class_id: document.getElementById("leave-class").value || null,
        start_date: document.getElementById("leave-start").value,
        end_date: document.getElementById("leave-end").value,
        reason: document.getElementById("leave-reason").value.trim()
    };
    submit.disabled = true;
    try {
        const response = await apiRequest("/leave", { method: "POST", body: JSON.stringify(body) });
        if (file) {
            await apiRequest(`/leave/${encodeURIComponent(response.data.id)}/attachment`, {
                method: "PUT",
                headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
                body: file
            });
        }
        form.reset();
        page = 1;
        showToast(t("leaveSubmitted"), "success");
        await loadRequests();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        submit.disabled = false;
    }
}

async function reviewRequest(requestId, decision, reviewNote, button) {
    const action = decision === "approve" ? t("leaveApprove") : t("leaveReject");
    if (!window.confirm(`${action}?`)) return;
    const buttons = button.closest(".leave-review")?.querySelectorAll("button") || [button];
    buttons.forEach((item) => { item.disabled = true; });
    try {
        await apiRequest(`/leave/${encodeURIComponent(requestId)}/${decision}`, {
            method: "PATCH",
            body: JSON.stringify({ review_note: reviewNote.trim() })
        });
        showToast(decision === "approve" ? t("leaveApprovedToast") : t("leaveRejectedToast"), "success");
        await loadRequests();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        buttons.forEach((item) => { item.disabled = false; });
    }
}

function init() {
    if (!initPage(["admin", "teacher", "student"])) return;
    const isStudent = getRole() === "student";
    document.getElementById("leave-create-card").hidden = !isStudent;
    document.getElementById("leave-create-form").addEventListener("submit", submitRequest);
    document.getElementById("leave-refresh").addEventListener("click", loadRequests);
    document.getElementById("leave-retry").addEventListener("click", loadRequests);
    document.getElementById("leave-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadRequests(); });
    document.getElementById("leave-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadRequests(); });
    document.addEventListener("localechange", loadRequests);
    setLocale(localStorage.getItem("attendance_locale") || "en").catch((error) => console.error("Language setup failed:", error));
    const startup = isStudent
        ? loadStudentClasses().catch((error) => showToast(error.message, "error"))
        : Promise.resolve();
    startup.then(loadRequests).catch((error) => {
        document.getElementById("leave-error-message").textContent = error.message;
        document.getElementById("leave-error").hidden = false;
        document.getElementById("leave-loading").hidden = true;
    });
}

init();
