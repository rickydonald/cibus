import { browser } from "$app/env";
import { availableItemQuantity } from "#lib/cart-quantity.ts";

export type CartItem = {
  id: number;
  itemname: string;
  amount: number;
  qty: number;
  outletid: number;
  outletname: string;
  shopno: number;
  available_qty: number;
};

const LEGACY_CART_STORAGE_KEY = "kairos:eatright:cart";
const LEGACY_PENDING_CHECKOUT_KEY = "eatright:pending_checkout_recharge";
const CART_STORAGE_PREFIX = "kairos:eatright:cart:";

function isCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== "object") return false;

  const item = value as Record<string, unknown>;

  return (
    typeof item.id === "number" &&
    typeof item.itemname === "string" &&
    typeof item.amount === "number" &&
    typeof item.qty === "number" &&
    Number.isSafeInteger(item.qty) &&
    typeof item.outletid === "number" &&
    typeof item.outletname === "string" &&
    typeof item.shopno === "number" &&
    typeof item.available_qty === "number" &&
    Number.isSafeInteger(item.available_qty) &&
    item.qty > 0 &&
    item.available_qty > 0 &&
    item.qty <= item.available_qty
  );
}

/**
 * CartStore contains util functions to handle cart and cart items
 */
class CartStore {
  items = $state<CartItem[]>([]);
  private scopedUserId: string | null = null;

  private storageKey() {
    return this.scopedUserId
      ? `${CART_STORAGE_PREFIX}${encodeURIComponent(this.scopedUserId)}`
      : null;
  }

  scopeToUser(userId: string) {
    if (!browser) return;
    const normalized = userId.trim().toUpperCase();
    if (!normalized || normalized === this.scopedUserId) return;

    this.scopedUserId = normalized;
    this.items = [];
    // Never assign the old shared cart to whichever account signs in next.
    localStorage.removeItem(LEGACY_CART_STORAGE_KEY);
    localStorage.removeItem(LEGACY_PENDING_CHECKOUT_KEY);
    this.load();
  }

  get userId(): string | null {
    return this.scopedUserId;
  }

  private persist() {
    if (!browser) return;
    const key = this.storageKey();
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(this.items));
  }

  private load() {
    try {
      const key = this.storageKey();
      if (!key) return;
      const raw = localStorage.getItem(key);
      if (!raw) return;

      const parsed: unknown = JSON.parse(raw);

      if (!Array.isArray(parsed)) return;

      // Older carts could contain the same backend item ID under two outlets.
      const unique = new Map<number, CartItem>();
      for (const item of parsed) {
        if (isCartItem(item)) unique.set(item.id, item);
      }
      this.items = Array.from(unique.values());
    } catch {
      const key = this.storageKey();
      if (key) localStorage.removeItem(key);
    }
  }

  getItem(itemId: number) {
    return this.items.find((item) => item.id === itemId);
  }

  add(item: Omit<CartItem, "qty">) {
    const limit = availableItemQuantity(item.available_qty);
    if (!limit) return;

    const existing = this.getItem(item.id);
    if (existing) {
      Object.assign(existing, item, { qty: Math.min(existing.qty + 1, limit) });
    } else {
      this.items.push({ ...item, qty: 1 });
    }
    this.persist();
  }

  remove(itemId: number) {
    const item = this.getItem(itemId);
    if (item) this.setQuantity(itemId, item.qty - 1);
  }

  setQuantity(itemId: number, quantity: number) {
    const item = this.getItem(itemId);
    if (!item || !Number.isSafeInteger(quantity)) return;

    if (quantity <= 0) {
      this.items = this.items.filter((entry) => entry.id !== itemId);
    } else {
      item.qty = Math.min(quantity, item.available_qty);
    }
    this.persist();
  }

  removeByOutlet(outletId: number) {
    this.items = this.items.filter((item) => item.outletid !== outletId);
    this.persist();
  }

  clear() {
    this.items = [];
    this.persist();
  }

  disconnect() {
    if (browser) {
      const key = this.storageKey();
      if (key) localStorage.removeItem(key);
      localStorage.removeItem(LEGACY_CART_STORAGE_KEY);
      localStorage.removeItem(LEGACY_PENDING_CHECKOUT_KEY);
    }
    this.items = [];
    this.scopedUserId = null;
  }

  get totalItems(): number {
    return this.items.reduce((total, item) => total + item.qty, 0);
  }

  get totalAmount(): number {
    return this.items.reduce(
      (total, item) => total + item.amount * item.qty,
      0,
    );
  }

  get groupedByOutlet() {
    const groups = new Map<number, CartItem[]>();
    for (const item of this.items) {
      const group = groups.get(item.outletid);
      if (group) group.push(item);
      else groups.set(item.outletid, [item]);
    }
    return Array.from(groups);
  }
}

export const cart = new CartStore();
