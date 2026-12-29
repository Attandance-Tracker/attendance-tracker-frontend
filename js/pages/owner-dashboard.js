import { initPage } from "../core/page.js";

if (initPage(["admin"])) {
    document.title = "Owner Dashboard · Attendance Tracker";
}
