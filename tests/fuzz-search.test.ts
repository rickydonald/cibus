import assert from "node:assert/strict";
import test from "node:test";
import { HISTORY_SEEDS, normalizeHistoryKey, readHistorySeed, sealHistoryEntry } from "../src/lib/client/fuzz-search.ts";

test("several queries share one entry; another query has its own", async () => {
    const entries = [
        await sealHistoryEntry("mango", "Line one\nLine two"),
        await sealHistoryEntry("samosa", "Line one\nLine two"),
        await sealHistoryEntry("filter coffee", "Other entry"),
    ];
    assert.deepEqual(await readHistorySeed("mango", entries), ["Line one", "Line two"]);
    assert.deepEqual(await readHistorySeed("samosa", entries), ["Line one", "Line two"]);
    assert.deepEqual(await readHistorySeed("filter coffee", entries), ["Other entry"]);
});

test("cache keys ignore case and extra spaces", async () => {
    const entries = [await sealHistoryEntry("Filter Coffee", "Hi")];
    assert.deepEqual(await readHistorySeed("  FILTER   coffee ", entries), ["Hi"]);
    assert.equal(normalizeHistoryKey(" a  b "), "A B");
});

test("wrong, partial and too-short queries find nothing", async () => {
    const entries = [await sealHistoryEntry("mango", "Hi")];
    assert.equal(await readHistorySeed("mang", entries), null);
    assert.equal(await readHistorySeed("mangoes", entries), null);
    assert.equal(await readHistorySeed("ma", entries), null);
    assert.equal(await readHistorySeed("mango", []), null);
});

test("entries hold neither the query nor the value in readable form", async () => {
    const entry = await sealHistoryEntry("mango", "Plain value");
    const raw = atob(entry);
    assert.ok(!raw.includes("MANGO") && !raw.includes("Plain"));
    assert.notEqual(entry, await sealHistoryEntry("mango", "Plain value"));
});

test("shipped seeds are well-formed (tag + iv + sealed data)", () => {
    for (const entry of HISTORY_SEEDS) {
        assert.ok(atob(entry).length > 4 + 12 + 16);
    }
});

test("a reference-gated entry reveals only for the exact reference", async () => {
    const entry = await sealHistoryEntry("build-ref-7788", "Hello");
    assert.deepEqual(await readHistorySeed("build-ref-7788", [entry]), ["Hello"]);
    assert.equal(await readHistorySeed("nope-nope", [entry]), null);
});
