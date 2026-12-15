import assert from "node:assert/strict";
import test from "node:test";
import { loadSearchMenus } from "../src/lib/client/search-menus.ts";

const outlets = [1, 2, 3].map(id => ({ id, shopNo: id, name: "Cafe", isClosed: false }));

test("search preserves successful and empty menus and retries only failed counters", async () => {
    const { items, failed } = await loadSearchMenus(outlets, async url => {
        if (url.endsWith("/1")) return Response.json([{ id: 15 }]);
        if (url.endsWith("/2")) return Response.json([]);
        return new Response(null, { status: 502 });
    });
    assert.deepEqual(items, [{ id: 15, shopno: 1 }]);
    assert.deepEqual(failed, [outlets[2]]);
    const retry = await loadSearchMenus(failed, async () => Response.json([{ id: 20 }]));
    assert.deepEqual(retry.items, [{ id: 20, shopno: 3 }]);
    assert.deepEqual(retry.failed, []);
});

test("search distinguishes all menus failing from no open counters", async () => {
    const request = async (url: string) => {
        if (url.endsWith("/1")) throw new Error("offline");
        return url.endsWith("/2") ? Response.json({}) : new Response("bad JSON");
    };
    assert.deepEqual(await loadSearchMenus(outlets, request), { items: [], failed: outlets });
    assert.deepEqual(await loadSearchMenus([], request), { items: [], failed: [] });
});
