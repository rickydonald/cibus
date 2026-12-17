const PENDING_PAYMENT_KEY = "eatright:pending-payment";
const MAX_AGE_MS = 30 * 60 * 1000;

export type PendingPayment = {
  orderId: string;
  returnPath: string;
  startedAt: number;
};

// Keeps the lock for this page if storage rejects writes (private browsing, quota).
let unsaved: PendingPayment | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function fresh(pending: PendingPayment | null) {
  return pending && Date.now() - pending.startedAt <= MAX_AGE_MS ? pending : null;
}

function readStored(): PendingPayment | null {
  const store = storage();
  try {
    const raw = store?.getItem(PENDING_PAYMENT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingPayment>;
    if (typeof value.orderId === "string" && value.orderId && typeof value.startedAt === "number") {
      const pending = fresh({
        orderId: value.orderId,
        returnPath: typeof value.returnPath === "string" ? value.returnPath : "/view/wallet",
        startedAt: value.startedAt,
      });
      if (pending) return pending;
    }
  } catch {
    // Malformed or unreadable: drop it below.
  }
  try {
    store?.removeItem(PENDING_PAYMENT_KEY);
  } catch {
    // Storage unavailable.
  }
  return null;
}

export function getPendingPayment(): PendingPayment | null {
  unsaved = fresh(unsaved);
  return unsaved ?? readStored();
}

export function setPendingPayment(orderId: string, returnPath: string): PendingPayment {
  const pending = { orderId, returnPath, startedAt: Date.now() };
  const store = storage();
  if (!store) {
    unsaved = pending;
    return pending;
  }
  try {
    store.setItem(PENDING_PAYMENT_KEY, JSON.stringify(pending));
    unsaved = null;
  } catch {
    unsaved = pending;
  }
  return pending;
}

export function clearPendingPayment(orderId?: string) {
  if (orderId !== undefined && getPendingPayment()?.orderId !== orderId) return;
  unsaved = null;
  try {
    storage()?.removeItem(PENDING_PAYMENT_KEY);
  } catch {
    // Storage unavailable.
  }
}
