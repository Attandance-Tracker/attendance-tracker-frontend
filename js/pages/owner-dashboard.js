import { initPage } from "../core/page.js";

if (initPage(["owner"])) {
    document.title = "Owner Dashboard · Attendance Tracker";
}
