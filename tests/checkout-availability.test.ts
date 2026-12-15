import assert from "node:assert/strict";
import test from "node:test";
import { checkoutBalance, checkoutMessage, outletAvailability } from "../src/lib/checkout/availability.ts";
import { restoreCart } from "../src/lib/cart/items.ts";

test("checkout distinguishes all counters closed from a closed cart selection", () => {
    const { closedOutletIds, areAllStoresClosed } = outletAvailability([
        { id: "1", isClosed: true }, { id: 2, isClosed: false }, { id: 3, isClosed: true },
    ]);
    assert.equal(areAllStoresClosed, false);
    const tea = { outletid: 1, outletname: "Cafe" };
    const rice = { outletid: 3, outletname: "Kitchen" };
    assert.equal(checkoutMessage([{ ...tea, outletid: 2 }], closedOutletIds, false), "");
    assert.match(checkoutMessage([tea, tea], closedOutletIds, false), /Cafe is closed/);
    assert.match(checkoutMessage([tea, rice], closedOutletIds, false), /Some counters/);
    assert.equal(outletAvailability([]).areAllStoresClosed, true);
    assert.match(checkoutMessage([], closedOutletIds, true), /All food counters/);
});

test("checkout rounds the difference to paise and keeps unknown balances distinct", () => {
    assert.equal(checkoutBalance(20, null).balanceAfterOrder, null);
    assert.equal(checkoutBalance(0.1 + 0.2, 0.3).hasInsufficientBalance, false);
    assert.equal(checkoutBalance(110.15, 100).rechargeShortfall, 10.15);
    assert.equal(checkoutBalance(20, 100).balanceAfterOrder, 80);
});

test("cart restoration ignores invalid rows and keeps the latest entry for an ID", () => {
    const item = { id: 1, itemname: "Tea", amount: 20, qty: 1, available_qty: 2,
        outletid: 1, shopno: 1, outletname: "Cafe" };
    assert.deepEqual(restoreCart([null, { ...item, qty: 4 }, { ...item, outletid: 3 }, item]), [item]);
    assert.deepEqual(restoreCart({}), []);
});
