// Read a JWT purpose for clearer scanner guidance only; the backend validates signatures.
export function readQrPurpose(token) {
    const payload = String(token || "").split(".")[1];
    if (!payload) return "";
    try {
        const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
        const json = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
        return JSON.parse(json)?.purpose || "";
    } catch {
        return "";
    }
}
