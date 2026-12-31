const stages = [
    ["models", "Face models"],
    ["video", "Video playing"],
    ["detection", "Face detected"],
    ["liveness", "Liveness challenge"],
    ["descriptor", "Descriptor length"],
    ["payload", "JSON payload array"],
    ["session", "Open session"],
    ["roster", "Enrolled / face data"],
    ["request", "API request"],
    ["result", "Check-in result"]
];

export function createFaceDebug(panel) {
    const enabled = new URLSearchParams(window.location.search).get("debug") === "1";
    if (!panel) return { enabled, set() {} };
    panel.hidden = !enabled;
    if (!enabled) return { enabled, set() {} };

    const list = panel.querySelector("[data-face-debug-list]");
    for (const [key, label] of stages) {
        const row = document.createElement("li");
        row.className = "face-debug-line";
        row.dataset.faceDebugStage = key;
        row.dataset.state = "pending";
        row.textContent = `${label}: waiting`;
        list.append(row);
    }

    return {
        enabled,
        set(key, state, details = "") {
            const label = stages.find(([stage]) => stage === key)?.[1] || key;
            const stateName = state === true ? "ok" : state === false ? "error" : "pending";
            const marker = state === true ? "✓" : state === false ? "✗" : "…";
            const message = `${marker} ${label}${details ? `: ${details}` : ""}`;
            const row = list.querySelector(`[data-face-debug-stage="${key}"]`);
            if (row) {
                row.dataset.state = stateName;
                row.textContent = message;
            }
            console.log("[FACE]", { stage: key, state: stateName, details });
        }
    };
}
