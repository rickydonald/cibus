import assert from "node:assert/strict";
import test from "node:test";
import {
  clearPendingPayment,
  getPendingPayment,
  recordPaymentAttempt,
  pendingPaymentChanged,
  setPendingPayment,
} from "../src/lib/client/pending-payment.ts";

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

test("persists and cancels a pending payment across page restores", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(global, "window");
  Object.defineProperty(global, "window", {
    configurable: true,
    value: {
      localStorage: memoryStorage(),
      sessionStorage: memoryStorage(),
    },
  });

  try {
    const pending = setPendingPayment("ORD123", "/view/wallet");
    assert.equal(pending?.orderId, "ORD123");
    assert.equal(getPendingPayment()?.orderId, "ORD123");
    assert.equal(getPendingPayment()?.attempts, 0);

    // Another order's callback must not mark this one.
    recordPaymentAttempt("ORD999", 1);
    assert.equal(getPendingPayment()?.attempts, 0);
    recordPaymentAttempt("ORD123", 1);
    assert.equal(getPendingPayment()?.attempts, 1);
    assert.equal(getPendingPayment()?.orderId, "ORD123");

    // Local storage can remain readable when the quota blocks updates.
    const write = window.localStorage.setItem;
    window.localStorage.setItem = () => { throw new Error("quota"); };
    recordPaymentAttempt("ORD123", 2);
    assert.equal(getPendingPayment()?.attempts, 2);
    window.sessionStorage.setItem = () => { throw new Error("quota"); };
    recordPaymentAttempt("ORD123", 3);
    assert.equal(getPendingPayment()?.orderId, "ORD123");
    assert.equal(getPendingPayment()?.attempts, 3);
    window.localStorage.setItem = write;

    // The other tab settles the shared order while this tab has a fallback copy.
    const key = window.localStorage.key(0)!;
    const oldValue = window.localStorage.getItem(key);
    window.localStorage.removeItem(key);
    assert.equal(pendingPaymentChanged({ key, oldValue, newValue: null } as StorageEvent, "ORD123"), true);
    assert.equal(getPendingPayment(), null);

    // A new order has its own retry budget.
    setPendingPayment("ORD124", "/view/wallet");
    assert.equal(getPendingPayment()?.attempts, 0);

    clearPendingPayment("ORD123");
    assert.equal(getPendingPayment()?.orderId, "ORD124");
    clearPendingPayment("ORD124");
    assert.equal(getPendingPayment(), null);

    window.localStorage.setItem = () => { throw new Error("quota"); };
    const memoryOnly = setPendingPayment("ORD125", "/view/wallet");
    assert.equal(memoryOnly.orderId, "ORD125");
    assert.equal(getPendingPayment()?.orderId, "ORD125");
    recordPaymentAttempt("ORD125", 1);
    assert.equal(getPendingPayment()?.attempts, 1);
    clearPendingPayment("ORD125");
    assert.equal(getPendingPayment(), null);
  } finally {
    if (originalWindow) Object.defineProperty(global, "window", originalWindow);
    else Reflect.deleteProperty(global, "window");
  }
});
