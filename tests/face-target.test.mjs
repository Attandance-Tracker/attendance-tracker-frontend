import test from "node:test";
import assert from "node:assert/strict";
import { selectPrimaryFace } from "../js/core/face-target.mjs";

function detection(x, y, width, height) {
    return { detection: { box: { x, y, width, height } } };
}

test("uses the large centered face and ignores smaller classroom background faces", () => {
    const foreground = detection(180, 70, 280, 310);
    const background = detection(265, 100, 85, 95);
    assert.deepEqual(selectPrimaryFace([background, foreground], 640, 480), [foreground]);
});

test("keeps similarly sized centered faces ambiguous", () => {
    const first = detection(80, 90, 230, 260);
    const second = detection(340, 90, 220, 250);
    assert.deepEqual(selectPrimaryFace([first, second], 640, 480), [first, second]);
});

test("ignores small or off-center detections", () => {
    const small = detection(290, 190, 50, 60);
    const offCenter = detection(5, 100, 150, 180);
    assert.deepEqual(selectPrimaryFace([small, offCenter], 640, 480), []);
});
