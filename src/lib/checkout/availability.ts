import type { CartItem } from "#lib/cart/items.ts";
import { normalizeStoreName } from "#lib/utils/display-text.ts";

export function outletAvailability(value: unknown) {
    const outlets = Array.isArray(value) ? value : [];
    const closed = outlets.filter((outlet) => outlet?.isClosed === true);
    const closedOutletIds = new Set<number>();
    for (const outlet of closed) {
        const id = Number(outlet.id);
        if (Number.isSafeInteger(id) && id > 0) closedOutletIds.add(id);
    }
    return { closedOutletIds, areAllStoresClosed: closed.length === outlets.length };
}

export function checkoutMessage(
    items: Pick<CartItem, "outletid" | "outletname">[],
    closedOutletIds: Set<number>,
    areAllStoresClosed: boolean,
) {
    if (areAllStoresClosed) return "All food counters are closed. Checkout is unavailable.";
    const names = new Set(items.filter(item => closedOutletIds.has(item.outletid))
        .map(item => normalizeStoreName(item.outletname)));
    if (!names.size) return "";
    if (names.size === 1) return `${Array.from(names)[0]} is closed. Remove its items to continue.`;
    return "Some counters are closed. Remove their items to continue.";
}

export function checkoutBalance(total: number, balance: number | null) {
    const difference = balance === null ? 0 : Number((balance - total).toFixed(2));
    return {
        hasInsufficientBalance: difference < 0,
        rechargeShortfall: Math.max(0, -difference),
        balanceAfterOrder: balance === null ? null : Math.max(0, difference),
    };
}
