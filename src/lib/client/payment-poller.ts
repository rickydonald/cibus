import type { ApiResult } from "./api-response.ts";
import { PAYMENT_REQUEST_TIMEOUT_MS, walletPaymentOutcome, type PaymentStatus } from "../wallet/payment-status.ts";

// One immediate check and nine retries over about two minutes.
export const PAYMENT_RETRY_DELAYS_MS: readonly number[] = [3000, 5000, 8000, 12000, 15000, 18000, 20000, 20000, 20000];

export const SLOW_PAYMENT_CHECK_MS = 10_000;

type StatusRequest = (signal?: AbortSignal) => Promise<ApiResult<PaymentStatus> | null>;

/**
 * Checks a payment with the backend until it succeeds or fails. Checks pause
 * while the page is hidden or offline and resume on return. A `null` result
 * means the session is redirecting to login, so polling stops.
 */
export function pollPayment(
    request: StatusRequest,
    update: (data: PaymentStatus, exhausted: boolean, error?: string) => void,
    checking: (active: boolean) => void = () => {},
    retryDelays: readonly number[] = PAYMENT_RETRY_DELAYS_MS,
) {
    let checks = 0;
    let stopped = false;
    let exhausted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: { controller?: AbortController; started: number } | undefined;
    let interrupted = false;
    const retryWindow = retryDelays.reduce((sum, delay) => sum + delay, 0);
    let deadline = Date.now() + retryWindow;

    // Retire the attempt before aborting it. A suspended fetch can ignore abort
    // or complete after a newer check, particularly across an app switch.
    function retire() {
        clearTimeout(timer);
        const previous = active;
        active = undefined;
        previous?.controller?.abort();
    }

    function finish(result: ApiResult<PaymentStatus> | null) {
        clearTimeout(timer);
        active = undefined;
        checking(false);
        if (!result) return stop();
        const data = result.ok ? result.data : {};
        const pending = walletPaymentOutcome(data.status) === "pending";
        const delay = retryDelays[checks++];
        exhausted = pending && (delay === undefined || Date.now() >= deadline);
        if (!pending) stop();
        else if (!exhausted) timer = setTimeout(() => void refresh(), Math.min(delay, deadline - Date.now()));
        update(data, exhausted, result.ok ? undefined : result.error);
    }

    function refresh() {
        if (stopped || document.hidden || !navigator.onLine) return;
        if (active && !interrupted && Date.now() - active.started < SLOW_PAYMENT_CHECK_MS) return;
        retire();
        if (interrupted) deadline += Date.now() - pausedAt;
        interrupted = false;
        const attempt = {
            started: Date.now(),
            controller: typeof AbortController === "undefined" ? undefined : new AbortController(),
        };
        active = attempt;
        checking(true);
        timer = setTimeout(() => {
            if (active !== attempt) return;
            retire();
            finish({ ok: false, error: "The payment check timed out." });
        }, PAYMENT_REQUEST_TIMEOUT_MS);
        return request(attempt.controller?.signal).then(
            result => { if (active === attempt) finish(result); },
            () => {
                if (active === attempt) finish({ ok: false, error: "Unable to verify payment right now." });
            },
        );
    }

    let pausedAt = 0;
    function pause() {
        if (!interrupted) pausedAt = Date.now();
        interrupted = true;
    }

    function resume() {
        if (stopped || document.hidden || !navigator.onLine) return;
        if (exhausted && !active) return;
        // Focus often follows visibilitychange. Don't replace the fresh request twice.
        if (interrupted || (active && Date.now() - active.started >= SLOW_PAYMENT_CHECK_MS)) void refresh();
    }

    function visibilityChanged() {
        if (document.hidden) pause();
        else resume();
    }

    function stop() {
        if (stopped) return;
        stopped = true;
        retire();
        checking(false);
        document.removeEventListener("visibilitychange", visibilityChanged);
        window.removeEventListener("pagehide", pause);
        window.removeEventListener("offline", pause);
        window.removeEventListener("pageshow", resume);
        window.removeEventListener("online", resume);
        window.removeEventListener("focus", resume);
    }

    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", pause);
    window.addEventListener("offline", pause);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    if (document.hidden || !navigator.onLine) pause();
    else void refresh();
    return { refresh, stop };
}

// After a full handoff retry cycle, the callback should check once and offer
// a manual retry instead of silently starting another two-minute cycle.
export function pollUpiHandoff(request: StatusRequest, verify: (manual: boolean) => void) {
    return pollPayment(request, (data, exhausted) => {
        if (exhausted || walletPaymentOutcome(data.status) !== "pending") verify(exhausted);
    });
}
