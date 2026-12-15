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

export function isCartItem(value: unknown): value is CartItem {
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

export function restoreCart(parsed: unknown): CartItem[] {
  if (!Array.isArray(parsed)) return [];
  // Older carts could contain the same backend item ID under two outlets.
  const unique = new Map<number, CartItem>();
  for (const item of parsed) {
    if (isCartItem(item)) unique.set(item.id, item);
  }
  return Array.from(unique.values());
}

export function groupByOutlet(items: CartItem[]) {
  const groups = new Map<number, CartItem[]>();
  for (const item of items) {
    const group = groups.get(item.outletid);
    if (group) group.push(item);
    else groups.set(item.outletid, [item]);
  }
  return Array.from(groups);
}

export function unitCount(items: CartItem[]) {
  return items.reduce((sum, item) => sum + item.qty, 0);
}

export function subtotal(items: CartItem[]) {
  return items.reduce((sum, item) => sum + item.amount * item.qty, 0);
}
