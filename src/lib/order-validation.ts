export function hasDuplicateItemIds(items: ReadonlyArray<{ id: number }>): boolean {
  const itemIds = new Set<number>();

  return items.some((item) => {
    if (itemIds.has(item.id)) return true;
    itemIds.add(item.id);
    return false;
  });
}

const MAX_CART_ITEMS = 50;

export type OrderItem = {
  id: number;
  itemname: string;
  amount: number;
  qty: number;
  available_qty: number;
  shopno: number;
  outletid: number;
  outletname: string;
};

export function validateCart(value: unknown): { cart: OrderItem[]; error?: never }
  | { cart?: never; error: string } {
  if (!Array.isArray(value) || value.length === 0) {
    return { error: "Cart is empty" };
  }
  if (value.length > MAX_CART_ITEMS) {
    return { error: `Cart cannot contain more than ${MAX_CART_ITEMS} items` };
  }

  const cart = value as OrderItem[];
  let total = 0;
  for (const item of cart) {
    if (!item || typeof item !== "object") return { error: "Cart contains invalid items" };
    if (
      !Number.isSafeInteger(item.id) || item.id <= 0 ||
      !Number.isSafeInteger(item.outletid) || item.outletid <= 0 ||
      !Number.isSafeInteger(item.shopno) || item.shopno <= 0 ||
      !Number.isSafeInteger(item.qty) || item.qty < 1 ||
      !Number.isSafeInteger(item.available_qty) || item.available_qty < 1 ||
      item.qty > item.available_qty ||
      !Number.isFinite(item.amount) || item.amount <= 0 ||
      Math.abs(item.amount * 100 - Math.round(item.amount * 100)) > 1e-7 ||
      typeof item.itemname !== "string" || item.itemname.length < 1 || item.itemname.length > 200 ||
      typeof item.outletname !== "string" || item.outletname.length > 200
    ) {
      return { error: "Cart contains invalid items" };
    }
    total += item.amount * item.qty;
  }

  if (hasDuplicateItemIds(cart)) {
    return { error: "Cart contains duplicate items" };
  }

  if (!Number.isFinite(total) || total <= 0) {
    return { error: "Order total must be positive" };
  }
  return { cart };
}
