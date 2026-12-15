export function isWalletRefund(remarks: string): boolean {
    return /\bre[\s-]?fund\b/i.test(remarks);
}

// The backend may put the category in `type` or `remarks`, so check both.
export function isWalletCashTopup(type: string, remarks: string): boolean {
    return /\bcash[\s_-]?top[\s_-]?up\b/i.test(`${type} ${remarks}`);
}

export function isValidRechargeAmount(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 1;
}

// Worldline Checkout.js paymentMode values the in-app picker offers.
export const CHECKOUT_PAYMENT_MODES = ["UPI", "cards", "netBanking"] as const;
export type CheckoutPaymentMode = (typeof CHECKOUT_PAYMENT_MODES)[number];

export function isCheckoutPaymentMode(value: unknown): value is CheckoutPaymentMode {
    return (CHECKOUT_PAYMENT_MODES as readonly unknown[]).includes(value);
}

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
