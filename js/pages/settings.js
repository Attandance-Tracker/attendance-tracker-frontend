// Edit school-wide attendance rules and maintain the holiday calendar.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";
import { readCsvRows } from "../core/csv.js";

let holidays = [];
let editingHolidayId = "";
let loadingHolidays = false;
let loadingSettings = false;
let holidaysLoadError = "";

const byId = (id) => document.getElementById(id);
const t = (key) => translate(key);

function node(tag, value = "", className = "") {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
}

function setSettingsError(error) {
    byId("settings-error-message").textContent = error.message;
    byId("settings-error").hidden = false;
    byId("settings-loading").hidden = true;
    byId("settings-form").hidden = true;
}

function fillSettings(data) {
    byId("school-name").value = data.school_name || "";
    byId("late-default").value = data.late_after_minutes_default;
    byId("minimum-rate").value = data.min_attendance_rate;
    byId("face-threshold").value = data.face_match_threshold;
    byId("face-margin").value = data.face_match_margin ?? 0.05;
    byId("absence-alert").value = data.consecutive_absence_alert;
    byId("geofence-enabled").checked = Boolean(data.geofence_enabled);
    byId("geofence-lat").value = data.geofence_lat ?? "";
    byId("geofence-lng").value = data.geofence_lng ?? "";
    byId("geofence-radius").value = data.geofence_radius_m ?? "";
    byId("email-enabled").checked = false;
    byId("email-enabled").disabled = true;
    const preview = byId("school-logo-preview");
    preview.hidden = !data.logo_url;
    preview.src = data.logo_url || "";
}

async function loadSettings() {
    if (loadingSettings) return;
    loadingSettings = true;
    byId("settings-loading").hidden = false;
    byId("settings-error").hidden = true;
    try {
        const response = await apiRequest("/settings");
        fillSettings(response.data);
        byId("settings-form").hidden = false;
    } catch (error) {
        setSettingsError(error);
    } finally {
        byId("settings-loading").hidden = true;
        loadingSettings = false;
    }
}

function setHolidayState(state) {
    byId("holidays-loading").hidden = state !== "loading";
    byId("holidays-error").hidden = state !== "error";
    byId("holidays-empty").hidden = state !== "empty";
    byId("holidays-table-wrap").hidden = state !== "data";
}

function renderHolidays() {
    const body = byId("holidays-table-body");
    body.replaceChildren();
    for (const holiday of holidays) {
        const row = node("tr");
        const actions = node("td");
        const wrapper = node("div", "", "holiday-row-actions");
        const edit = node("button", t("edit"), "button button-quiet button-small");
        edit.type = "button";
        edit.addEventListener("click", () => beginEdit(holiday));
        const remove = node("button", t("delete"), "button button-danger button-small");
        remove.type = "button";
        remove.addEventListener("click", () => removeHoliday(holiday, remove));
        wrapper.append(edit, remove);
        actions.append(wrapper);
        row.append(node("td", holiday.date), node("td", holiday.name), actions);
        body.append(row);
    }
    setHolidayState(holidaysLoadError ? "error" : holidays.length ? "data" : "empty");
}

async function loadHolidays() {
    if (loadingHolidays) return;
    loadingHolidays = true;
    holidaysLoadError = "";
    setHolidayState("loading");
    byId("holidays-error-message").textContent = "";
    try {
        const response = await apiRequest("/settings/holidays?page=1&limit=200");
        holidays = response.data.items || [];
        renderHolidays();
    } catch (error) {
        holidaysLoadError = error.message;
        byId("holidays-error-message").textContent = error.message;
        setHolidayState("error");
    } finally {
        loadingHolidays = false;
    }
}

function beginEdit(holiday) {
    editingHolidayId = holiday.id;
    byId("holiday-date").value = holiday.date;
    byId("holiday-name").value = holiday.name;
    byId("holiday-save").textContent = t("saveChanges");
    byId("holiday-cancel-edit").hidden = false;
    byId("holiday-date").focus();
}

function resetHolidayForm() {
    editingHolidayId = "";
    byId("holiday-form").reset();
    byId("holiday-save").textContent = t("addHoliday");
    byId("holiday-cancel-edit").hidden = true;
}

async function saveHoliday(event) {
    event.preventDefault();
    const body = {
        date: byId("holiday-date").value,
        name: byId("holiday-name").value.trim()
    };
    const button = byId("holiday-save");
    button.disabled = true;
    try {
        await apiRequest(editingHolidayId
            ? `/settings/holidays/${encodeURIComponent(editingHolidayId)}`
            : "/settings/holidays", {
            method: editingHolidayId ? "PUT" : "POST",
            body: JSON.stringify(body)
        });
        showToast(editingHolidayId ? t("holidayUpdated") : t("holidayCreated"), "success");
        resetHolidayForm();
        await loadHolidays();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

async function removeHoliday(holiday, button) {
    if (!window.confirm(`${t("deleteHolidayConfirm")} ${holiday.date} · ${holiday.name}`)) return;
    button.disabled = true;
    try {
        await apiRequest(`/settings/holidays/${encodeURIComponent(holiday.id)}`, { method: "DELETE" });
        showToast(t("holidayDeleted"), "success");
        await loadHolidays();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

async function importHolidayCsv() {
    const file = byId("holiday-csv").files[0];
    if (!file) {
        showToast(t("chooseCsvFile"), "error");
        return;
    }
    const button = byId("holiday-import");
    button.disabled = true;
    try {
        if (file.size > 1_000_000) throw new Error("Choose a CSV file smaller than 1 MB.");
        const rows = await readCsvRows(file);
        const response = await apiRequest("/settings/holidays/import", { method: "POST", body: JSON.stringify({ rows }) });
        const result = response.data;
        const target = byId("holiday-import-results");
        target.replaceChildren(
            node("strong", `${t("createdCount")}: ${result.created_count} · ${t("updatedCount")}: ${result.updated_count} · ${t("failedCount")}: ${result.failed_count}`)
        );
        for (const row of result.rows || []) {
            if (row.status === "failed") target.append(node("p", `${t("row")} ${row.row}: ${row.error}`));
        }
        target.hidden = false;
        byId("holiday-csv").value = "";
        showToast(t("holidayImportComplete"), "success");
        await loadHolidays();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

async function saveSettings(event) {
    event.preventDefault();
    const body = {
        school_name: byId("school-name").value.trim(),
        late_after_minutes_default: Number(byId("late-default").value),
        min_attendance_rate: Number(byId("minimum-rate").value),
        face_match_threshold: Number(byId("face-threshold").value),
        face_match_margin: Number(byId("face-margin").value),
        geofence_lat: byId("geofence-lat").value || null,
        geofence_lng: byId("geofence-lng").value || null,
        geofence_radius_m: byId("geofence-radius").value || null,
        consecutive_absence_alert: Number(byId("absence-alert").value),
        geofence_enabled: byId("geofence-enabled").checked,
        email_notifications_enabled: byId("email-enabled").checked
    };
    const logo = byId("school-logo").files[0];
    const button = byId("settings-save");
    button.disabled = true;
    try {
        if (logo) {
            if (logo.size > 500 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(logo.type)) {
                throw new Error("Choose a PNG, JPG, or WebP school logo smaller than 500 KB.");
            }
            body.logo_data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error("Could not read the selected logo."));
                reader.readAsDataURL(logo);
            });
        }
        const response = await apiRequest("/settings", { method: "PUT", body: JSON.stringify(body) });
        fillSettings(response.data);
        byId("school-logo").value = "";
        showToast(t("settingsSaved"), "success");
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        button.disabled = false;
    }
}

function useCurrentLocation() {
    if (!navigator.geolocation) {
        showToast(t("locationUnavailable"), "error");
        return;
    }
    const button = byId("use-current-location");
    button.disabled = true;
    navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
            byId("geofence-lat").value = coords.latitude.toFixed(7);
            byId("geofence-lng").value = coords.longitude.toFixed(7);
            button.disabled = false;
        },
        () => {
            button.disabled = false;
            showToast(t("locationPermissionRequired"), "error");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

const OVERVIEW_THEME_KEY = "overview_theme";
const CLEANUP_EVENT = "attendance:pagewillchange";
let stCleanupController = null;
let stTheme = "dark";

function isDarkSt() {
    return stTheme !== "light";
}

function updateStThemeIcon() {
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = isDarkSt();
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    button.innerHTML = dark
        ? '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
        : '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
}

function applyStTheme(theme) {
    stTheme = theme === "light" ? "light" : "dark";
    if (document.body.dataset.spaPage === "settings") {
        document.body.dataset.overviewTheme = stTheme;
    }
    sessionStorage.setItem(OVERVIEW_THEME_KEY, stTheme);
    updateStThemeIcon();
}

function updateStBreadcrumb() {
    const pageName = document.querySelector(".topbar-page-name");
    if (!pageName || document.body.dataset.spaPage !== "settings") return;
    const rootText = (translate("overviewEyebrow") || "School Overview")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const currentText = translate("navSettings") || "Settings";
    pageName.innerHTML = "";
    const root = document.createElement("span");
    root.className = "st-crumb-root";
    root.textContent = rootText;
    const sep = document.createElement("span");
    sep.className = "st-crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    const current = document.createElement("span");
    current.className = "st-crumb-current";
    current.textContent = currentText;
    pageName.append(root, sep, current);
}

function enhanceStTopbar(signal) {
    updateStBreadcrumb();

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
    if (langBtn && langBtn.dataset.stEnhanced !== "true") {
        langBtn.dataset.stEnhanced = "true";
        const locale = localStorage.getItem("attendance_locale") || "en";
        langBtn.innerHTML = `
            <svg class="st-lang-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span class="topbar-language-label">${locale === "km" ? "Kh" : "Eng"}</span>
            <svg class="st-lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        `;
    }


    const themeButton = document.getElementById("theme-toggle");
    if (themeButton) {
        themeButton.addEventListener("click", (event) => {
            if (document.body.dataset.spaPage !== "settings") return;
            event.stopImmediatePropagation();
            event.preventDefault();
            applyStTheme(isDarkSt() ? "light" : "dark");
        }, { capture: true, signal });
    }
    updateStThemeIcon();
}

function cleanupStChrome() {
    stCleanupController?.abort();
    stCleanupController = null;
    delete document.body.dataset.overviewTheme;
    const langBtn = document.getElementById("language-toggle");
    if (langBtn) delete langBtn.dataset.stEnhanced;
}

async function init() {
    if (!initPage(["admin"])) return;
    stCleanupController?.abort();
    stCleanupController = new AbortController();
    const { signal } = stCleanupController;

    applyStTheme(sessionStorage.getItem(OVERVIEW_THEME_KEY) || "dark");
    enhanceStTopbar(signal);
    window.addEventListener(CLEANUP_EVENT, cleanupStChrome, { once: true, signal });

    byId("email-enabled").disabled = true;
    byId("settings-form").addEventListener("submit", saveSettings);
    byId("settings-retry").addEventListener("click", loadSettings);
    byId("holiday-form").addEventListener("submit", saveHoliday);
    byId("holiday-cancel-edit").addEventListener("click", resetHolidayForm);
    byId("holiday-import").addEventListener("click", importHolidayCsv);
    byId("holidays-retry").addEventListener("click", loadHolidays);
    byId("use-current-location").addEventListener("click", useCurrentLocation);
    document.addEventListener("localechange", () => {
        if (document.body.dataset.spaPage !== "settings") return;
        queueMicrotask(() => {
            if (document.body.dataset.spaPage !== "settings") return;
            updateStBreadcrumb();
            const label = document.querySelector("#language-toggle .topbar-language-label");
            if (label) {
                const loc = localStorage.getItem("attendance_locale") || "en";
                label.textContent = loc === "km" ? "Kh" : "Eng";
            }
        });
        renderHolidays();
    }, { signal });
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await Promise.all([loadSettings(), loadHolidays()]);
    } catch (error) {
        setSettingsError(error);
    }
}

init();
