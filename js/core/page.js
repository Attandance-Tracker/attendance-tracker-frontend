// Initialize shared shell elements and page access checks.
import { requireRole } from "./auth.js";
import { ensureLocale } from "./i18n.js";
import { renderSidebar } from "../components/sidebar.js";
import { renderTopbar } from "../components/topbar.js";

const SPA_NAVIGATION_KEY = Symbol.for("attendance-tracker.spa-navigation");
const SPA_LOADING_KEY = Symbol.for("attendance-tracker.spa-loading");
const SPA_TABLE_OBSERVER_KEY = Symbol.for("attendance-tracker.mobile-table-observer");
const SPA_PAGE_CLEANUP_EVENT = "attendance:pagewillchange";

function syncMobileTableLabels(root = document) {
    root.querySelectorAll("table.data-table, table.enrollment-table").forEach((table) => {
        const headers = Array.from(table.querySelectorAll("thead th")).map((th) => th.textContent.trim());
        if (!headers.length) return;
        table.querySelectorAll("tbody tr").forEach((row) => {
            const cells = Array.from(row.children).filter((el) => el.tagName === "TD");
            if (cells.length <= 1) return;
            cells.forEach((cell, index) => {
                if (headers[index]) cell.dataset.label = headers[index];
                if (cell.querySelector("button, a.button")) cell.dataset.actions = "true";
                else delete cell.dataset.actions;
            });
        });
    });
}

function installMobileTableObserver() {
    syncMobileTableLabels(document);
    if (window[SPA_TABLE_OBSERVER_KEY]) return;
    const observer = new MutationObserver(() => syncMobileTableLabels(document));
    observer.observe(document.body, { childList: true, subtree: true });
    window[SPA_TABLE_OBSERVER_KEY] = observer;
}

function resolveUrl(value, baseUrl) {
    return new URL(value, baseUrl).href;
}

function existingScript(src) {
    return Array.from(document.querySelectorAll("script[src]")).some((script) => {
        return resolveUrl(script.getAttribute("src"), document.baseURI) === src;
    });
}

function loadScript(src) {
    if (existingScript(src)) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Failed to load ${src}`));
        document.head.append(script);
    });
}

function ensurePageAssets(targetDocument, targetUrl) {
    const promises = [];

    targetDocument.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
        const href = resolveUrl(link.getAttribute("href"), targetUrl);
        const alreadyLoaded = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some((style) => {
            return resolveUrl(style.getAttribute("href"), document.baseURI) === href;
        });
        if (alreadyLoaded) return;

        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = href;
        style.dataset.spaAsset = "true";
        if (link.media) style.media = link.media;
        document.head.append(style);
    });

    targetDocument.querySelectorAll("script[src]:not([type='module'])").forEach((script) => {
        const src = resolveUrl(script.getAttribute("src"), targetUrl);
        promises.push(loadScript(src));
    });

    return Promise.all(promises);
}

function replacePageExtras(targetDocument) {
    document.querySelectorAll("body > dialog, body > #toast-region").forEach((element) => element.remove());

    targetDocument.body.querySelectorAll(":scope > dialog, :scope > #toast-region").forEach((element) => {
        document.body.append(document.importNode(element, true));
    });
}

async function navigateWithoutReload(url, { push = true, force = false } = {}) {
    if (window[SPA_LOADING_KEY] && !force) return;
    window[SPA_LOADING_KEY] = true;

    try {
        const targetUrl = typeof url === "string" ? new URL(url, window.location.href) : url;
        const response = await fetch(targetUrl.href, { credentials: "same-origin" });
        if (!response.ok) {
            window.location.assign(targetUrl.href);
            return;
        }

        const html = await response.text();
        const targetDocument = new DOMParser().parseFromString(html, "text/html");
        const targetApp = targetDocument.querySelector(".app-shell");
        const targetContent = targetApp?.querySelector(".page-content");
        const currentContent = document.querySelector(".app-main .page-content");
        if (!targetContent || !currentContent) {
            window.location.assign(targetUrl.href);
            return;
        }

        await ensurePageAssets(targetDocument, targetUrl.href);

        window.dispatchEvent(new Event(SPA_PAGE_CLEANUP_EVENT));
        currentContent.classList.add("spa-page-leaving");
        await new Promise((resolve) => window.setTimeout(resolve, 120));
        currentContent.innerHTML = targetContent.innerHTML;
        currentContent.className = targetContent.className;
        currentContent.classList.add("spa-page-entering");
        replacePageExtras(targetDocument);
        document.title = targetDocument.title;
        document.body.dataset.spaPage = targetUrl.pathname.split("/").pop()?.replace(/\.html$/, "") || "";
        if (push) window.history.pushState({}, "", targetUrl.href);
        window.scrollTo(0, 0);
        window.setTimeout(() => currentContent.classList.remove("spa-page-entering"), 30);

        const moduleScript = targetDocument.querySelector("script[type='module'][src]");
        if (moduleScript) {
            const moduleUrl = new URL(moduleScript.getAttribute("src"), targetUrl.href);
            moduleUrl.searchParams.set("spa", String(Date.now()));
            await import(moduleUrl.href);
        }
        if (targetUrl.hash) {
            const targetId = decodeURIComponent(targetUrl.hash.slice(1));
            document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    } catch (error) {
        console.error("SPA navigation failed:", error);
        window.location.assign(typeof url === "string" ? url : url.href);
    } finally {
        window[SPA_LOADING_KEY] = false;
    }
}

function installSpaNavigation() {
    if (window[SPA_NAVIGATION_KEY]) return;
    window[SPA_NAVIGATION_KEY] = true;

    window.addEventListener("click", (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = event.target instanceof Element ? event.target : null;
        const link = target?.closest("a[href]");
        if (!link || link.target || link.hasAttribute("download")) return;

        const url = new URL(link.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (!url.pathname.toLowerCase().endsWith(".html")) return;
        if (url.href === window.location.href) {
            event.preventDefault();
            return;
        }

        event.preventDefault();
        navigateWithoutReload(url).catch(() => window.location.assign(url));
    });

    window.addEventListener("popstate", () => {
        navigateWithoutReload(window.location.href, { push: false, force: true }).catch(() => window.location.reload());
    });
}

export function initPage(allowedRoles = []) {
    if (!requireRole(allowedRoles)) return false;
    document.body.dataset.spaPage = window.location.pathname.split("/").pop()?.replace(/\.html$/, "") || "";
    installSpaNavigation();
    installMobileTableObserver();
    document.body.classList.remove("tablet-nav-open");
    renderSidebar();
    renderTopbar();
    ensureLocale().catch((error) => console.error("Language setup failed:", error));
    if ("serviceWorker" in navigator) {
        const serviceWorkerUrl = new URL("../../sw.js", import.meta.url);
        navigator.serviceWorker.register(serviceWorkerUrl).catch((error) => {
            console.error("Service worker registration failed:", error);
        });
    }
    return true;
}
