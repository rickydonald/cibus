import assert from "node:assert/strict";
import test from "node:test";
import { hasDuplicateItemIds, validateCart } from "../src/lib/checkout/validation.ts";

test("rejects duplicate item IDs even when other cart fields differ", () => {
  assert.equal(hasDuplicateItemIds([{ id: 12 }, { id: 99 }, { id: 12 }]), true);
});

test("accepts a cart containing unique item IDs", () => {
  assert.equal(hasDuplicateItemIds([{ id: 12 }, { id: 99 }, { id: 41 }]), false);
});

test("checkout validates entries before checking global item IDs", () => {
  const item = { id: 1, outletid: 2, shopno: 3, qty: 1, available_qty: 4,
    amount: 20, itemname: "Tea", outletname: "Cafe" };
  assert.deepEqual(validateCart([item]).cart, [item]);
  for (const invalid of [null, false, "tea", {}, { ...item, qty: 5 }]) {
    assert.equal(validateCart([item, invalid]).error, "Cart contains invalid items");
  }
  assert.equal(validateCart([item, { ...item, outletid: 3 }]).error, "Cart contains duplicate items");
});
