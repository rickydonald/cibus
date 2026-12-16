import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { clearPendingPayment, setPendingPayment } from "../src/lib/client/pending-payment.ts";
import { startWalletRecharge } from "../src/lib/client/payment-lock.ts";
import { pollPayment } from "../src/lib/client/payment-poller.ts";
import { watchUpiReturn } from "../src/lib/client/upi-app-links.ts";
import type { PaymentStatus } from "../src/lib/wallet/payment-status.ts";

function browser(t: TestContext) {
    const doc = Object.assign(new EventTarget(), { hidden: false });
    const values = new Map<string, string>();
    const win = Object.assign(new EventTarget(), { localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, raw: string) => values.set(key, raw),
        removeItem: (key: string) => values.delete(key),
    } });
    t.after(() => clearPendingPayment());
    const nav = { onLine: true };
    for (const [key, value] of Object.entries({ document: doc, window: win, navigator: nav })) {
        const previous = Object.getOwnPropertyDescriptor(global, key);
        Object.defineProperty(global, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(global, key, previous);
            else Reflect.deleteProperty(global, key);
        });
    }
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    function hide(hidden: boolean) {
        doc.hidden = hidden;
        doc.dispatchEvent(new Event("visibilitychange"));
    }
    return { hide, nav, win };
}

test("a UPI handoff triggers verification once on return without pageshow", (t) => {
    const { hide } = browser(t);
    let returns = 0;
    watchUpiReturn(() => returns++);
    hide(false);
    hide(true);
    assert.equal(returns, 0);
    hide(false);
    hide(true);
    hide(false);
    assert.equal(returns, 1);
});


async function flush() {
    for (let i = 0; i < 5; i++) await setImmediate();
}

type Reply = PaymentStatus | Error | null;

function statusChecks(replies: (n: number) => Reply) {
    const updates: { data: PaymentStatus; exhausted: boolean; error?: string }[] = [];
    let requests = 0;
    let signal: AbortSignal | undefined;
    const poller = pollPayment(async (s) => {
        signal = s;
        const reply = replies(++requests);
        await setImmediate();
        if (reply instanceof Error) throw reply;
        return reply && { ok: true as const, data: reply };
    }, (data, exhausted, error) => updates.push({ data, exhausted, error }));
    return { poller, updates, requests: () => requests, signal: () => signal };
}

test("settles on the second check", async (t) => {
    browser(t);
    const run = statusChecks((n) => ({ status: n === 1 ? "PENDING" : "SUCCESS" }));
    await flush();
    t.mock.timers.tick(3000);
    await flush();
    assert.equal(run.requests(), 2);
    assert.deepEqual(run.updates.at(-1), { data: { status: "SUCCESS" }, exhausted: false, error: undefined });
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(run.requests(), 2);
});

test("stops automatic checks after ten, then allows a manual check", async (t) => {
    browser(t);
    const run = statusChecks(() => ({ status: "PENDING" }));
    await flush();
    for (const delay of [3000, 5000, 8000, 12000, 15000, 18000, 20000, 20000, 20000]) {
        t.mock.timers.tick(delay);
        await flush();
    }
    assert.equal(run.requests(), 10);
    assert.equal(run.updates.at(-1)?.exhausted, true);
    assert.equal(run.updates.at(-2)?.exhausted, false);
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(run.requests(), 10);
    await run.poller.refresh();
    assert.equal(run.requests(), 11);
    run.poller.stop();
});

test("pauses while hidden and checks on return", async (t) => {
    const { hide } = browser(t);
    const run = statusChecks(() => ({ status: "PENDING" }));
    await flush();
    hide(true);
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(run.requests(), 1);
    hide(false);
    await flush();
    assert.equal(run.requests(), 2);
    run.poller.stop();
});

test("a network error stays pending with a message", async (t) => {
    browser(t);
    const run = statusChecks((n) => n === 1 ? new Error("offline") : { status: "PENDING" });
    await flush();
    assert.deepEqual(run.updates, [{ data: {}, exhausted: false, error: "Unable to verify payment right now." }]);
    t.mock.timers.tick(3000);
    await flush();
    assert.equal(run.requests(), 2);
    run.poller.stop();
});

test("a null result stops polling", async (t) => {
    browser(t);
    const run = statusChecks(() => null);
    await flush();
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(run.requests(), 1);
    assert.equal(run.updates.length, 0);
});

test("leaving ignores a late success", async (t) => {
    browser(t);
    const run = statusChecks(() => ({ status: "SUCCESS" }));
    run.poller.stop();
    await flush();
    assert.equal(run.updates.length, 0);
    assert.equal(run.signal()?.aborted, true);
});

function installWebLocks(nav: object) {
    let locked = false;
    Object.assign(nav, { locks: {
        async request(_name: string, _options: unknown, run: (lock: object | null) => Promise<boolean>) {
            if (locked) return run(null);
            locked = true;
            try { return await run({}); } finally { locked = false; }
        },
    } });
}

for (const locks of [false, true]) {
    test(`only one tab starts checkout with ${locks ? "Web Locks" : "legacy storage"}`, async (t) => {
        const { nav } = browser(t);
        if (locks) installWebLocks(nav);
        let submitted = 0;
        const submit = () => startWalletRecharge(async () => {
            submitted++;
            await setImmediate();
            setPendingPayment("first", "/view/wallet");
        });
        const first = submit();
        assert.equal(await submit(), false);
        assert.equal(await first, true);
        assert.equal(await submit(), false);
        assert.equal(submitted, 1);
        clearPendingPayment("first");
        assert.equal(await submit(), true);
    });
}
