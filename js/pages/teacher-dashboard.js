import { initPage } from "../core/page.js";

if (initPage(["teacher"])) {
    document.title = "Teacher Dashboard · Attendance Tracker";
}
