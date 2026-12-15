import { browser } from "$app/env";
import { availableItemQuantity } from "#lib/cart/quantity.ts";
import { groupByOutlet, restoreCart, subtotal, unitCount, type CartItem } from "#lib/cart/items.ts";

const LEGACY_CART_STORAGE_KEY = "kairos:eatright:cart";
const LEGACY_PENDING_CHECKOUT_KEY = "eatright:pending_checkout_recharge";
const CART_STORAGE_PREFIX = "kairos:eatright:cart:";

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

      this.items = restoreCart(JSON.parse(raw));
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
    return unitCount(this.items);
  }

  get totalAmount(): number {
    return subtotal(this.items);
  }

  get groupedByOutlet() {
    return groupByOutlet(this.items);
  }
}

export const cart = new CartStore();
