import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Exercise store operations without a browser or the Svelte compiler.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "$app/env") {
      return { url: "data:text/javascript,export const browser=false", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
globalThis.$state = (value) => value;
const { cart } = await import("../src/lib/store/cart.svelte.ts");
delete globalThis.$state;
hooks.deregister();

const tea = { id: 1, itemname: "Tea", amount: 20, available_qty: 8,
  outletid: 10, outletname: "Cafe", shopno: 1 };

test("decrement removes one unit while setting zero removes the line", () => {
  cart.clear();
  cart.add(tea);
  cart.setQuantity(1, 5);
  cart.remove(1);
  assert.equal(cart.totalItems, 4);
  cart.setQuantity(1, 0);
  assert.deepEqual(cart.items, []);
});

test("cart uses global item IDs and separates counters with identical names", () => {
  cart.clear();
  cart.add(tea);
  cart.add({ ...tea, outletid: 20, shopno: 2 });
  assert.equal(cart.items.length, 1);
  assert.equal(cart.getItem(1)?.qty, 2);
  cart.add({ ...tea, id: 2 });
  assert.equal(cart.groupedByOutlet.length, 2);
  cart.removeByOutlet(20);
  assert.deepEqual(cart.items.map(item => item.id), [2]);
});
