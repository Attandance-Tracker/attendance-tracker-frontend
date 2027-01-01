// Render role-specific navigation and account actions in the shared shell.
import { getProfile, getRole, logout } from "../core/auth.js";
import { apiRequest } from "../core/api.js";
import { toggleLocale, translate } from "../core/i18n.js";

let sidebarAvatarObjectUrl = null;
let profileUpdateListenerInstalled = false;

const navigation = {
    owner: [
        ["navOwnerDashboard", "owner-dashboard.html"],
        ["navStudents", "students.html"],
        ["navTeachers", "users.html"],
        ["navClasses", "classes.html"],
        ["navEnrollments", "owner-enrollments.html"],
        ["navAttendanceRecords", "audit-log.html"],
        ["navReports", "reports.html"]
    ],
    admin: [
        ["navOverview", "dashboard.html"],
        ["navClasses", "classes.html"],
        ["navStudents", "students.html"],
        ["navUsers", "users.html"],
        ["navTakeAttendance", "take-attendance.html"],
        ["navFaceData", "face-scan.html"],
        ["navReports", "reports.html"],
        ["navLeaveRequests", "leave-requests.html"],
        ["navNotifications", "notifications.html"],
        ["navAuditLog", "audit-log.html"],
        ["navSettings", "settings.html"]
    ],
    teacher: [
        ["navOverview", "teacher-dashboard.html"],
        ["navClasses", "classes.html"],
        ["navStudents", "students.html"],
        ["navTakeAttendance", "take-attendance.html"],
        ["navReports", "reports.html"],
        ["navLeaveRequests", "leave-requests.html"],
        ["navNotifications", "notifications.html"]
    ],
    user: [
        ["navStudentDashboard", "user-dashboard.html"],
        ["navCheckIn", "check-in.html"],
        ["navLeaveRequests", "leave-requests.html"],
        ["navNotifications", "notifications.html"]
    ],
    student: [
        ["navStudentDashboard", "user-dashboard.html"],
        ["navCheckIn", "check-in.html"],
        ["navLeaveRequests", "leave-requests.html"],
        ["navNotifications", "notifications.html"]
    ]
};

const iconPaths = {
    navOverview: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
    navClasses: '<path d="m3 7 9-4 9 4-9 4-9-4Z"/><path d="M7 9v6c2 2 8 2 10 0V9M21 7v7"/>',
    navStudents: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    navUsers: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
    navTakeAttendance: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18M8 15l2 2 5-5"/>',
    navFaceData: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="4"/>',
    navReports: '<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>',
    navLeaveRequests: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    navNotifications: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/>',
    navAuditLog: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    navSettings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-2.83 2.83-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21h-4v-.17a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06-2.83-2.83.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3v-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06 2.83-2.83.06.06A1.65 1.65 0 0 0 8.92 4.7h.08a1.65 1.65 0 0 0 1-1.51V3h4v.19a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06 2.83 2.83-.06.06A1.65 1.65 0 0 0 19.4 9v.01a1.65 1.65 0 0 0 1.51 1H21v4h-.09A1.65 1.65 0 0 0 19.4 15Z"/>',
    navProfile: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
    navOwnerDashboard: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
    navTeachers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    navEnrollments: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    navAttendanceRecords: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18M8 15l2 2 5-5"/>',
    navLogout: '<path d="M10 17l5-5-5-5M15 12H3M14 3h6a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-6"/>',
    navStudentDashboard: '<path d="M3 11 12 3l9 8"/><path d="M5 10v11h14V10M9 21v-6h6v6"/>',
    navCheckIn: '<path d="M20 13V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8"/><path d="m16 19 2 2 4-4"/>'
};

function icon(key) {
    return `<svg class="sidebar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[key] || iconPaths.navOverview}</svg>`;
}

function attendanceMenu(currentPage, currentHash) {
    const destinations = [
        { label: "navAttendanceUpcoming", href: "./take-attendance.html", page: "take-attendance.html", hash: "" },
        { label: "navAttendanceSessionClass", href: "./session-class.html", page: "session-class.html", hash: "" }
    ];
    const activeDestination = destinations.some((destination) => destination.page === currentPage && destination.hash === currentHash);
    const group = document.createElement("details");
    group.className = "sidebar-menu-group";
    group.open = activeDestination;

    const trigger = document.createElement("summary");
    trigger.className = "sidebar-menu-trigger";
    trigger.innerHTML = `${icon("navTakeAttendance")}<span class="sidebar-menu-title" data-i18n="navTakeAttendance"></span><svg class="sidebar-menu-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
    trigger.querySelector(".sidebar-menu-title").textContent = translate("navTakeAttendance");
    group.append(trigger);

    const subnav = document.createElement("div");
    subnav.className = "sidebar-subnav";
    for (const destination of destinations) {
        const link = document.createElement("a");
        link.className = "sidebar-subnav-link";
        link.href = destination.href;
        link.dataset.i18n = destination.label;
        link.textContent = translate(destination.label);
        if (destination.page === currentPage && destination.hash === currentHash) link.setAttribute("aria-current", "page");
        subnav.append(link);
    }
    group.append(subnav);
    return group;
}

export function renderSidebar() {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    if (!profileUpdateListenerInstalled) {
        window.addEventListener("attendance:profileupdated", renderSidebar);
        profileUpdateListenerInstalled = true;
    }

    const role = getRole();
    const profile = getProfile();
    const links = navigation[role] || [];
    const currentPage = window.location.pathname.split("/").at(-1);
    const currentHash = window.location.hash;
    const primaryKeys = role === "owner"
        ? new Set(["navOwnerDashboard", "navClasses", "navAttendanceRecords", "navStudents"])
        : role === "student" || role === "user"
            ? new Set(["navStudentDashboard", "navCheckIn", "navLeaveRequests", "navNotifications"])
            : new Set(["navOverview", "navClasses", "navTakeAttendance", "navStudents"]);
    const centerKeys = new Set(["navTakeAttendance", "navCheckIn", "navAttendanceRecords"]);
    const shortMobileLabels = {
        navOverview: "Overview",
        navStudentDashboard: "Overview",
        navOwnerDashboard: "Overview",
        navClasses: "Classes",
        navTakeAttendance: "Attendance",
        navCheckIn: "Check in",
        navStudents: "Students",
        navLeaveRequests: "Leave",
        navNotifications: "Alerts",
        navEnrollments: "Enroll",
        navAttendanceRecords: "Records"
    };
    const shortMobileLabelsKm = {
        navOverview: "ទូទៅ",
        navStudentDashboard: "ទូទៅ",
        navOwnerDashboard: "ទូទៅ",
        navClasses: "ថ្នាក់",
        navTakeAttendance: "វត្តមាន",
        navCheckIn: "វត្តមាន",
        navStudents: "សិស្ស",
        navLeaveRequests: "ច្បាប់",
        navNotifications: "ដំណឹង",
        navEnrollments: "ចុះឈ្មោះ",
        navAttendanceRecords: "កំណត់ត្រា"
    };

    function createLink([labelKey, page], { mobile = false } = {}) {
        const link = document.createElement("a");
        link.href = page === "#logout" ? "#" : `./${page}`;
        const labelText = translate(labelKey);
        link.title = labelText;
        if (mobile) {
            const isKm = localStorage.getItem("attendance_locale") === "km";
            const shortText = (isKm ? shortMobileLabelsKm[labelKey] : shortMobileLabels[labelKey]) || labelText;
            link.innerHTML = `${icon(labelKey)}<span class="mobile-nav-label"></span>`;
            link.querySelector(".mobile-nav-label").textContent = shortText;
        } else {
            link.innerHTML = `${icon(labelKey)}<span data-i18n="${labelKey}"></span>`;
            link.querySelector("[data-i18n]").textContent = labelText;
        }
        if (mobile && centerKeys.has(labelKey)) link.classList.add("mobile-nav-center");
        if (page === "#logout") {
            link.addEventListener("click", (event) => {
                event.preventDefault();
                logout();
            });
        }
        if (page === currentPage) link.setAttribute("aria-current", "page");
        return link;
    }

    sidebar.replaceChildren();
    const brand = document.createElement("a");
    brand.className = "brand sidebar-brand";
    brand.href = role === "owner"
        ? "./owner-dashboard.html"
        : role === "teacher"
            ? "./teacher-dashboard.html"
            : role === "student" || role === "user"
                ? "./user-dashboard.html"
                : "./dashboard.html";
    brand.innerHTML = '<span class="sidebar-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 5h14v14H5z"/><path d="m8 12 2.5 2.5L16 9"/></svg></span><span>Attendance Tracker</span>';
    sidebar.append(brand);

    const nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Main navigation");
    for (const [labelKey, page] of links) {
        if (labelKey === "navTakeAttendance") {
            nav.append(attendanceMenu(currentPage, currentHash));
            continue;
        }
        const link = document.createElement("a");
        link.href = page === "#logout" ? "#" : `./${page}`;
        const labelText = translate(labelKey);
        link.title = labelText;
        link.innerHTML = `${icon(labelKey)}<span data-i18n="${labelKey}"></span>`;
        link.querySelector("[data-i18n]").textContent = labelText;
        if (page === currentPage) link.setAttribute("aria-current", "page");
        nav.append(link);
    }
    sidebar.append(nav);

    const primaryOrder = role === "owner"
        ? ["navOwnerDashboard", "navClasses", "navAttendanceRecords", "navStudents"]
        : role === "student" || role === "user"
            ? ["navStudentDashboard", "navLeaveRequests", "navCheckIn", "navNotifications"]
            : ["navOverview", "navClasses", "navTakeAttendance", "navStudents"];
    const linkMap = new Map(links);
    const primaryItems = primaryOrder
        .filter((key) => linkMap.has(key))
        .map((key) => [key, linkMap.get(key)]);
    const overflowItems = links.filter(([labelKey]) => !primaryKeys.has(labelKey));
    if (role === "admin" || role === "teacher") {
        const idx = overflowItems.findIndex(([k]) => k === "navFaceData" || k === "navReports");
        const sessionEntry = ["navAttendanceSessionClass", "session-class.html"];
        if (idx >= 0) overflowItems.splice(idx, 0, sessionEntry);
        else overflowItems.unshift(sessionEntry);
    }
    overflowItems.push(["navProfile", "profile.html"]);

    const mobileNav = document.createElement("nav");
    mobileNav.className = "mobile-primary-nav";
    mobileNav.setAttribute("aria-label", "Primary mobile navigation");
    for (const item of primaryItems) mobileNav.append(createLink(item, { mobile: true }));

    const isKmLocale = localStorage.getItem("attendance_locale") === "km";
    const moreButton = document.createElement("button");
    moreButton.className = "mobile-more-button";
    moreButton.type = "button";
    moreButton.setAttribute("aria-label", "More navigation");
    moreButton.setAttribute("aria-expanded", "false");
    moreButton.innerHTML = `<svg class="sidebar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="19" r="1.5" fill="currentColor"/></svg><span class="mobile-nav-label">${isKmLocale ? "បន្ថែម" : "More"}</span>`;
    mobileNav.append(moreButton);
    sidebar.append(mobileNav);

    const overflowBackdrop = document.createElement("div");
    overflowBackdrop.className = "mobile-overflow-backdrop";
    overflowBackdrop.hidden = true;
    sidebar.append(overflowBackdrop);

    const overflowMenu = document.createElement("nav");
    overflowMenu.className = "mobile-overflow-menu";
    overflowMenu.setAttribute("aria-label", "More mobile navigation");
    overflowMenu.hidden = true;

    const sheetHandle = document.createElement("div");
    sheetHandle.className = "mobile-sheet-handle";
    sheetHandle.setAttribute("aria-hidden", "true");
    const sheetHeader = document.createElement("div");
    sheetHeader.className = "mobile-sheet-header";
    const sheetTitle = document.createElement("strong");
    sheetTitle.textContent = "More";
    const sheetClose = document.createElement("button");
    sheetClose.type = "button";
    sheetClose.className = "mobile-sheet-close";
    sheetClose.setAttribute("aria-label", "Close menu");
    sheetClose.textContent = "×";
    sheetHeader.append(sheetTitle, sheetClose);

    const sheetGrid = document.createElement("div");
    sheetGrid.className = "mobile-sheet-grid";
    for (const item of overflowItems) sheetGrid.append(createLink(item));

    const sheetLogout = document.createElement("button");
    sheetLogout.type = "button";
    sheetLogout.className = "mobile-sheet-logout";
    sheetLogout.innerHTML = `${icon("navLogout")}<span>Sign out</span>`;
    sheetLogout.addEventListener("click", async () => {
        sheetLogout.disabled = true;
        await logout();
    });

    const sheetLanguage = document.createElement("button");
    sheetLanguage.type = "button";
    sheetLanguage.className = "mobile-sheet-language";
    sheetLanguage.innerHTML = '<svg class="sidebar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><span>Change language</span>';
    sheetLanguage.addEventListener("click", () => {
        toggleLocale().catch((error) => console.error("Language change failed:", error));
    });

    overflowMenu.append(sheetHandle, sheetHeader, sheetGrid, sheetLanguage, sheetLogout);
    sidebar.append(overflowMenu);

    const setMoreSheet = (open) => {
        moreButton.setAttribute("aria-expanded", String(open));
        if (open) {
            overflowBackdrop.hidden = false;
            overflowMenu.hidden = false;
            requestAnimationFrame(() => {
                overflowBackdrop.classList.add("is-open");
                overflowMenu.classList.add("is-open");
            });
        } else {
            overflowBackdrop.classList.remove("is-open");
            overflowMenu.classList.remove("is-open");
            window.setTimeout(() => {
                if (!overflowMenu.classList.contains("is-open")) {
                    overflowBackdrop.hidden = true;
                    overflowMenu.hidden = true;
                }
            }, 260);
        }
    };

    moreButton.addEventListener("click", () => {
        const open = moreButton.getAttribute("aria-expanded") === "true";
        setMoreSheet(!open);
    });

    sheetClose.addEventListener("click", () => setMoreSheet(false));
    overflowBackdrop.addEventListener("click", () => setMoreSheet(false));

    overflowMenu.addEventListener("click", (event) => {
        const link = event.target.closest("a[href]");
        if (!link) return;
        setMoreSheet(false);
    });

    document.addEventListener("click", (event) => {
        if (!sidebar.contains(event.target) && moreButton.getAttribute("aria-expanded") === "true") {
            setMoreSheet(false);
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            if (moreButton.getAttribute("aria-expanded") === "true") setMoreSheet(false);
            document.body.classList.remove("tablet-nav-open");
        }
    });

    const footer = document.createElement("div");
    footer.className = "sidebar-footer";
    const accountRow = document.createElement("div");
    accountRow.className = "sidebar-account-row";
    const user = document.createElement("a");
    user.className = "sidebar-user sidebar-user-link";
    user.href = "./profile.html";
    user.setAttribute("aria-label", `Open profile for ${profile?.full_name || "your account"}`);
    if (currentPage === "profile.html") user.setAttribute("aria-current", "page");
    const avatar = document.createElement("span");
    avatar.className = "avatar avatar-small";
    const initials = document.createElement("span");
    initials.className = "sidebar-user-initial";
    initials.textContent = (profile?.full_name || profile?.email || "U").trim().charAt(0).toUpperCase();
    const avatarImage = document.createElement("img");
    avatarImage.className = "sidebar-user-avatar-image";
    avatarImage.alt = "";
    avatarImage.hidden = true;
    avatar.append(initials, avatarImage);
    const details = document.createElement("span");
    details.className = "sidebar-user-details";
    const name = document.createElement("strong");
    name.textContent = profile?.full_name || "School account";
    const roleLabel = document.createElement("small");
    roleLabel.textContent = role ? `${role.charAt(0).toUpperCase()}${role.slice(1)}` : "Account";
    details.append(name, roleLabel);
    user.append(avatar, details);

    const signOut = document.createElement("button");
    signOut.className = "sidebar-account-signout";
    signOut.type = "button";
    signOut.setAttribute("aria-label", "Sign out");
    signOut.title = "Sign out";
    signOut.innerHTML = `${icon("navLogout")}<span class="sidebar-sr-only">Sign out</span>`;
    signOut.addEventListener("click", async () => {
        signOut.disabled = true;
        await logout();
    });

    accountRow.append(user, signOut);
    footer.append(accountRow);
    sidebar.append(footer);
    loadSidebarAvatar(avatarImage, initials, profile?.avatar_url);
}

async function loadSidebarAvatar(image, initials, avatarUrl) {
    if (!avatarUrl) {
        if (sidebarAvatarObjectUrl) URL.revokeObjectURL(sidebarAvatarObjectUrl);
        sidebarAvatarObjectUrl = null;
        image.hidden = true;
        image.removeAttribute("src");
        initials.hidden = false;
        return;
    }

    try {
        const response = await apiRequest(avatarUrl, { responseType: "blob" });
        const nextObjectUrl = URL.createObjectURL(response.data);
        if (!image.isConnected) {
            URL.revokeObjectURL(nextObjectUrl);
            return;
        }
        if (sidebarAvatarObjectUrl) URL.revokeObjectURL(sidebarAvatarObjectUrl);
        sidebarAvatarObjectUrl = nextObjectUrl;
        image.onload = () => { initials.hidden = true; image.hidden = false; };
        image.onerror = () => { initials.hidden = false; image.hidden = true; };
        image.src = nextObjectUrl;
    } catch {
        initials.hidden = false;
        image.hidden = true;
    }
}
