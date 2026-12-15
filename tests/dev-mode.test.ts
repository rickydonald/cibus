import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

test("mock sessions require opt-in and a development or preview server", async (t) => {
    const original = process.env.npm_lifecycle_event;
    let dev = false;
    let enabled = true;
    const hooks = registerHooks({
        resolve(specifier, context, nextResolve) {
            if (specifier === "$app/env") {
                return { url: `data:text/javascript,export const dev=${dev}`, shortCircuit: true };
            }
            if (specifier === "$app/env/private") {
                return { url: `data:text/javascript,export const DEV_MODE="${enabled}"`, shortCircuit: true };
            }
            return nextResolve(specifier, context);
        },
    });
    t.after(() => {
        hooks.deregister();
        if (original === undefined) delete process.env.npm_lifecycle_event;
        else process.env.npm_lifecycle_event = original;
    });
    t.mock.method(console, "warn", () => {});
    async function mode() {
        const key = [dev, enabled, process.env.npm_lifecycle_event].join("-");
        return (await import(`../src/lib/server/dev.ts?${key}`)).DEV_MODE;
    }
    delete process.env.npm_lifecycle_event;
    assert.equal(await mode(), false);
    process.env.npm_lifecycle_event = "start";
    assert.equal(await mode(), false);
    process.env.npm_lifecycle_event = "preview";
    assert.equal(await mode(), true);
    enabled = false;
    assert.equal(await mode(), false);
    dev = true;
    process.env.npm_lifecycle_event = "dev";
    assert.equal(await mode(), false);
    enabled = true;
    assert.equal(await mode(), true);
});
