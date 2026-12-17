import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setFoodcourtApiBaseUrl } from "./fixtures/app-env-private.ts";

// Supply SvelteKit's runtime environment module in this isolated Node test process.
const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === "$app/env/private") {
            return { url: new URL("./fixtures/app-env-private.ts", import.meta.url).href, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

test("API configuration is resolved at request time without crashing module imports", async (t) => {
    setFoodcourtApiBaseUrl(undefined);
    t.after(() => hooks.deregister());

    const { foodcourtApiRequest, officialApiUrl, FoodcourtApiError } =
        await import("../src/lib/server/foodcourt-api.ts");
    const fetchMock = t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{"ok":true}'));
    const unavailable = (error: unknown) => error instanceof FoodcourtApiError && error.status === 503;

    await assert.rejects(foodcourtApiRequest("/ajax/test.jsp"), unavailable);
    for (const value of ["", "  ", "not-a-url", "file:///tmp/api", "https://example.test/api?key=secret", "https://example.test/api#fragment", "https://user:secret@example.test/api"]) {
        setFoodcourtApiBaseUrl(value);
        assert.throws(() => officialApiUrl("/ajax/test.jsp"), unavailable);
    }
    assert.equal(fetchMock.mock.callCount(), 0);

    setFoodcourtApiBaseUrl(" https://example.test/foodcourtapi/// ");
    assert.equal(officialApiUrl("ajax/test.jsp"), "https://example.test/foodcourtapi/ajax/test.jsp");
    assert.equal(officialApiUrl("/"), "https://example.test/foodcourtapi/");
    const timeout = t.mock.method(AbortSignal, "timeout", () => new AbortController().signal);
    assert.deepEqual(await foodcourtApiRequest("/ajax/test.jsp"), { ok: true });
    await foodcourtApiRequest("/ajax/paymentStatus.jsp", { timeoutMs: 55_000 });
    assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0]), [15_000, 55_000]);
    assert.equal(fetchMock.mock.calls[0].arguments[0], "https://example.test/foodcourtapi/ajax/test.jsp");
});
