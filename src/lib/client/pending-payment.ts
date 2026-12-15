const PENDING_PAYMENT_KEY = "eatright:pending-payment";
const MAX_AGE_MS = 30 * 60 * 1000;

export type PendingPayment = {
  orderId: string;
  returnPath: string;
  startedAt: number;
  attempts: number;
  unverified?: boolean;
};

// Keep progress across client-side navigation if both stores reject updates.
let unsaved: PendingPayment | null = null;

function availableStorage(name: "localStorage" | "sessionStorage"): Storage | null {
  try {
    return typeof window === "undefined" ? null : window[name];
  } catch {
    return null;
  }
}

function remove(storage: Storage | null) {
  try {
    storage?.removeItem(PENDING_PAYMENT_KEY);
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

function read(storage: Storage | null): PendingPayment | null {
  try {
    const raw = storage?.getItem(PENDING_PAYMENT_KEY);
    if (!raw) return null;
    const pending = JSON.parse(raw) as Partial<PendingPayment>;
    if (typeof pending.orderId === "string" && pending.orderId &&
        typeof pending.startedAt === "number" && Date.now() - pending.startedAt <= MAX_AGE_MS) {
      return {
        orderId: pending.orderId,
        returnPath: pending.returnPath ?? "/view/wallet",
        startedAt: pending.startedAt,
        attempts: typeof pending.attempts === "number" && Number.isSafeInteger(pending.attempts)
          ? Math.max(0, pending.attempts) : 0,
      };
    }
  } catch {
    // A broken copy must not hide the other store.
  }
  remove(storage);
  return null;
}

export function getPendingPayment(): PendingPayment | null {
  const shared = read(availableStorage("localStorage"));
  const tab = read(availableStorage("sessionStorage"));
  if (unsaved && Date.now() - unsaved.startedAt > MAX_AGE_MS) unsaved = null;
  let latest = shared;
  for (const candidate of [tab, unsaved]) {
    if (!candidate) continue;
    if (!latest || (candidate.orderId === latest.orderId
      ? candidate.attempts > latest.attempts
      : candidate.startedAt >= latest.startedAt)) latest = candidate;
  }
  return latest;
}

function savePendingPayment(pending: PendingPayment): PendingPayment {
  const shared = availableStorage("localStorage");
  const tab = availableStorage("sessionStorage");
  for (const storage of [shared, tab]) {
    if (!storage) continue;
    try {
      storage.setItem(PENDING_PAYMENT_KEY, JSON.stringify(pending));
      unsaved = null;
      if (storage === shared) remove(tab);
      return pending;
    } catch {
      // Fall back to the next browser storage option.
    }
  }
  unsaved = pending;
  return pending;
}

export function setPendingPayment(orderId: string, returnPath: string) {
  return savePendingPayment({ orderId, returnPath, startedAt: Date.now(), attempts: 0 });
}

// A callback URL is only a hint. Keep it in this tab until the server confirms it.
export function rememberCallbackOrder(orderId: string) {
  if (!orderId.trim() || getPendingPayment()) return;
  unsaved = { orderId, returnPath: "/view/wallet", startedAt: Date.now(), attempts: 0, unverified: true };
}

export function recordPaymentAttempt(orderId: string, attempts: number) {
  const pending = getPendingPayment();
  if (pending?.orderId === orderId && attempts > pending.attempts) {
    if (pending.unverified) unsaved = { ...pending, attempts };
    else savePendingPayment({ ...pending, attempts });
  }
}

export function clearPendingPayment(orderId?: string) {
  if (orderId !== undefined && getPendingPayment()?.orderId !== orderId) return;
  unsaved = null;
  remove(availableStorage("localStorage"));
  remove(availableStorage("sessionStorage"));
}

// An update may have fallen back to this tab while the original remained shared.
export function pendingPaymentChanged(event: StorageEvent, orderId?: string) {
  if (event.key !== null && event.key !== PENDING_PAYMENT_KEY) return false;
  if (event.newValue === null && event.oldValue && orderId) {
    try {
      if (JSON.parse(event.oldValue).orderId === orderId) {
        if (unsaved?.orderId === orderId) unsaved = null;
        const tab = availableStorage("sessionStorage");
        if (read(tab)?.orderId === orderId) remove(tab);
      }
    } catch {
      // A malformed previous value cannot identify the removed order.
    }
  }
  return getPendingPayment()?.orderId !== orderId;
}
