import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCheckInCode } from "../js/core/check-in-code.mjs";

test("normalizes the teacher's formatted code", () => {
    assert.equal(normalizeCheckInCode("2na-q37"), "2NAQ37");
});

test("accepts a six-character code without the display hyphen", () => {
    assert.equal(normalizeCheckInCode("ABC234"), "ABC234");
});

test("rejects incomplete or ambiguous characters", () => {
    assert.equal(normalizeCheckInCode("2NA-Q3"), null);
    assert.equal(normalizeCheckInCode("2NA-O37"), null);
});
