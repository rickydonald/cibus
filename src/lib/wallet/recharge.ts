export function isValidRechargeAmount(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 1;
}

// Worldline Checkout.js paymentMode values the in-app picker offers.
// Cards, net banking and other methods go through the hosted payment gateway.
export const CHECKOUT_PAYMENT_MODES = ["UPI"] as const;
export type CheckoutPaymentMode = (typeof CHECKOUT_PAYMENT_MODES)[number];

export function isCheckoutPaymentMode(value: unknown): value is CheckoutPaymentMode {
    return (CHECKOUT_PAYMENT_MODES as readonly unknown[]).includes(value);
}

export type PaymentChoice = CheckoutPaymentMode | "gateway";

export type RechargeResponse = {
    status: string;
    orderId: string;
    checkout?: Record<string, unknown>;
    url?: string;
    message?: string;
};

export function sanitizeAmount(raw: string) {
    return raw.replace(/\D/g, "").replace(/^0+/, "");
}

export function rechargeError(amount: string, pending: boolean) {
    if (pending) return "Cancel the pending transaction before starting another payment.";
    if (!amount) return "Enter the recharge amount.";
    if (!isValidRechargeAmount(Number(amount))) {
        return "Recharge amount must be at least ₹1 and use whole rupees.";
    }
    return "";
}

export function rechargeRequest(amount: number, mode: PaymentChoice) {
    return {
        amount,
        confirmAmount: amount,
        ...(mode === "gateway" ? {} : { paymentMode: mode }),
    };
}
