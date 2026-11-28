import assert from "node:assert/strict";
import test from "node:test";
import {
    catchPoints,
    comboMultiplier,
    fallTime,
    pickDrop,
    spawnGap,
} from "../src/lib/cibus-catch.ts";

test("pickDrop: rare gold, then chillies, then food", () => {
    assert.equal(pickDrop(() => 0.01, 0).kind, "gold");
    assert.equal(pickDrop(() => 0.1, 0).kind, "chilli");
    assert.equal(pickDrop(() => 0.5, 0).kind, "food");
    // The same roll becomes a chilli later in the run.
    assert.equal(pickDrop(() => 0.25, 0).kind, "food");
    assert.equal(pickDrop(() => 0.25, 60).kind, "chilli");
});

test("combo multiplier steps every 5 catches and caps at 5", () => {
    assert.equal(comboMultiplier(0), 1);
    assert.equal(comboMultiplier(4), 1);
    assert.equal(comboMultiplier(5), 2);
    assert.equal(comboMultiplier(100), 5);
});

test("catchPoints", () => {
    assert.equal(catchPoints("food", 1), 10);
    assert.equal(catchPoints("food", 10), 30);
    assert.equal(catchPoints("gold", 0), 50);
    assert.equal(catchPoints("chilli", 10), 0);
});

test("game speeds up within limits", () => {
    assert.equal(fallTime(0), 2.4);
    assert.ok(fallTime(20) < fallTime(0));
    assert.equal(fallTime(1000), 0.8);
    assert.ok(spawnGap(20) < spawnGap(0));
    assert.equal(spawnGap(1000), 320);
});

test("drops never bunch up: at any moment the next one is at least a third of the fall behind", () => {
    for (let t = 0; t <= 120; t += 5) {
        assert.ok(spawnGap(t) / 1000 / fallTime(t) >= 1 / 3, `too close at ${t}s`);
    }
});
