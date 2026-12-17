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

import {openCart,placeOrder} from "./fixtures.mjs";
test("paste",async({page,shop})=>{
 await signIn(page); await wallet(page);
 const input=page.getByPlaceholder("0");
 for (const raw of ["50.00","1.5","-50"]) {
 await input.fill(raw); console.log(raw,await input.inputValue(),await page.getByRole("button",{name:/Add ₹/}).textContent());
 }
});
test("wrong status",async({page,shop})=>{
 await signIn(page);
 await page.route("**/api/v1/wallet/payment-status?*",route=>route.fulfill({json:{order_id:"OTHER",status:"SUCCESS",transaction:{orderid:"OTHER",amount:5},balance:255}}));
 await page.goto("/view/wallet/callback?order_id=TOPUP");
 await expect(page.getByText("Payment successful",{exact:true})).toBeVisible();
 console.log("success for wrong order, pending",await page.evaluate(()=>localStorage.getItem("eatright:pending-payment")));
});
test("wrong checkout",async({page,shop})=>{
 await signIn(page); await mockSheet(page);const add=await wallet(page);
 await page.route("**/api/v1/wallet",async route=>{const res=await route.fetch();const data=await res.json();data.checkout.txnId="OTHER";await route.fulfill({json:data})});
 await add.click(); await expect(page.getByText(/Simulate/)).toBeVisible();
 console.log(await page.getByText(/Simulate/).innerText(),await page.evaluate(()=>localStorage.getItem("eatright:pending-payment")));
});
test("stale checkout",async({page,shop,context})=>{
 await openCart(page);const second=await context.newPage(); await second.goto("/view/cart");await expect(placeOrder(second)).toBeEnabled();
 await placeOrder(page).click();await expect(page).toHaveURL(/confirmation/);
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem("eatright:order-checkout:STUDENT1"))).toBeNull();
 console.log("second tab",await placeOrder(second).isEnabled()); await placeOrder(second).click({timeout:2500});
 await expect(second).toHaveURL(/confirmation/);console.log("orders",shop.orders.size,shop.balance);
});
test("switch",async({page,shop,context})=>{
 await signIn(page,"FIRST"); await mockSheet(page); await (await wallet(page)).click();await expect(page.getByText(/Simulate/)).toBeVisible();
 await context.clearCookies();await signIn(page,"NEXT");
 shop.pendingPolls=99;
 await page.goto("/view/wallet");await expect.poll(()=>shop.polls).toBeGreaterThan(0);
 console.log("other account",page.url(),shop.polls);
});
test("dismiss",async({page,shop,context})=>{
 await signIn(page);await mockSheet(page);const second=await context.newPage();await mockSheet(second);const add=await wallet(second);
 await (await wallet(page)).click();await expect(page.getByText(/Simulate/)).toBeVisible();
 await second.getByRole("button",{name:"Cancel this attempt"}).click();await expect(page.getByRole('button',{name:"Add ₹73"})).toBeEnabled();
 await page.getByText(/Simulate/).click();await add.click(); await expect(second.getByText(/Simulate/)).toBeVisible();
 console.log("after dismissal",page.url(),shop.starts.length,shop.polls);
});
test("stalled",async({page,shop})=>{
 await signIn(page);await page.clock.install();let release;const gate=new Promise(r=>release=r);
 await page.route("https://www.paynimo.com/**",async route=>{await gate;await route.abort()});
 try{
 const add=await wallet(page);await add.click();const cancel=page.getByRole("button",{name:"Cancel this attempt"});await expect(cancel).toBeVisible();
 await page.clock.fastForward(120000);console.log("2 mins",shop.polls,shop.starts.length,await cancel.isVisible());
 await cancel.click();await add.click();await page.clock.fastForward(1000);console.log((await page.locator("body").innerText()).slice(0,420),shop.starts.length);
 }finally{release()}
});
