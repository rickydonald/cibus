import assert from "node:assert/strict";
import test from "node:test";
import {
    isCheckoutPaymentMode,
    isValidRechargeAmount,
    rechargeError, rechargeRequest, sanitizeAmount,
} from "../src/lib/wallet/recharge.ts";
import {
    isWalletCashTopup,
    isWalletRefund,
    groupTransactions, transactionTime, walletPage,
} from "../src/lib/wallet/transactions.ts";
import { checkoutReturnUrl, walletPaymentOutcome } from "../src/lib/wallet/payment-status.ts";
import { createPaymentCallbackPath } from "../src/lib/server/payment-callback.ts";

test("sends only the Svelte callback path to the JSP backend", () => {
    assert.equal(
        createPaymentCallbackPath(),
        "/view/wallet/callback?return=%2Fview%2Fwallet",
    );
});

test("distinguishes refunds from wallet recharges", () => {
    assert.equal(isWalletRefund("Order cancellation refund: ORD-1"), true);
    assert.equal(isWalletRefund("Re-Fund"), true);
    assert.equal(isWalletRefund("Online Recharge"), false);
});

test("detects cash topups from type or remarks", () => {
    assert.equal(isWalletCashTopup("Cash Topup", ""), true);
    assert.equal(isWalletCashTopup("CASH_TOPUP", ""), true);
    assert.equal(isWalletCashTopup("", "Cash Top-up"), true);
    assert.equal(isWalletCashTopup("CREDIT", "Online Recharge"), false);
});

test("accepts whole-rupee recharges above the former Rs.1000 limit", () => {
    assert.equal(isValidRechargeAmount(1), true);
    assert.equal(isValidRechargeAmount(1001), true);
    assert.equal(isValidRechargeAmount(50_000), true);
    assert.equal(isValidRechargeAmount(0), false);
    assert.equal(isValidRechargeAmount(10.5), false);
    assert.equal(isValidRechargeAmount(Number.POSITIVE_INFINITY), false);
});

test("accepts only UPI for in-app Worldline Checkout", () => {
    assert.equal(isCheckoutPaymentMode("UPI"), true);
    // Cards, net banking and the rest go through the hosted payment gateway.
    for (const mode of ["cards", "netBanking", "all", "upi", "wallets", "", null, undefined, 1]) {
        assert.equal(isCheckoutPaymentMode(mode), false);
    }
});

test("only the backend's status decides the payment outcome", () => {
    assert.equal(walletPaymentOutcome("PENDING"), "pending");
    assert.equal(walletPaymentOutcome("UNKNOWN"), "pending");
    assert.equal(walletPaymentOutcome(undefined), "pending");
    assert.equal(walletPaymentOutcome("SUCCESS"), "success");
    assert.equal(walletPaymentOutcome("FAILURE"), "failed");
});

test("wallet pages skip overlap and retain distinct activity in display order", () => {
    const first = { date: "01-01-2026 12:00 PM", type: "CREDIT", amount: 10, balance: 50, remarks: "" };
    const second = { ...first, balance: 40 };
    const page = walletPage({ transactions: [first, second], pagination: { hasMore: true } }, 2, [first]);
    assert.deepEqual(page.transactions, [first, second]);
    assert.equal(page.transactionPage, 2);
    assert.equal(page.hasMoreTransactions, true);
});

test("wallet grouping handles year boundaries, unknown dates and ungrouped activity", () => {
    const rows = ["01-01-2026 12:00 PM", "01-01-2026 11:30 AM", "31-12-2025 06:00 PM", "unknown"]
        .map(date => ({ date, type: "CREDIT", amount: 10, balance: 50, remarks: "" }));
    const groups = groupTransactions(rows, true, new Date(2026, 0, 1));
    assert.deepEqual(groups.map(group => group.label), ["Today", "Yesterday", "Earlier"]);
    assert.equal(groups[0].items.length, 2);
    assert.equal(transactionTime(rows[1]), "11:30 AM");
    assert.deepEqual(groupTransactions(rows, false), [{ label: "", items: rows }]);
});

test("recharge validates pending attempts and omits payment mode for hosted checkout", () => {
    assert.equal(sanitizeAmount("₹00050"), "50");
    assert.match(rechargeError("50", true), /pending/);
    assert.match(rechargeError("", false), /Enter/);
    assert.match(rechargeError("1.5", false), /whole rupees/);
    assert.equal(rechargeError("50", false), "");
    assert.deepEqual(rechargeRequest(50, "gateway"), { amount: 50, confirmAmount: 50 });
    assert.equal(rechargeRequest(50, "UPI").paymentMode, "UPI");
});

test("Worldline callback encodes order IDs and sends no gateway status", () => {
    const url = new URL(checkoutReturnUrl("order&1"), "https://example.test");
    assert.equal(url.searchParams.get("order_id"), "order&1");
    assert.equal(url.searchParams.get("status"), null);
});
