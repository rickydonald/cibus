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

export function checkoutReturnUrl(orderId: string) {
    const params = new URLSearchParams({ return: "/view/wallet", order_id: orderId });
    return `/view/wallet/callback?${params}`;
}
