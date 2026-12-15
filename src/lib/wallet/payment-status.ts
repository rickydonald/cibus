/**
 * Outcome the payment callback page shows. The backend decides; the gateway's
 * FAILURE hint only counts once the caller's grace polls are used up, because
 * a UPI payment can settle seconds after the Checkout sheet closes.
 */
export function walletPaymentOutcome(
    backendStatus: unknown,
    gatewayStatus: string,
    pollsLeft: boolean,
): "success" | "failed" | "pending" {
    if (backendStatus === "SUCCESS") return "success";
    if (backendStatus === "FAILURE") return "failed";
    return gatewayStatus === "FAILURE" && !pollsLeft ? "failed" : "pending";
}

export type PaymentStatus = {
    status?: string;
    balance?: number;
    transaction?: { amount?: number | string };
};

export function checkoutReturnUrl(orderId: string, statusCode: string | null) {
    const params = new URLSearchParams({ return: "/view/wallet", order_id: orderId });
    // A closed sheet is a hint. Only the backend can confirm payment.
    if (statusCode !== "0300" && statusCode !== "0398") params.set("status", "FAILURE");
    return `/view/wallet/callback?${params}`;
}
