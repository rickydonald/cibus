import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  clearPendingPayment,
  getPendingPayment,
  setPendingPayment,
} from "../src/lib/client/pending-payment.ts";

const KEY = "eatright:pending-payment";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

function browser(t: TestContext) {
  const localStorage = memoryStorage();
  const original = Object.getOwnPropertyDescriptor(global, "window");
  Object.defineProperty(global, "window", { configurable: true, value: { localStorage } });
  t.after(() => {
    clearPendingPayment();
    if (original) Object.defineProperty(global, "window", original);
    else Reflect.deleteProperty(global, "window");
  });
  return localStorage;
}

test("saves, reads and clears a pending payment", (t) => {
  browser(t);
  setPendingPayment("ORD123", "/view/wallet");
  assert.equal(getPendingPayment()?.orderId, "ORD123");
  assert.equal(getPendingPayment()?.returnPath, "/view/wallet");
  // A callback for another order must not clear this one.
  clearPendingPayment("ORD999");
  assert.equal(getPendingPayment()?.orderId, "ORD123");
  clearPendingPayment("ORD123");
  assert.equal(getPendingPayment(), null);
});

test("expires after 30 minutes", (t) => {
  const storage = browser(t);
  storage.setItem(KEY, JSON.stringify({ orderId: "OLD", returnPath: "/view/wallet", startedAt: Date.now() - 30 * 60 * 1000 - 1 }));
  assert.equal(getPendingPayment(), null);
  assert.equal(storage.getItem(KEY), null);
});

test("reads records saved by the previous version", (t) => {
  const storage = browser(t);
  const startedAt = Date.now();
  storage.setItem(KEY, JSON.stringify({ orderId: "ORD1", returnPath: "/view/wallet", startedAt, attempts: 4 }));
  assert.deepEqual(getPendingPayment(), { orderId: "ORD1", returnPath: "/view/wallet", startedAt });
});

test("falls back to memory when storage throws", (t) => {
  const storage = browser(t);
  storage.setItem = () => { throw new Error("quota"); };
  setPendingPayment("ORD125", "/view/wallet");
  assert.equal(getPendingPayment()?.orderId, "ORD125");
  clearPendingPayment("ORD125");
  assert.equal(getPendingPayment(), null);
});

test("ignores a malformed record", (t) => {
  const storage = browser(t);
  storage.setItem(KEY, "{");
  assert.equal(getPendingPayment(), null);
});

test("keeps the payment in memory if accessing localStorage itself is denied", (t) => {
  browser(t);
  Object.defineProperty(window, "localStorage", {
    get() { throw new Error("Storage access denied"); },
  });
  const pending = setPendingPayment("ORD126", "/view/wallet");
  assert.deepEqual(getPendingPayment(), pending);
  clearPendingPayment("ORD126");
  assert.equal(getPendingPayment(), null);
});
