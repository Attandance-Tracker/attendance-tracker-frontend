import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const pagesRoot = join(frontendRoot, "pages");
const responsiveCss = readFileSync(join(frontendRoot, "css", "responsive-glass.css"), "utf8");
const pageShellJs = readFileSync(join(frontendRoot, "js", "core", "page.js"), "utf8");
const topbarJs = readFileSync(join(frontendRoot, "js", "components", "topbar.js"), "utf8");
const sidebarJs = readFileSync(join(frontendRoot, "js", "components", "sidebar.js"), "utf8");

test("every authenticated app page loads the shared responsive layer", () => {
    const appPages = readdirSync(pagesRoot)
        .filter((name) => name.endsWith(".html"))
        .map((name) => ({ name, html: readFileSync(join(pagesRoot, name), "utf8") }))
        .filter(({ html }) => html.includes('class="app-shell"'));

    assert.ok(appPages.length > 0);
    for (const { name, html } of appPages) {
        assert.match(html, /css\/responsive-glass\.css/, `${name} should include responsive-glass.css`);
    }
});

test("admin, teacher, and student routes all retain responsive coverage", () => {
    const rolePages = {
        admin: [
            "dashboard", "classes", "students", "users", "take-attendance", "face-scan",
            "reports", "leave-requests", "notifications", "audit-log", "settings",
            "session-class", "profile", "face-debug"
        ],
        teacher: [
            "teacher-dashboard", "classes", "students", "take-attendance", "face-scan",
            "reports", "leave-requests", "notifications", "session-class", "profile",
            "face-debug", "owner-enrollments"
        ],
        student: [
            "user-dashboard", "student-dashboard", "check-in", "leave-requests",
            "notifications", "profile"
        ]
    };

    for (const [role, pageNames] of Object.entries(rolePages)) {
        for (const pageName of pageNames) {
            const html = readFileSync(join(pagesRoot, `${pageName}.html`), "utf8");
            const modulePath = html.match(/<script type="module" src="\.\.\/js\/pages\/([^"]+)"/)?.[1];
            assert.ok(modulePath, `${pageName} should load its page module`);
            const module = readFileSync(join(frontendRoot, "js", "pages", modulePath), "utf8");
            const allowedRoles = module.match(/initPage\(\[([^\]]+)\]\)/)?.[1] || "";
            assert.match(allowedRoles, new RegExp(`["']${role}["']`), `${role} should be allowed on ${pageName}`);
            assert.match(html, /css\/responsive-glass\.css/, `${pageName} should use the responsive layer`);
        }
    }
});

test("shared responsive styles cover the desktop, tablet, and mobile breakpoints", () => {
    assert.match(responsiveCss, /@media\s*\(min-width:\s*768px\)\s*and\s*\(max-width:\s*1023px\)/);
    assert.match(responsiveCss, /@media\s*\(max-width:\s*767px\)/);
    assert.match(responsiveCss, /@media\s*\(min-width:\s*1024px\)/);
    assert.match(responsiveCss, /\.users-filters-row/);
});

test("mobile shell keeps app navigation, cards, and touch targets usable", () => {
    assert.match(responsiveCss, /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(responsiveCss, /env\(safe-area-inset-bottom/);
    assert.match(responsiveCss, /padding:\s*16px 14px calc\(84px/);
    assert.match(responsiveCss, /table:is\(\.data-table,\s*\.enrollment-table\) tbody tr/);
    assert.match(responsiveCss, /min-width:\s*44px/);
    assert.match(responsiveCss, /dialog\.modal/);
});

test("shared shell preserves search, locale, and mobile table labeling", () => {
    assert.match(topbarJs, /topbar-search-toggle/);
    assert.match(topbarJs, /target\.form\?\.requestSubmit\(\)/);
    assert.match(sidebarJs, /mobile-sheet-language/);
    assert.match(sidebarJs, /mobile-primary-nav/);
    assert.match(pageShellJs, /table\.data-table,\s*table\.enrollment-table/);
    assert.match(pageShellJs, /cell\.dataset\.label/);
});
