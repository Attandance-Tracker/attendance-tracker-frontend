// Render the shared page header and connect theme and language toggles.
import { getProfile, logout } from "../core/auth.js";
import { toggleTheme } from "../core/theme.js";
import { toggleLocale, translate } from "../core/i18n.js";
import { apiRequest } from "../core/api.js";

let notificationTimer = null;
let notificationLocaleHandler = null;
let notificationChangeHandler = null;

export function renderTopbar() {
    const topbar = document.getElementById("topbar");
    if (!topbar) return;
    const profile = getProfile();
    const heading = document.querySelector(".page-heading h1")?.textContent?.trim() || "Attendance Tracker";
    topbar.replaceChildren();
    const pageName = document.createElement("div");
    pageName.className = "topbar-page-name";
    pageName.textContent = heading;
    const actions = document.createElement("div");
    actions.className = "topbar-actions";
    const notificationLink = document.createElement("a");
    notificationLink.className = "button button-quiet topbar-notifications";
    notificationLink.href = "./notifications.html";
    notificationLink.setAttribute("aria-label", translate("navNotifications"));
    const notificationLabel = document.createElement("span");
    notificationLabel.textContent = translate("navNotifications");
    notificationLabel.dataset.i18n = "navNotifications";
    const notificationCount = document.createElement("span");
    notificationCount.className = "notification-count";
    notificationCount.id = "topbar-notification-count";
    notificationCount.hidden = true;
    notificationLink.append(notificationLabel, notificationCount);
    let unreadCount = 0;
    const updateNotificationLabel = () => {
        const label = translate("navNotifications");
        notificationLink.setAttribute("aria-label", unreadCount
            ? `${label}: ${unreadCount} ${translate("notificationsUnread").toLowerCase()}`
            : label);
    };
    const userLink = document.createElement("a");
    userLink.className = "topbar-user";
    userLink.href = "./profile.html";
    userLink.textContent = profile?.full_name || "Account";
    const themeButton = document.createElement("button");
    themeButton.className = "button button-quiet";
    themeButton.id = "theme-toggle";
    themeButton.type = "button";
    themeButton.textContent = "Theme";
    themeButton.dataset.i18n = "theme";
    const languageButton = document.createElement("button");
    languageButton.className = "button button-quiet";
    languageButton.id = "language-toggle";
    languageButton.type = "button";
    languageButton.textContent = "EN / KM";
    languageButton.dataset.i18n = "language";
    const signOutButton = document.createElement("button");
    signOutButton.className = "button button-secondary topbar-signout";
    signOutButton.type = "button";
    signOutButton.textContent = "Sign out";
    signOutButton.dataset.i18n = "signOut";
    signOutButton.addEventListener("click", () => logout());
    actions.append(userLink, notificationLink, themeButton, languageButton, signOutButton);
    topbar.append(pageName, actions);
    document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
    document.getElementById("language-toggle")?.addEventListener("click", () => {
        toggleLocale().catch((error) => console.error("Language change failed:", error));
    });
    if (notificationLocaleHandler) document.removeEventListener("localechange", notificationLocaleHandler);
    if (notificationChangeHandler) window.removeEventListener("notificationschanged", notificationChangeHandler);
    notificationLocaleHandler = updateNotificationLabel;
    document.addEventListener("localechange", notificationLocaleHandler);
    window.clearInterval(notificationTimer);
    const updateNotificationCount = async () => {
        try {
            const response = await apiRequest("/notifications?limit=1");
            unreadCount = response.data.unread_count || 0;
            const badge = document.getElementById("topbar-notification-count");
            if (!badge) return;
            badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
            badge.hidden = unreadCount === 0;
            updateNotificationLabel();
        } catch (error) {
            console.error("Unread notification count could not be refreshed:", error);
        }
    };
    notificationChangeHandler = updateNotificationCount;
    window.addEventListener("notificationschanged", notificationChangeHandler);
    updateNotificationCount();
    notificationTimer = window.setInterval(updateNotificationCount, 30_000);
    window.addEventListener("pagehide", () => window.clearInterval(notificationTimer), { once: true });
}
