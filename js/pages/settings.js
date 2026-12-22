// Edit school-wide attendance rules and maintain the holiday calendar.
import { apiRequest } from "../core/api.js";
import { initPage } from "../core/page.js";
import { setLocale, translate } from "../core/i18n.js";
import { showToast } from "../core/toast.js";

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
    byId("absence-alert").value = data.consecutive_absence_alert;
    byId("geofence-enabled").checked = Boolean(data.geofence_enabled);
    byId("geofence-lat").value = data.geofence_lat ?? "";
    byId("geofence-lng").value = data.geofence_lng ?? "";
    byId("geofence-radius").value = data.geofence_radius_m ?? "";
    byId("email-enabled").checked = Boolean(data.email_notifications_enabled);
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
        remove.addEventListener("click", () => removeHoliday(holiday));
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
    }
}

async function removeHoliday(holiday) {
    if (!window.confirm(`${t("deleteHolidayConfirm")} ${holiday.date} · ${holiday.name}`)) return;
    try {
        await apiRequest(`/settings/holidays/${encodeURIComponent(holiday.id)}`, { method: "DELETE" });
        showToast(t("holidayDeleted"), "success");
        await loadHolidays();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function importHolidayCsv() {
    const file = byId("holiday-csv").files[0];
    if (!file) {
        showToast(t("chooseCsvFile"), "error");
        return;
    }
    const body = new FormData();
    body.append("file", file);
    const button = byId("holiday-import");
    button.disabled = true;
    try {
        const response = await apiRequest("/settings/holidays/import", { method: "POST", body });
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
    const body = new FormData();
    for (const [key, id] of [
        ["school_name", "school-name"],
        ["late_after_minutes_default", "late-default"],
        ["min_attendance_rate", "minimum-rate"],
        ["face_match_threshold", "face-threshold"],
        ["geofence_lat", "geofence-lat"],
        ["geofence_lng", "geofence-lng"],
        ["geofence_radius_m", "geofence-radius"],
        ["consecutive_absence_alert", "absence-alert"]
    ]) body.append(key, byId(id).value);
    body.append("geofence_enabled", String(byId("geofence-enabled").checked));
    body.append("email_notifications_enabled", String(byId("email-enabled").checked));
    const logo = byId("school-logo").files[0];
    if (logo) body.append("logo", logo);
    const button = byId("settings-save");
    button.disabled = true;
    try {
        const response = await apiRequest("/settings", { method: "PUT", body });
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

async function init() {
    if (!initPage(["admin"])) return;
    byId("settings-form").addEventListener("submit", saveSettings);
    byId("settings-retry").addEventListener("click", loadSettings);
    byId("holiday-form").addEventListener("submit", saveHoliday);
    byId("holiday-cancel-edit").addEventListener("click", resetHolidayForm);
    byId("holiday-import").addEventListener("click", importHolidayCsv);
    byId("holidays-retry").addEventListener("click", loadHolidays);
    byId("use-current-location").addEventListener("click", useCurrentLocation);
    document.addEventListener("localechange", renderHolidays);
    try {
        await setLocale(localStorage.getItem("attendance_locale") || "en");
        await Promise.all([loadSettings(), loadHolidays()]);
    } catch (error) {
        setSettingsError(error);
    }
}

init();
