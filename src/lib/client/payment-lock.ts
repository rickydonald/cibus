import { getPendingPayment } from "./pending-payment.ts";

export async function withPaymentLock(key: string, run: () => Promise<void>, ttl = 30000): Promise<boolean> {
    let acquired = false;
    try {
        if (navigator.locks) {
            return await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
                if (!lock) return false;
                acquired = true;
                await run();
                return true;
            });
        }
    } catch (error) {
        // Fall back only if the browser denied access, never repeat a started check.
        if (acquired) throw error;
    }

    // Older Safari has no Web Locks. Expire the claim if a tab is killed mid-request.
    const claim = (Date.now() + ttl) + ":" + Math.random();
    let storage: Storage | undefined;
    try {
        storage = window.localStorage;
        const current = storage?.getItem(key);
        if (current && Number(current.split(":")[0]) > Date.now()) return false;
        storage?.setItem(key, claim);
        if (storage && storage.getItem(key) !== claim) return false;
    } catch {
        storage = undefined;
    }
    try {
        await run();
        return true;
    } finally {
        try {
            if (storage?.getItem(key) === claim) storage.removeItem(key);
        } catch {
            // The claim will expire if storage was disabled.
        }
    }
}

// A second tab can have stale UI even after the first tab releases the lock.
export async function startWalletRecharge(start: () => Promise<void>): Promise<boolean> {
    let started = false;
    // Hosted checkout may make several sequential 15-second backend calls.
    await withPaymentLock("eatright:starting-recharge", async () => {
        if (getPendingPayment()) return;
        started = true;
        await start();
    }, 60000);
    return started;
}
