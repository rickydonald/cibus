import type { ApiResult } from "./api-response.ts";
import { createVisibilityPoller } from "../utils/visibility-poller.ts";
import { walletPaymentOutcome, type PaymentStatus } from "../wallet/payment-status.ts";

// One immediate check and nine retries over about two minutes.
export const PAYMENT_RETRY_DELAYS_MS: readonly number[] = [3000, 5000, 8000, 12000, 15000, 18000, 20000, 20000, 20000];

/**
 * Checks a payment with the backend until it succeeds or fails. Checks pause
 * while the page is hidden or offline and resume on return. A `null` result
 * means the session is redirecting to login, so polling stops.
 */
export function pollPayment(
    request: (signal?: AbortSignal) => Promise<ApiResult<PaymentStatus> | null>,
    update: (data: PaymentStatus, exhausted: boolean, error?: string) => void,
    checking: (active: boolean) => void = () => {},
) {
    let checks = 0;
    let stopped = false;
    const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
    const poller = createVisibilityPoller({
        intervalMs: () => checks === 0 ? 0 : PAYMENT_RETRY_DELAYS_MS[checks - 1] ?? null,
        async poll() {
            checking(true);
            try {
                const result = await request(controller?.signal).catch(() => ({
                    ok: false as const, error: "Unable to verify payment right now.",
                }));
                if (stopped) return;
                if (!result) return stop();
                const data = result.ok ? result.data : {};
                if (walletPaymentOutcome(data.status) === "pending") checks++;
                else stop();
                update(data, checks > PAYMENT_RETRY_DELAYS_MS.length, result.ok ? undefined : result.error);
            } finally {
                if (!stopped) checking(false);
            }
        },
    });

    function stop() {
        if (stopped) return;
        stopped = true;
        checking(false);
        controller?.abort();
        poller.stop();
    }

    function refresh() {
        if (!stopped && !document.hidden && navigator.onLine) return poller.refresh();
    }

    void poller.refresh(false);
    return { refresh, stop };
}
