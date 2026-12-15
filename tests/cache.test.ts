import assert from "node:assert/strict";
import test from "node:test";
import { TtlCache, hashCacheKey } from "../src/lib/server/cache.ts";

test("uses a full SHA-256 digest for user-specific cache keys", () => {
    const first = hashCacheKey("token-one");
    const second = hashCacheKey("token-two");

    assert.equal(first.length, 43);
    assert.notEqual(first, second);
    assert.equal(first, hashCacheKey("token-one"));
});

test("evicts expired cache entries", () => {
    const originalNow = Date.now;
    let now = 1_000;
    Date.now = () => now;
    try {
        const cache = new TtlCache<string>(100);
        cache.set("expired", "value");
        now += 101;
        assert.equal(cache.get("expired"), undefined);
    } finally {
        Date.now = originalNow;
    }
});

test("bounds cache entries by evicting the oldest key", () => {
    const cache = new TtlCache<string>(10_000, 2);
    cache.set("first", "1");
    cache.set("second", "2");
    cache.set("third", "3");

    assert.equal(cache.get("first"), undefined);
    assert.equal(cache.get("second"), "2");
    assert.equal(cache.get("third"), "3");
});

test("invalidated loads cannot restore stale balances or erase a newer value", async () => {
    const cache = new TtlCache<number>(20_000);
    const old = Promise.withResolvers<number>();
    const pending = cache.getOrSet("balance", () => old.promise);
    cache.delete("balance");
    await cache.getOrSet("balance", async () => 80);
    old.resolve(100);
    assert.equal(await pending, 100);
    assert.equal(cache.get("balance"), 80);

    const failed = Promise.withResolvers<number>();
    const menu = cache.getOrSet("menu:1", () => failed.promise);
    cache.deletePrefix("menu:");
    cache.set("menu:1", 5);
    failed.reject(new Error("timeout"));
    await assert.rejects(menu, /timeout/);
    assert.equal(cache.get("menu:1"), 5);
});
