import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setFoodcourtApiBaseUrl } from "./fixtures/app-env-private.ts";

const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === "$app/env/private") {
            return { url: new URL("./fixtures/app-env-private.ts", import.meta.url).href, shortCircuit: true };
        }
        // Server modules import siblings without the .ts extension (Vite style).
        if (specifier.startsWith("./") && !/\.\w+$/.test(specifier)) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

test("menus are shared across users, and another user's 401 is retried on our own token", async (t) => {
    t.after(() => hooks.deregister());
    setFoodcourtApiBaseUrl("https://foodcourt.test/api");
    const { getMenuItems } = await import("../src/lib/server/eatright-data.ts");

    const tokens: string[] = [];
    t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
        const token = new Headers(init?.headers).get("authorization") ?? "";
        tokens.push(token);
        return token === "Bearer revoked"
            ? new Response('{"message":"Not logged in"}', { status: 401 })
            : new Response('[{"id":1}]');
    });

    // Two users at once, first one revoked: the second still gets the menu.
    const [revoked, ok] = await Promise.allSettled([
        getMenuItems({ accessToken: "revoked", outletId: 1, shopNo: 1 }),
        getMenuItems({ accessToken: "good", outletId: 1, shopNo: 1 }),
    ]);
    assert.equal(revoked.status, "rejected");
    assert.deepEqual(ok.status === "fulfilled" && ok.value, [{ id: 1 }]);

    // Now cached for everyone: a third user makes no backend call.
    const calls = tokens.length;
    assert.deepEqual(await getMenuItems({ accessToken: "other", outletId: 1, shopNo: 1 }), [{ id: 1 }]);
    assert.equal(tokens.length, calls);
});
