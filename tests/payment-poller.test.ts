import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { clearPendingPayment, setPendingPayment } from "../src/lib/client/pending-payment.ts";
import { startWalletRecharge } from "../src/lib/client/payment-lock.ts";
import { PAYMENT_RETRY_DELAYS_MS, pollPayment, pollUpiHandoff } from "../src/lib/client/payment-poller.ts";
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

test("UPI handoff sends exhausted checks to manual verification exactly once", async (t) => {
    browser(t);
    const redirects: boolean[] = [];
    const handoff = pollUpiHandoff(async () => ({ ok: true, data: { status: "PENDING" } }),
        manual => redirects.push(manual));
    await flush();
    for (const delay of PAYMENT_RETRY_DELAYS_MS) {
        assert.deepEqual(redirects, []);
        t.mock.timers.tick(delay);
        await flush();
    }
    t.mock.timers.tick(60000);
    await flush();
    assert.deepEqual(redirects, [true]);
    handoff.stop();
});

test("UPI handoff sends settled payments to normal verification immediately", async (t) => {
    browser(t);
    const redirects: boolean[] = [];
    pollUpiHandoff(async () => ({ ok: true, data: { status: "SUCCESS" } }),
        manual => redirects.push(manual));
    await flush();
    assert.deepEqual(redirects, [false]);
});

test("a stalled check times out, retries with a fresh signal and ignores late responses", async (t) => {
    browser(t);
    const late = Promise.withResolvers<{ ok: true; data: PaymentStatus }>();
    const signals: AbortSignal[] = [];
    const updates: string[] = [];
    pollPayment(async signal => {
        signals.push(signal!);
        return signals.length === 1 ? late.promise : { ok: true, data: { status: "SUCCESS" } };
    }, (data, _, error) => updates.push(error ?? data.status!));
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(signals[0].aborted, true);
    assert.deepEqual(updates, ["The payment check timed out."]);
    t.mock.timers.tick(3000);
    await flush();
    assert.equal(signals.length, 2);
    assert.equal(signals[1].aborted, false);
    late.resolve({ ok: true, data: { status: "FAILURE" } });
    await flush();
    assert.deepEqual(updates, ["The payment check timed out.", "SUCCESS"]);
});

test("returning from a UPI app replaces an interrupted check once across resume events", async (t) => {
    const { hide, win } = browser(t);
    const signals: AbortSignal[] = [];
    const poller = pollPayment(signal => {
        signals.push(signal!);
        return new Promise(() => {});
    }, () => assert.fail("unresolved check should never settle"));
    hide(true);
    t.mock.timers.tick(2000);
    hide(false);
    win.dispatchEvent(new Event("pageshow"));
    win.dispatchEvent(new Event("focus"));
    assert.equal(signals.length, 2);
    assert.equal(signals[0].aborted, true);
    assert.equal(signals[1].aborted, false);
    poller.stop();
    t.mock.timers.tick(120000);
    win.dispatchEvent(new Event("focus"));
    assert.equal(signals.length, 2);
});

test("a slow request can be retried manually even without AbortController", async (t) => {
    browser(t);
    const original = global.AbortController;
    t.after(() => { global.AbortController = original; });
    Reflect.deleteProperty(global, "AbortController");
    let calls = 0;
    const poller = pollPayment(() => {
        calls++;
        return new Promise(() => {});
    }, () => assert.fail());
    poller.refresh();
    assert.equal(calls, 1);
    t.mock.timers.tick(10_000);
    poller.refresh();
    assert.equal(calls, 2);
    poller.stop();
});
