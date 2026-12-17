import { expect } from "@playwright/test";
import { test, signIn } from "./fixtures.mjs";

// Keep gateway interception independent of the app's worker and cache.
test.use({ serviceWorkers: "block" });

async function wallet(page, method = "UPI") {
    await page.goto("/view/wallet");
    await expect(page.getByRole("heading", { name: "250" })).toBeVisible();
    if (method !== "UPI") {
        await page.getByRole("button", { name: /Change payment method/ }).click();
        await page.getByRole("radio", { name: new RegExp(method, "i") }).click();
    }
    await page.getByPlaceholder("0").fill("73");
    return page.getByRole("button", { name: "Add ₹73" });
}

async function mockSheet(page) {
    await page.route("https://www.paynimo.com/**", route => route.fulfill({
        contentType: "application/javascript",
        body: route.request().url().endsWith("jquery.min.js") ? "window.$ = {}" : `
            window.$.pnCheckout = ({consumerData: data}) => {
                const btn = document.createElement("button");
                btn.textContent = ["Simulate", data.paymentMode, data.totalamount, data.txnId].join(" ");
                btn.onclick = () => data.responseHandler({
                    paymentMethod: { paymentTransaction: { statusCode: "0300" } }
                });
                document.body.prepend(btn);
            };`,
    }));
}

async function verifyCredit(page, shop) {
    await expect(page.getByRole("heading", { name: "323" })).toBeVisible({ timeout: 9000 });
    await expect(page.getByText("Wallet deposit", { exact: true })).toHaveCount(1);
    await expect(page.getByText("+₹73.00", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
    expect(shop.credits).toHaveLength(1);
    expect(shop.polls).toBeGreaterThan(0);
}

test("the payment picker offers only UPI and the payment gateway", async ({ page, shop }) => {
    await signIn(page, "METHOD");
    await page.goto("/view/wallet");
    await page.getByRole("button", { name: /Change payment method/ }).click();
    await expect(page.getByRole("radiogroup", { name: "Payment method" }).getByRole("radio")).toHaveText([/UPI/, /Payment gateway\s*Cards, net banking and other methods/]);
    expect(shop.starts).toHaveLength(0);
});

for (const [label, mode, sdk] of [
    ["UPI", "UPI", "MVISA"],
]) {
    test(`${label} preserves the requested mode and amount through settlement`, async ({ page, shop }) => {
        await signIn(page, "METHOD");
        shop.pendingPolls = 0;
        await mockSheet(page);
        await (await wallet(page, label)).click();
        await page.getByRole("button", { name: `Simulate ${sdk} 73.00 TOPUP` }).click();
        expect(shop.starts).toHaveLength(1);
        expect(shop.starts[0]).toMatchObject({ paymentMode: mode, amount: "73", confirmAmount: "73" });
        await verifyCredit(page, shop);
    });
}

for (const fallback of [false, true]) {
    test(`hosted gateway ${fallback ? "fallback" : "direct"} returns to the wallet`, async ({ page, shop, baseURL }) => {
        await signIn(page, "HOSTEDFLOW");
        shop.pendingPolls = 0;
        if (fallback) shop.checkoutError = 503;
        await page.route("https://gateway.invalid/pay", route => route.fulfill({
            contentType: "text/html",
            body: `<script>location.replace(${JSON.stringify(baseURL + shop.callback + "&order_id=TOPUP&status=SUCCESS")})</script>`,
        }));
        await (await wallet(page, fallback ? "UPI" : "Payment gateway")).click();
        await verifyCredit(page, shop);
        expect(shop.starts).toHaveLength(fallback ? 2 : 1);
        expect(shop.starts.at(-1)).toMatchObject({ amount: "73", confirmAmount: "73", action: "insert" });
        expect(shop.callback).toBe("/view/wallet/callback?return=%2Fview%2Fwallet");
    });
}

test("a gateway success hint cannot override backend failure", async ({ page, shop }) => {
    await signIn(page, "DECLINED");
    shop.cancelled = true;
    await mockSheet(page);
    await (await wallet(page)).click();
    await page.getByRole("button", { name: /Simulate/ }).click();
    await expect(page.getByText("Payment failed", { exact: true })).toBeVisible();
    expect(shop.credits).toHaveLength(0);
    expect(shop.balance).toBe(250);
});

test("a second open tab cannot start another recharge while the sheet is active", async ({ page, shop, context }) => {
    await signIn(page, "TWOTABS");
    await mockSheet(page);
    const second = await context.newPage();
    await wallet(second);
    await (await wallet(page)).click();
    await expect(page.getByRole("button", { name: /Simulate/ })).toBeVisible();
    await expect(second.getByRole("button", { name: "Payment pending" })).toBeDisabled();
    expect(shop.starts).toHaveLength(1);
});

test("wallet refuses invalid amounts and unsupported modes before contacting the gateway", async ({ page, shop }) => {
    await signIn(page, "INVALID");
    for (const [amount, confirmAmount, paymentMode] of [[0,0], [-1,-1], [1.5,1.5], [73,72], [73,73,"cash"]]) {
        const response = await page.request.post("/api/v1/wallet", { data: { amount, confirmAmount, paymentMode } });
        expect(response.status()).toBe(400);
    }
    expect(shop.starts).toHaveLength(0);
});
