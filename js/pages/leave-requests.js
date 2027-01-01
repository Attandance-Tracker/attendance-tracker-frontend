// Submit student leave requests and let staff review only their authorized classes.
import { getRole } from "../core/auth.js";
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

let page = 1;
let totalPages = 1;
let loading = false;

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let lrCleanupController = null;
let lrTheme = "dark";

function isDarkLr() {
    return lrTheme !== "light";
}

function updateLrThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkLr();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyLrTheme(theme) {
    lrTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "leave-requests") {
        document.body.dataset.overviewTheme = lrTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, lrTheme);
    updateLrThemeIcon();
}

function updateLrBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "leave-requests") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("leaveTitle") || "Leave requests";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "lr-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "lr-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "lr-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceLrTopbar(signal) {
    updateLrBreadcrumb();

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
    if (langBtn && langBtn.dataset.lrEnhanced !== "true") {
        langBtn.dataset.lrEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="lr-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="lr-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "leave-requests") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyLrTheme(isDarkLr() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateLrThemeIcon();
}

function cleanupLrChrome() {
    lrCleanupController?.abort();
    lrCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.lrEnhanced;
}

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
        const classLine = makeElement("span", request.class?.name || t("leaveAllClasses"), "lr-class-pill");
        const dates = makeElement("p", "", "workflow-dates");
        dates.innerHTML = '<svg class="lr-date-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
        const dateText = document.createElement("span");
        dateText.textContent = `${request.start_date} – ${request.end_date}`;
        dates.append(dateText);
        const reason = makeElement("p", request.reason, "workflow-reason");
        card.append(top, classLine, dates, reason);
        if (request.review_note) {
            card.append(makeElement("p", `${t("leaveReviewNote")}: ${request.review_note}`, "workflow-meta"));
        }
        if (request.attachment_url) {
            const attachment = makeElement("button", t("leaveViewAttachment"), "button lr-btn-dark button-small");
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
            const approve = makeElement("button", t("leaveApprove"), "button lr-btn-primary");
            approve.type = "button";
            approve.addEventListener("click", () => reviewRequest(request.id, "approve", note.value, approve));
            const reject = makeElement("button", t("leaveReject"), "button lr-btn-danger");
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
        form.reset();
        document.getElementById("leave-end").min = "";
        page = 1;
        let attachmentError = null;
        if (file) {
            try {
                const extension = file.name.split(".").pop()?.toLowerCase();
                const mimeType = file.type || ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" })[extension] || "application/octet-stream";
                await apiRequest(`/leave/${encodeURIComponent(response.data.id)}/attachment`, {
                    method: "PUT",
                    headers: { "Content-Type": mimeType, "X-File-Name": encodeURIComponent(file.name) },
                    body: file
                });
            } catch (error) {
                attachmentError = error;
            }
        }
        showToast(
            t("leaveSubmitted"),
            attachmentError ? "warning" : "success",
            attachmentError ? `${t("leaveAttachmentFailed")} ${attachmentError.message}` : undefined
        );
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
    lrCleanupController?.abort();
    lrCleanupController = new AbortController();
    const { signal } = lrCleanupController;

    applyLrTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceLrTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupLrChrome, { once: true, signal });

    const isStudent = getRole() === "student";
    document.getElementById("leave-create-card").hidden = !isStudent;
    const leaveStart = document.getElementById("leave-start");
    const leaveEnd = document.getElementById("leave-end");
    leaveStart.addEventListener("change", () => {
        leaveEnd.min = leaveStart.value;
    });
    document.getElementById("leave-create-form").addEventListener("submit", submitRequest);
    document.getElementById("leave-refresh").addEventListener("click", loadRequests);
    document.getElementById("leave-retry").addEventListener("click", loadRequests);
    document.getElementById("leave-previous").addEventListener("click", () => { page = Math.max(1, page - 1); loadRequests(); });
    document.getElementById("leave-next").addEventListener("click", () => { page = Math.min(totalPages, page + 1); loadRequests(); });
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "leave-requests") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "leave-requests") return;
            updateLrBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        loadRequests();
    }, { signal });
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
