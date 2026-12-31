import { initPage } from "../core/page.js";
import { setLocale } from "../core/i18n.js";

async function init() {
    if (!initPage(["admin", "teacher", "student"])) return;
    await setLocale(localStorage.getItem("attendance_locale") || "en");
}

init();
