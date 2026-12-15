import { withPaymentLock } from "./payment-lock.ts";
import { getPendingPayment, recordPaymentAttempt, setPendingPayment } from "./pending-payment.ts";
import type { ApiResult } from "./api-response.ts";
import { createVisibilityPoller } from "../utils/visibility-poller.ts";
import { walletPaymentOutcome, type PaymentStatus } from "../wallet/payment-status.ts";

// One immediate check and nine retries over about two minutes.
const delays = [3000, 5000, 8000, 12000, 15000, 18000, 20000, 20000, 20000];

export function pollPayment(
    orderId: string,
    request: (signal?: AbortSignal) => Promise<ApiResult<PaymentStatus> | null>,
    update: (data: PaymentStatus, exhausted: boolean, error?: string) => void,
    checking: (active: boolean) => void = () => {},
) {
    let pending = getPendingPayment();
    let attempts = pending?.orderId === orderId ? pending.attempts : 0;
    let stopped = false;
    let waiting = false;
    const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
    const poller = createVisibilityPoller({
        intervalMs: () => attempts === 0 ? (waiting ? delays[0] : 0) : delays[attempts - 1] ?? null,
        async poll(manual) {
            checking(true);
            try {
                waiting = !(await withPaymentLock("eatright:checking:" + orderId, () => check(manual)));
                if (waiting && !stopped) update({}, attempts > delays.length, "Another tab is checking this payment.");
            } finally {
                if (!stopped) checking(false);
            }
        },
    });

    async function check(manual: boolean) {
        if (stopped) return;
        // Another tab may have finished this retry while we waited.
        const current = getPendingPayment();
        if (current?.orderId === orderId && current.attempts > attempts) {
            attempts = current.attempts;
            if (!manual) {
                update({}, attempts > delays.length);
                return;
            }
        }
        const result = await request(controller?.signal).catch(() => ({
            ok: false as const, error: "Unable to verify payment right now.",
        }));
        if (stopped) return;
        if (!result) return stop();
        const data = result.ok ? result.data : {};
        if (walletPaymentOutcome(data.status) !== "pending") {
            stop();
        } else {
            // A full redirect loses memory-only storage. Wait for a verified order,
            // even if the first check failed while the phone was reconnecting.
            if ((!pending || pending.unverified) && data.status === "PENDING") {
                const latest = getPendingPayment();
                if (!latest || (latest.orderId === orderId && latest.unverified)) {
                    pending = setPendingPayment(orderId, "/view/wallet");
                }
            }
            if (attempts <= delays.length) attempts++;
            recordPaymentAttempt(orderId, attempts);
        }
        update(data, attempts > delays.length, result.ok ? undefined : result.error);
    }

    function stop() {
        if (stopped) return;
        stopped = true;
        checking(false);
        controller?.abort();
        poller.stop();
    }

    function refresh() {
        if (!document.hidden && navigator.onLine) return poller.refresh();
    }

    if (attempts === 0) void poller.refresh(false);
    else update({}, attempts > delays.length);
    return { refresh, stop };
}
