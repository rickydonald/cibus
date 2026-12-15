import { readApiResponse } from "#lib/client/api-response.ts";
import type { AccountSummary } from "#lib/server/eatright-data.ts";
import type { PaymentStatus } from "#lib/wallet/payment-status.ts";
import { goto } from "$app/navigation";
import { clearCachedEatRightProfile } from "#lib/client/eatright-profile.ts";
import { connection } from "#lib/client/connection.svelte.ts";

const EATRIGHT_CONNECT_ERROR_CODES = new Set([
    "eatright_session_missing",
    "eatright_session_expired",
]);

export function isEatRightConnectRequired(errorCode?: string): boolean {
    return !!errorCode && EATRIGHT_CONNECT_ERROR_CODES.has(errorCode);
}

export async function redirectIfEatRightConnectRequired(
    errorCode?: string,
): Promise<boolean> {
    if (!isEatRightConnectRequired(errorCode)) return false;
    clearCachedEatRightProfile();
    if (window.location.pathname !== "/login") await goto("/login");
    return true;
}

export async function fetchEatRight(
    input: RequestInfo | URL,
    init?: RequestInit,
): Promise<Response> {
    let response: Response;
    try {
        response = await fetch(input, { ...init, cache: "no-store" });
    } catch (error) {
        // fetch rejects with TypeError only when no response arrived; aborts are DOMExceptions.
        if (error instanceof TypeError) connection.reportNetworkError();
        throw error;
    }
    connection.reportOk();
    if (response.status === 401) {
        const payload = await response.clone().json().catch(() => null) as {
            errorCode?: string;
        } | null;
        await redirectIfEatRightConnectRequired(payload?.errorCode);
    }
    return response;
}

export async function readEatRightResponse<T extends object>(
    response: Response,
    fallback: string,
    invalidResponse?: string,
) {
    const result = await readApiResponse<T>(response, fallback, invalidResponse);
    if (!result.ok && isEatRightConnectRequired(result.errorCode)) {
        // fetchEatRight already handled 401. Some endpoints return session errors with other statuses.
        if (response.status !== 401) await redirectIfEatRightConnectRequired(result.errorCode);
        return null;
    }
    return result;
}

export async function getAccountSummary() {
    return readEatRightResponse<AccountSummary>(
        await fetchEatRight("/api/v1/account/show"),
        "Unable to load wallet balance.",
    );
}

export async function getPaymentStatus(orderId: string, signal?: AbortSignal) {
    return readEatRightResponse<PaymentStatus>(
        await fetchEatRight(`/api/v1/wallet/payment-status?order_id=${encodeURIComponent(orderId)}`, { signal }),
        "Unable to verify payment.",
    );
}
