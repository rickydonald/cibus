import assert from "node:assert/strict";
import test from "node:test";
import {
    isCheckoutPaymentMode,
    isValidRechargeAmount,
    isWalletCashTopup,
    isWalletRefund,
    walletPaymentOutcome,
} from "../src/lib/wallet.ts";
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

test("accepts only the in-app Worldline payment modes", () => {
    for (const mode of ["UPI", "cards", "netBanking"]) {
        assert.equal(isCheckoutPaymentMode(mode), true);
    }
    for (const mode of ["all", "upi", "wallets", "", null, undefined, 1]) {
        assert.equal(isCheckoutPaymentMode(mode), false);
    }
});

test("a closed sheet is not a failure while the backend still says pending", () => {
    assert.equal(walletPaymentOutcome("PENDING", "FAILURE", true), "pending");
    assert.equal(walletPaymentOutcome("PENDING", "FAILURE", false), "failed");
    assert.equal(walletPaymentOutcome("UNKNOWN", "", false), "pending");
    assert.equal(walletPaymentOutcome("SUCCESS", "FAILURE", true), "success");
    assert.equal(walletPaymentOutcome("FAILURE", "", true), "failed");
});
