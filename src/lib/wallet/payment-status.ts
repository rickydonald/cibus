// paymentStatus.jsp can run the 20s Checkout lookup and 30s fallback in sequence.
export const PAYMENT_BACKEND_TIMEOUT_MS = 55_000;
export const PAYMENT_REQUEST_TIMEOUT_MS = PAYMENT_BACKEND_TIMEOUT_MS + 5_000;

/**
 * Outcome the payment callback page shows. Only the backend (which asks
 * Worldline) decides: a closed or cancelled sheet is not proof, because a UPI
 * payment approved in the app can settle after the sheet reports an abort.
 */
export function walletPaymentOutcome(backendStatus: unknown): "success" | "failed" | "pending" {
    if (backendStatus === "SUCCESS") return "success";
    if (backendStatus === "FAILURE") return "failed";
    return "pending";
}

export type PaymentStatus = {
    status?: string;
    balance?: number;
    transaction?: { amount?: number | string };
};

export function checkoutReturnUrl(orderId: string, mode: "normal" | "manual" | "cancel" = "normal") {
    const params = new URLSearchParams({ return: "/view/wallet", order_id: orderId });
    if (mode === "manual") params.set("manual", "1");
    if (mode === "cancel") params.set("checkout", "cancel");
    return `/view/wallet/callback?${params}`;
}
