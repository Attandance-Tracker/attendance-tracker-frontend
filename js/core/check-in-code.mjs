const CHECK_IN_CODE = /^[A-HJ-NP-Z2-9]{6}$/;

export function normalizeCheckInCode(value) {
    const code = String(value ?? "").replace(/[\s-]/g, "").toUpperCase();
    return CHECK_IN_CODE.test(code) ? code : null;
}
