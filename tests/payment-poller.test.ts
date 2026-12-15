import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { clearPendingPayment, getPendingPayment, recordPaymentAttempt, rememberCallbackOrder, setPendingPayment } from "../src/lib/client/pending-payment.ts";
import { startWalletRecharge } from "../src/lib/client/payment-lock.ts";
import { pollPayment } from "../src/lib/client/payment-poller.ts";
import { watchUpiReturn } from "../src/lib/client/upi-app-links.ts";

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

test("manual checks share the active request and leaving ignores late success", async (t) => {
    browser(t);
    let requests = 0;
    let updates = 0;
    let signal: AbortSignal | undefined;
    const poller = pollPayment("A", async (s) => {
        requests++;
        signal = s;
        await setImmediate();
        return { ok: true, data: { status: "SUCCESS" } };
    }, () => updates++);
    const checking = poller.refresh();
    poller.stop();
    await checking;
    assert.equal(signal?.aborted, true);
    t.mock.timers.tick(60000);
    assert.equal(requests, 1);
    assert.equal(updates, 0);
});

test("offline and hidden checks pause, back off, then leave manual verification available", async (t) => {
    const { hide, nav, win } = browser(t);
    nav.onLine = false;
    let requests = 0;
    const updates: [string | undefined, boolean][] = [];
    const poller = pollPayment("A", async () => {
        requests++;
        if (requests === 1) throw new TypeError("network");
        return { ok: true, data: { status: requests > 10 ? "SUCCESS" : "PENDING" } };
    }, (data, done) => updates.push([data.status, done]));
    assert.equal(requests, 0);
    nav.onLine = true;
    win.dispatchEvent(new Event("online"));
    await setImmediate();
    assert.deepEqual(updates, [[undefined, false]]);
    hide(true);
    t.mock.timers.tick(30000);
    assert.equal(requests, 1);
    hide(false);
    await setImmediate();
    assert.equal(requests, 2);
    t.mock.timers.tick(4999);
    assert.equal(requests, 2);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(requests, 3);
    for (let i = 0; i < 12; i++) {
        t.mock.timers.tick(30000);
        await setImmediate();
    }
    win.dispatchEvent(new Event("online"));
    assert.equal(requests, 10);
    assert.deepEqual(updates[9], ["PENDING", true]);
    await poller.refresh();
    await poller.refresh();
    assert.equal(requests, 11);
    assert.equal(updates[10][0], "SUCCESS");
});

test("callback and wallet share an order's retry limit, with busy feedback on manual checks", async (t) => {
    const { nav } = browser(t);
    setPendingPayment("A", "/view/wallet");
    let calls = 0;
    let exhausted = false;
    let busy = false;
    const mount = () => pollPayment("A", async () => {
        calls++;
        return { ok: true, data: { status: "PENDING" } };
    }, (_, done) => exhausted = done, (active) => busy = active);
    const callback = mount();
    await setImmediate();
    callback.stop();
    const wallet = mount();
    assert.equal(calls, 1);
    for (let i = 0; i < 10; i++) {
        t.mock.timers.tick(30000);
        await setImmediate();
    }
    wallet.stop();
    const restored = mount();
    t.mock.timers.tick(60000);
    assert.equal(exhausted, true);
    assert.equal(calls, 10);
    nav.onLine = false;
    await restored.refresh();
    assert.equal(calls, 10);
    nav.onLine = true;
    const checking = restored.refresh();
    assert.equal(busy, true);
    await checking;
    assert.equal(busy, false);
    assert.equal(calls, 11);
    restored.stop();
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
    test(`concurrent pollers share ten attempts with ${locks ? "Web Locks" : "legacy storage"}`, async (t) => {
        const { nav } = browser(t);
        if (locks) installWebLocks(nav);
        setPendingPayment("A", "/view/wallet");
        let calls = 0;
        const start = () => pollPayment("A", async () => {
            calls++;
            await setImmediate();
            return { ok: true, data: { status: "PENDING" } };
        }, () => {});
        const first = start();
        const second = start();
        await setImmediate();
        for (let i = 0; i < 22; i++) {
            t.mock.timers.tick(30000);
            await setImmediate();
        }
        first.stop();
        second.stop();
        assert.equal(calls, 10);
        assert.equal(getPendingPayment()?.attempts, 10);
    });
}

test("aborting the tenth check leaves one automatic check after navigation", async (t) => {
    browser(t);
    setPendingPayment("A", "/view/wallet");
    recordPaymentAttempt("A", 9);
    let calls = 0;
    const start = () => pollPayment("A", async () => {
        calls++;
        await setImmediate();
        return { ok: true, data: { status: "PENDING" } };
    }, () => {});
    const first = start();
    t.mock.timers.tick(20000);
    first.stop();
    await setImmediate();
    assert.equal(getPendingPayment()?.attempts, 9);
    const restored = start();
    t.mock.timers.tick(20000);
    await setImmediate();
    assert.equal(calls, 2);
    assert.equal(getPendingPayment()?.attempts, 10);
    restored.stop();
});

test("a verified pending callback recovers an order after a storage-blocked redirect", async (t) => {
    const { win, nav } = browser(t);
    Object.assign(nav, { locks: { request: async () => { throw new Error("access denied"); } } });
    win.localStorage.setItem = () => { throw new Error("quota"); };
    let calls = 0;
    const callback = pollPayment("A", async () => {
        if (++calls === 1) throw new TypeError("reconnecting");
        return { ok: true, data: { status: "PENDING" } };
    }, () => {});
    await setImmediate();
    assert.equal(getPendingPayment(), null);
    t.mock.timers.tick(3000);
    await setImmediate();
    callback.stop();
    assert.equal(getPendingPayment()?.orderId, "A");
    assert.equal(getPendingPayment()?.attempts, 2);
});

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

test("an offline callback carries its order into the wallet without trusting or persisting it", async (t) => {
    const { nav, win } = browser(t);
    nav.onLine = false;
    win.localStorage.setItem = () => { throw new Error("storage unavailable"); };
    rememberCallbackOrder("offline");
    const request = async () => ({ ok: true as const, data: { status: "PENDING" } });
    const callback = pollPayment("offline", request, () => {});
    callback.stop();
    const order = getPendingPayment();
    assert.equal(order?.orderId, "offline");
    assert.equal(order?.unverified, true);
    const wallet = pollPayment(order!.orderId, request, () => {});
    nav.onLine = true;
    win.dispatchEvent(new Event("online"));
    await setImmediate();
    assert.equal(getPendingPayment()?.attempts, 1);
    assert.equal(getPendingPayment()?.unverified, undefined);
    rememberCallbackOrder("stale");
    assert.equal(getPendingPayment()?.orderId, "offline");
    wallet.stop();
});

test("a manual check fetches fresh status even when another tab advanced the retry count", async (t) => {
    browser(t);
    setPendingPayment("A", "/view/wallet");
    let calls = 0;
    let status: string | undefined;
    const poller = pollPayment("A", async () => ({
        ok: true, data: { status: ++calls === 1 ? "PENDING" : "SUCCESS" },
    }), (data) => status = data.status);
    await setImmediate();
    recordPaymentAttempt("A", 2);
    await poller.refresh();
    assert.equal(calls, 2);
    assert.equal(status, "SUCCESS");
    poller.stop();
});
