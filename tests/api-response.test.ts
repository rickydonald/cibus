import assert from "node:assert/strict";
import test from "node:test";
import { readApiResponse } from "../src/lib/client/api-response.ts";

test("API responses preserve success data, application errors and session codes", async () => {
    const data = { walletBalance: "200.00" };
    assert.deepEqual(await readApiResponse(Response.json(data), "fallback"), { ok: true, data });
    const failure = { error: "Expired", errorCode: "eatright_session_expired" };
    for (const status of [200, 401]) {
        assert.deepEqual(await readApiResponse(Response.json(failure, { status }), "fallback"),
            { ok: false, ...failure });
    }
});

test("API responses handle non-objects and gateway failures without exposing raw HTML", async () => {
    for (const body of ["null", "[]", "<html>"]) {
        assert.deepEqual(await readApiResponse(new Response(body), "failed", "invalid"),
            { ok: false, error: "invalid" });
    }
    const result = await readApiResponse(Response.json({ message: "Unavailable" }, { status: 502 }), "failed");
    assert.equal(!result.ok && result.error, "Unavailable");
});
