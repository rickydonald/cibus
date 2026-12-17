import { expect } from "@playwright/test";
import { test, openCart, placeOrder, signIn } from "./fixtures.mjs";

test("logging out clears the cart before another account signs in", async ({ page, shop }) => {
    await openCart(page);
    await page.goto("/view/settings");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByPlaceholder("Dept. number or staff ID").fill("STUDENT2");
    await page.getByPlaceholder("Enter your password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/view\/home/);
    const account = await page.request.get("/api/v1/account/show");
    expect((await account.json()).userid).toBe("STUDENT2");
    await page.goto("/view/cart");
    await expect(page.getByText("is empty")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("kairos:eatright:cart:STUDENT1"))).toBeNull();
});

async function loseCheckoutResponse(page) {
    await page.route("**/api/v1/order", async route => {
        // Send the real request and discard the result only after the order was accepted.
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort("failed");
    }, { times: 1 });
    await placeOrder(page).click();
    await expect(page.getByText("Unable to reach EatRight. Please try again.")).toBeVisible();
}

test.describe("lost responses", () => {
    test.use({ serviceWorkers: "block" });

    test("a lost checkout response leaves a recoverable cart after reload", async ({ page, shop }) => {
        await openCart(page);
        await loseCheckoutResponse(page);
        expect(shop.orders.size).toBe(1);
        await page.reload();
        await expect(placeOrder(page)).toBeEnabled();
        await expect(page.getByText("Milk Tea", { exact: true })).toBeVisible();
        expect(shop.attempts).toHaveLength(1);
    });

    test("retry after a lost response reuses the ID and debits once", async ({ page, shop }) => {
        await openCart(page);
        await loseCheckoutResponse(page);
        await page.reload();
        await placeOrder(page).click();
        await expect(page).toHaveURL(/confirmation\?order_no=TEST-001/);
        expect(shop.attempts).toHaveLength(2);
        expect(shop.attempts[1]).toEqual(shop.attempts[0]);
        expect(shop.orders.size).toBe(1);
        expect(shop.balance).toBe(230);
        await expect.poll(() => page.evaluate(() => localStorage.getItem("eatright:order-checkout:STUDENT1"))).toBeNull();
        await page.goto("/view/cart");
        await expect(page.getByText("is empty")).toBeVisible();
    });
});

test("a stock change preserves the cart and allows a corrected quantity", async ({ page, shop }) => {
    await openCart(page);
    await page.getByRole("button", { name: "Add one Milk Tea" }).click();
    shop.stock = 1;
    await placeOrder(page).click();
    await expect(page.getByText("Insufficient stock")).toBeVisible();
    expect(shop.orders.size).toBe(0);
    await page.getByRole("button", { name: "Decrease Milk Tea" }).click();
    await placeOrder(page).click();
    await expect(page).toHaveURL(/confirmation/);
    expect(shop.attempts.map(attempt => attempt.cart[0].qty)).toEqual([2, 1]);
    expect(shop.attempts[1].key).not.toBe(shop.attempts[0].key);
});

test("expired checkout returns to login without charging", async ({ page, shop }) => {
    await openCart(page);
    shop.expired = true;
    await placeOrder(page).click();
    await expect(page).toHaveURL(/\/login/);
    expect(shop.attempts).toHaveLength(1);
    expect(shop.orders.size).toBe(0);
    expect((await page.request.get("/api/v1/account/show")).status()).toBe(401);
});

test("search keeps working when one menu fails and retries that counter", async ({ page, shop }) => {
    shop.failedMenu = 2;
    await signIn(page);
    await page.goto("/view/search");
    await expect(page.getByText(/Results may be incomplete/)).toBeVisible();
    await page.getByPlaceholder("Search dishes or counters").fill("milk");
    await expect(page.getByText("Milk Tea", { exact: true })).toBeVisible();
    await expect(page.getByText("Milk Bread", { exact: true })).toHaveCount(0);
    shop.failedMenu = null;
    const requests = [];
    page.on("request", req => {
        if (req.url().includes("/outlets/menu/")) requests.push(new URL(req.url()).pathname);
    });
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Milk Bread", { exact: true })).toBeVisible();
    await expect(page.getByText(/Results may be incomplete/)).toHaveCount(0);
    expect(requests).toEqual(["/api/v1/outlets/menu/2/2"]);
});

async function cancelGatewayPayment(page) {
    // WebKit can bypass page routes for requests handled by a service worker.
    // Substitute the SDK before its script elements ever reach the network.
    await page.addInitScript(() => {
        const append = document.head?.appendChild ?? Node.prototype.appendChild;
        const scripts = {
            "/paynimocheckout/client/lib/jquery.min.js": "window.$ = {}",
            "/paynimocheckout/server/lib/checkout.js": `
                window.$.pnCheckout = ({ consumerData }) => {
                    const close = document.createElement("button");
                    close.textContent = "Close test payment";
                    close.onclick = () => consumerData.responseHandler({
                        paymentMethod: { paymentTransaction: { statusCode: "0392" } }
                    });
                    document.body.prepend(close);
                };`,
        };
        HTMLHeadElement.prototype.appendChild = function (element) {
            if (element instanceof HTMLScriptElement && element.src.startsWith("https://www.paynimo.com/")) {
                const source = scripts[new URL(element.src).pathname];
                if (!source) throw new Error("Unexpected Worldline script");
                element.src = "data:text/javascript," + encodeURIComponent(source);
            }
            return append.call(this, element);
        };
    });
    await signIn(page, "GATEWAY");
    await page.goto("/view/wallet");
    await page.getByPlaceholder("0").fill("50");
    await page.getByRole("button", { name: "Add ₹50" }).click();
    const close = page.getByRole("button", { name: "Close test payment" });
    await expect(close).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toContain("TOPUP");
    await close.click();
}

test("gateway cancellation releases the matching attempt after verified failure", async ({ page, shop }) => {
    shop.cancelled = true;
    await cancelGatewayPayment(page);
    await expect(page.getByRole("heading", { name: "Payment cancelled" })).toBeVisible();
    expect(shop.polls).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
    await page.getByRole("button", { name: "Go to Wallet" }).click();
    await expect(page.getByRole("heading", { name: "250" })).toBeVisible();
    await page.getByPlaceholder("0").fill("50");
    await expect(page.getByRole("button", { name: "Add ₹50" })).toBeEnabled();
});

test("gateway cancellation while pending requires an explicit unpaid dismissal", async ({ page, shop }) => {
    shop.pendingPolls = 99;
    await cancelGatewayPayment(page);
    const dismiss = page.getByRole("button", { name: /dismiss this attempt/ });
    await expect(dismiss).toBeVisible({ timeout: 15000 });
    expect(shop.polls).toBe(3);
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toContain("TOPUP");
    await dismiss.click();
    await expect(page).toHaveURL(/\/view\/wallet$/);
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
    expect(shop.balance).toBe(250);
});

test("a closed payment sheet can still settle successfully", async ({ page, shop }) => {
    await cancelGatewayPayment(page);
    await expect(page.getByText("Checkout closed", { exact: true })).toBeVisible();
    await expect(page.getByText("Payment successful", { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page).toHaveURL(/\/view\/wallet(\?|$)/);
    await expect(page.getByRole("heading", { name: "300" })).toBeVisible({ timeout: 10000 });
    expect(shop.polls).toBeGreaterThanOrEqual(2);
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
});

async function savePendingTopup(page) {
    await page.evaluate(() => localStorage.setItem("eatright:pending-payment",
        JSON.stringify({ orderId: "TOPUP", returnPath: "/view/wallet", startedAt: Date.now() })));
}

test("a reloaded wallet with a pending payment verifies on the callback page and shows the new balance", async ({ page, shop }) => {
    await signIn(page);
    await page.goto("/view/wallet");
    // Fills the server's short account cache with the balance from before the payment.
    await expect(page.getByRole("heading", { name: "250" })).toBeVisible();
    await savePendingTopup(page);
    await page.reload();
    await expect(page).toHaveURL(/\/view\/wallet\/callback\?/);
    await expect(page.getByText("Payment successful", { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page).toHaveURL(/\/view\/wallet(\?|$)/);
    await expect(page.getByRole("heading", { name: "300" })).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
});

test("Go to Wallet while pending shows the wallet banner instead of looping", async ({ page, shop }) => {
    shop.pendingPolls = 99;
    await signIn(page);
    await page.goto("/view/settings");
    await savePendingTopup(page);
    await page.goto("/view/wallet");
    await expect(page).toHaveURL(/\/view\/wallet\/callback\?/);
    await expect(page.getByText("Confirming your payment", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Go to Wallet" }).click();
    await expect(page).toHaveURL(/\/view\/wallet(\?|$)/);
    await expect(page.getByText("Payment still pending")).toBeVisible();
    await page.getByRole("button", { name: "Check status" }).click();
    await expect(page).toHaveURL(/\/view\/wallet\/callback\?/);
});

test("a service worker update reloads once and preserves the active cart", async ({ page, shop }) => {
    await openCart(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    shop.version++;
    let reloads = 0;
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) reloads++; });
    await Promise.all([
        page.waitForEvent("domcontentloaded"),
        page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); }),
    ]);
    await expect(placeOrder(page)).toBeEnabled();
    await expect(page.getByText("Milk Tea", { exact: true })).toBeVisible();
    expect(reloads).toBe(1);
    expect(shop.orders.size).toBe(0);
});

test("leaving before the first status response keeps the recharge locked", async ({ page, shop }) => {
    await signIn(page, "RETURN01");
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/api/v1/wallet/payment-status?*", async route => {
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
    });
    try {
        await page.goto("/view/wallet/callback?orderid=TOPUP");
        await expect.poll(() => shop.polls).toBe(1);
        await page.getByRole("button", { name: "Go to Wallet" }).click();
        await expect(page.getByText("Payment still pending")).toBeVisible();
        await expect(page.getByRole("button", { name: "Payment pending" })).toBeDisabled();
    } finally {
        release();
    }
});

test("a failed verification request keeps the callback order locked", async ({ page, shop }) => {
    await signIn(page, "RETURN02");
    await page.route("**/api/v1/wallet/payment-status?*", route => route.abort());
    await page.goto("/view/wallet/callback?order_id=TOPUP&status=SUCCESS");
    await expect(page.getByText(/Having trouble reaching the server/)).toBeVisible();
    await page.getByRole("button", { name: "Go to Wallet" }).click();
    await expect(page.getByText("Payment still pending")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toContain("TOPUP");
});

test("after UPI retries run out the callback verifies once and offers a manual recheck", async ({ page, shop }) => {
    await signIn(page, "RETURN03");
    await page.goto("/view/wallet/callback?order_id=TOPUP&manual=1");
    const check = page.getByRole("button", { name: "Check again" });
    await expect(check).toBeEnabled();
    expect(shop.polls).toBe(1);
    await check.click();
    await expect(page.getByText("Payment successful", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "300" })).toBeVisible();
    expect(shop.polls).toBe(2);
});

for (const recovery of ["manual retry", "foreground return", "automatic timeout"]) {
    test(`stalled payment verification recovers via ${recovery}`, async ({ page, shop }) => {
        await signIn(page, "STALL");
        await page.clock.install();
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        await page.route("**/api/v1/wallet/payment-status?*", async route => {
            const response = await route.fetch();
            await gate;
            await route.fulfill({ response });
        }, { times: 1 });
        try {
            await page.goto("/view/wallet/callback?order_id=TOPUP");
            await expect.poll(() => shop.polls).toBe(1);
            await page.clock.fastForward(10_100);
            const retry = page.getByRole("button", { name: "Check again" });
            await expect(retry).toBeEnabled();
            if (recovery === "manual retry") {
                await retry.click();
            } else if (recovery === "foreground return") {
                await page.evaluate(() => {
                    window.dispatchEvent(new Event("pagehide"));
                    window.dispatchEvent(new Event("pageshow"));
                    window.dispatchEvent(new Event("focus"));
                });
            } else {
                await page.clock.fastForward(50_000);
                await page.clock.fastForward(3100);
            }
            await expect(page.getByText("Payment successful", { exact: true })).toBeVisible();
            release();
            await expect(page.getByRole("heading", { name: "300" })).toBeVisible();
            expect(shop.polls).toBe(2);
            expect(await page.evaluate(() => localStorage.getItem("eatright:pending-payment"))).toBeNull();
        } finally {
            release();
        }
    });
}

test("a hosted gateway failure hint without an ID still verifies the saved payment", async ({ page, shop }) => {
    await signIn(page, "HOSTED");
    await page.goto("/view/wallet");
    await expect(page.getByRole("heading", { name: "250" })).toBeVisible();
    await savePendingTopup(page);
    await page.goto("/view/wallet/callback?status=FAILURE&order_id=");
    await expect(page.getByText("Checkout closed", { exact: true })).toBeVisible();
    await expect(page.getByText("Payment successful", { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole("heading", { name: "300" })).toBeVisible();
    expect(shop.polls).toBe(2);
});
