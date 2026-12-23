import { initPage } from "../core/page.js";

if (initPage(["user", "student"])) {
    document.title = "User Dashboard · Attendance Tracker";
}
