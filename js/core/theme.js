// Persist the selected light or dark color theme on this device.
const themeKey = "attendance_theme";

export function applyTheme(theme = localStorage.getItem(themeKey) || "light") {
    const safeTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = safeTheme;
    localStorage.setItem(themeKey, safeTheme);
    document.dispatchEvent(new CustomEvent("themechange", { detail: { theme: safeTheme } }));
}

export function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}

applyTheme();
