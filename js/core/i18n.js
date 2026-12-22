// Load the small English/Khmer dictionary and translate tagged page text.
const localeKey = "attendance_locale";
let messages = {};

export async function setLocale(locale) {
    const safeLocale = locale === "km" ? "km" : "en";
    const dictionaryUrl = new URL(`../../locales/${safeLocale}.json`, import.meta.url);
    const response = await fetch(dictionaryUrl);
    if (!response.ok) throw new Error(`Could not load the ${safeLocale} language file.`);
    messages = await response.json();
    localStorage.setItem(localeKey, safeLocale);
    document.documentElement.lang = safeLocale;
    document.querySelectorAll("[data-i18n]").forEach((element) => {
        const text = messages[element.dataset.i18n];
        if (typeof text === "string") element.textContent = text;
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
        const text = messages[element.dataset.i18nPlaceholder];
        if (typeof text === "string") element.setAttribute("placeholder", text);
    });
    document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
        const text = messages[element.dataset.i18nAriaLabel];
        if (typeof text === "string") element.setAttribute("aria-label", text);
    });
    document.dispatchEvent(new CustomEvent("localechange", { detail: { locale: safeLocale } }));
    const pageTitle = document.querySelector(".page-heading h1")?.textContent?.trim();
    const topbarTitle = document.querySelector(".topbar-page-name");
    if (pageTitle && topbarTitle) topbarTitle.textContent = pageTitle;
    return safeLocale;
}

export async function toggleLocale() {
    const current = localStorage.getItem(localeKey) || "en";
    return setLocale(current === "en" ? "km" : "en");
}

export function translate(key) {
    return messages[key] || key;
}

setLocale(localStorage.getItem(localeKey) || "en").catch((error) => {
    console.error("Language setup failed:", error);
});
