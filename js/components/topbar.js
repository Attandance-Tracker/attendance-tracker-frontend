// Render the shared page header and connect theme and language toggles.
import { toggleTheme } from "../core/theme.js";
import { toggleLocale, translate } from "../core/i18n.js";
import { getProfile } from "../core/auth.js";
import { apiRequest } from "../core/api.js";

let languageLocaleHandler = null;
let themeChangeHandler = null;
let topbarAvatarObjectUrl = null;
let topbarProfileListenerInstalled = false;

async function loadTopbarMobileAvatar(image, initial, avatarUrl) {
    if (!avatarUrl) {
        if (topbarAvatarObjectUrl) URL.revokeObjectURL(topbarAvatarObjectUrl);
        topbarAvatarObjectUrl = null;
        image.hidden = true;
        image.removeAttribute("src");
        initial.hidden = false;
        return;
    }
    try {
        const response = await apiRequest(avatarUrl, { responseType: "blob" });
        const nextUrl = URL.createObjectURL(response.data);
        if (!image.isConnected) {
            URL.revokeObjectURL(nextUrl);
            return;
        }
        if (topbarAvatarObjectUrl) URL.revokeObjectURL(topbarAvatarObjectUrl);
        topbarAvatarObjectUrl = nextUrl;
        image.onload = () => { initial.hidden = true; image.hidden = false; };
        image.onerror = () => { initial.hidden = false; image.hidden = true; };
        image.src = nextUrl;
    } catch {
        initial.hidden = false;
        image.hidden = true;
    }
}

function ensureBoxicons() {
    if (window.customElements?.get("box-icon") || document.querySelector('script[src*="boxicons@2.1.4"]')) return;
    const script = document.createElement("script");
    script.src = "https://unpkg.com/boxicons@2.1.4/dist/boxicons.js";
    script.async = true;
    document.head.append(script);
}

function createBoxIcon(name) {
    const icon = document.createElement("box-icon");
    icon.setAttribute("type", "solid");
    icon.setAttribute("name", name);
    icon.setAttribute("color", "currentColor");
    icon.setAttribute("size", "24px");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.classList.add("topbar-icon");
    return icon;
}

export function renderTopbar() {
    const topbar = document.getElementById("topbar");
    if (!topbar) return;
    ensureBoxicons();
    const heading = document.querySelector(".page-heading h1")?.textContent?.trim() || "Attendance Tracker";
    topbar.replaceChildren();
    const leftGroup = document.createElement("div");
    leftGroup.className = "topbar-left";

    const tabletMenuButton = document.createElement("button");
    tabletMenuButton.className = "button button-quiet topbar-tablet-menu";
    tabletMenuButton.type = "button";
    tabletMenuButton.setAttribute("aria-label", "Toggle navigation menu");
    tabletMenuButton.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    tabletMenuButton.addEventListener("click", () => {
        document.body.classList.toggle("tablet-nav-open");
    });

    const mobileBrand = document.createElement("a");
    mobileBrand.className = "topbar-mobile-brand";
    mobileBrand.href = "./dashboard.html";
    mobileBrand.setAttribute("aria-label", "Attendance Tracker");
    mobileBrand.innerHTML = '<span class="sidebar-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 5h14v14H5z"/><path d="m8 12 2.5 2.5L16 9"/></svg></span>';

    const pageName = document.createElement("div");
    pageName.className = "topbar-page-name";
    pageName.textContent = heading;
    leftGroup.append(tabletMenuButton, mobileBrand, pageName);

    const actions = document.createElement("div");
    actions.className = "topbar-actions";
    const pageSearch = document.querySelector(".page-content input[type='search']");
    const searchButton = document.createElement("button");
    searchButton.className = "button button-quiet topbar-icon-button topbar-search-toggle";
    searchButton.type = "button";
    searchButton.setAttribute("aria-label", "Search this page");
    searchButton.setAttribute("aria-expanded", "false");
    searchButton.disabled = !pageSearch;
    searchButton.title = pageSearch ? "Search this page" : "Search is unavailable on this page";
    searchButton.innerHTML = '<svg class="topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

    const searchForm = document.createElement("form");
    searchForm.className = "topbar-search-form";
    searchForm.hidden = true;
    const searchInput = document.createElement("input");
    searchInput.className = "topbar-search-input";
    searchInput.type = "search";
    searchInput.placeholder = "Search this page";
    searchInput.setAttribute("aria-label", "Search this page");
    searchForm.append(searchInput);
    searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const target = document.querySelector(".page-content input[type='search']");
        if (!target) {
            searchButton.disabled = true;
            searchButton.title = "Search is unavailable on this page";
            searchForm.hidden = true;
            searchButton.setAttribute("aria-expanded", "false");
            return;
        }
        target.value = searchInput.value;
        target.form?.requestSubmit();
        if (!target.form) target.dispatchEvent(new Event("input", { bubbles: true }));
    });
    searchButton.addEventListener("click", () => {
        const open = searchButton.getAttribute("aria-expanded") !== "true";
        searchButton.setAttribute("aria-expanded", String(open));
        searchForm.hidden = !open;
        if (open) searchInput.focus();
    });

    const notificationLink = document.createElement("a");
    notificationLink.className = "button button-quiet topbar-notifications topbar-icon-button";
    notificationLink.href = "./notifications.html";
    notificationLink.setAttribute("aria-label", translate("navNotifications"));
    notificationLink.title = translate("navNotifications");
    notificationLink.append(createBoxIcon("bell"));
    const notificationBadge = document.createElement("span");
    notificationBadge.className = "topbar-notification-badge";
    notificationBadge.hidden = true;
    notificationBadge.setAttribute("aria-hidden", "true");
    notificationLink.append(notificationBadge);
    const themeButton = document.createElement("button");
    themeButton.className = "button button-quiet topbar-icon-button";
    themeButton.id = "theme-toggle";
    themeButton.type = "button";
    themeButton.setAttribute("aria-label", "Theme");
    themeButton.title = "Theme";
    const themeIcon = createBoxIcon(document.documentElement.dataset.theme === "dark" ? "moon" : "sun");
    themeButton.append(themeIcon);
    const languageButton = document.createElement("button");
    languageButton.className = "button button-quiet topbar-icon-button topbar-language";
    languageButton.id = "language-toggle";
    languageButton.type = "button";
    languageButton.setAttribute("aria-label", "EN / KH");
    languageButton.title = "EN / KH";
    const languageLabel = document.createElement("span");
    languageLabel.className = "topbar-language-label";
    languageButton.append(languageLabel);
    const profile = getProfile();
    const mobileProfileLink = document.createElement("a");
    mobileProfileLink.className = "topbar-mobile-avatar";
    mobileProfileLink.href = "./profile.html";
    mobileProfileLink.setAttribute("aria-label", profile?.full_name || "Profile");
    const avatarInitial = document.createElement("span");
    avatarInitial.className = "topbar-mobile-avatar-initial";
    avatarInitial.textContent = (profile?.full_name || profile?.email || "U").trim().charAt(0).toUpperCase();
    const avatarImg = document.createElement("img");
    avatarImg.className = "topbar-mobile-avatar-img";
    avatarImg.alt = "";
    avatarImg.hidden = true;
    mobileProfileLink.append(avatarInitial, avatarImg);
    loadTopbarMobileAvatar(avatarImg, avatarInitial, profile?.avatar_url);

    if (!topbarProfileListenerInstalled) {
        window.addEventListener("attendance:profileupdated", () => {
            const p = getProfile();
            const img = document.querySelector(".topbar-mobile-avatar-img");
            const init = document.querySelector(".topbar-mobile-avatar-initial");
            if (img && init) {
                init.textContent = (p?.full_name || p?.email || "U").trim().charAt(0).toUpperCase();
                loadTopbarMobileAvatar(img, init, p?.avatar_url);
            }
        });
        topbarProfileListenerInstalled = true;
    }

    actions.append(searchButton, notificationLink, themeButton, languageButton, mobileProfileLink);
    topbar.append(leftGroup, actions);
    topbar.append(searchForm);
    const updateLanguageLabel = (locale = localStorage.getItem("attendance_locale") || "en") => {
        languageLabel.textContent = locale === "km" ? "Kh" : "Eng";
    };
    updateLanguageLabel();
    document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
    if (themeChangeHandler) document.removeEventListener("themechange", themeChangeHandler);
    themeChangeHandler = (event) => {
        themeIcon.setAttribute("name", event.detail?.theme === "dark" ? "moon" : "sun");
    };
    document.addEventListener("themechange", themeChangeHandler);
    document.getElementById("language-toggle")?.addEventListener("click", () => {
        toggleLocale().catch((error) => console.error("Language change failed:", error));
    });
    if (languageLocaleHandler) document.removeEventListener("localechange", languageLocaleHandler);
    languageLocaleHandler = (event) => updateLanguageLabel(event.detail?.locale);
    document.addEventListener("localechange", languageLocaleHandler);
}
