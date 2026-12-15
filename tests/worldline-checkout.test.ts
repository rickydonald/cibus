import assert from "node:assert/strict";
import test from "node:test";
import { dataUrlToFile, upiCheckoutMode } from "../src/lib/client/worldline-checkout.ts";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";

test("UPI keeps pay-by-app on Android and uses the QR elsewhere", () => {
    assert.equal(upiCheckoutMode("UPI", ANDROID), "UPI");
    assert.equal(upiCheckoutMode("UPI", IPHONE), "MVISA");
    assert.equal(upiCheckoutMode("UPI", MAC), "MVISA");
});

test("with the app panel on, Android gets the QR too", () => {
    assert.equal(upiCheckoutMode("UPI", ANDROID, true), "MVISA");
    assert.equal(upiCheckoutMode("cards", ANDROID, true), "cards");
});

test("other payment modes pass through", () => {
    for (const mode of ["cards", "netBanking", "wallets"]) {
        assert.equal(upiCheckoutMode(mode, IPHONE), mode);
    }
});

test("turns Checkout's base64 QR image into a file with its bytes and type", async () => {
    const file = dataUrlToFile(`data:image/png;base64,${Buffer.from("qr-bytes").toString("base64")}`, "qr.png");
    assert.ok(file);
    assert.equal(file.name, "qr.png");
    assert.equal(file.type, "image/png");
    assert.equal(Buffer.from(await file.arrayBuffer()).toString(), "qr-bytes");
    assert.equal(dataUrlToFile("https://example.com/qr.png", "qr.png"), null);
});
