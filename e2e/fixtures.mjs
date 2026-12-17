import { test as base, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { generateKeyPair, exportSPKI, SignJWT } from "jose";

async function listen(handler) {
    const server = createServer(handler).listen(0, "127.0.0.1");
    await once(server, "listening");
    return {
        url: `http://127.0.0.1:${server.address().port}`,
        close() {
            server.close();
            server.closeAllConnections();
        },
    };
}

function foodcourt(privateKey, state) {
    return async (req, res) => {
        const url = new URL(req.url, "http://localhost");
        const send = (body, status = 200) => {
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(body));
        };
        let body = "";
        for await (const chunk of req) body += chunk;
        const form = new URLSearchParams(body);
        switch (url.pathname) {
            case "/ajax/api/userLogin.jsp": {
                const user = form.get("erpuserId");
                const token = await new SignJWT({ name: user, ver: 1 })
                    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
                    .setSubject(user).setIssuer("local").setAudience("cibus")
                    .setJti(crypto.randomUUID()).setIssuedAt().setExpirationTime("1h")
                    .sign(privateKey);
                return send({ success: true, access_token: token });
            }
            case "/ajax/api/logout.jsp":
                return send({ success: true });
            case "/ajax/api/getUser.jsp":
                return send({ success: true, walletBalance: state.balance });
            case "/ajax/getOutlets.jsp":
                return send(["Cafe", "Bakery"].map((outlet_name, i) => ({
                    id: i + 1, outlet_name, shopno: i + 1, is_available: true,
                })));
            case "/ajax/getItemsByOutlet.jsp": {
                const id = Number(url.searchParams.get("outletId"));
                if (id === state.failedMenu) return send({ message: "Menu offline" }, 503);
                return send([{
                    id, outletid: id, outletname: id === 1 ? "Cafe" : "Bakery",
                    itemname: id === 1 ? "Milk Tea" : "Milk Bread",
                    categoryname: "Snacks", amount: 20, available_qty: state.stock,
                }]);
            }
            case "/ajax/api/checkoutOrder.jsp": {
                const key = form.get("checkout_id");
                const cart = JSON.parse(form.get("cart"));
                state.attempts.push({ key, cart });
                if (state.expired) return send({}, 401);
                if (cart[0].qty > state.stock) return send({ message: "Insufficient stock" }, 409);
                const idempotent = state.orders.has(key);
                if (!idempotent) {
                    state.orders.add(key);
                    state.balance -= 20 * cart[0].qty;
                }
                return send({ status: "success", idempotent, grandTotal: 20 * cart[0].qty,
                    orders: [{ order_no: "TEST-001", outletid: 1 }] });
            }
            case "/ajax/getUserOrders.jsp":
                return send([]);
            case "/ajax/getOrderDetails.jsp":
                return send({ orders: [{ order_no: "TEST-001", outletid: 1, outlet_name: "Cafe",
                    orderid: 1, grand_total: 20, delivered: "N", payment_status: "PAID",
                    items: [{ item_id: 1, item_name: "Milk Tea", qty: 1, total: 20, price: 20 }] }] });
            case "/ajax/api/getUserWalletTransactions.jsp":
                return send({ transactions: state.credits });
            case "/ajax/payment/fccheckout.jsp":
                state.starts.push(Object.fromEntries(form));
                if (state.checkoutError) return send({ message: "Checkout unavailable" }, state.checkoutError);
                state.amount = Number(form.get("amount"));
                return send({ status: "checkout", orderId: "TOPUP", checkout: {
                    paymentMode: form.get("paymentMode"), totalamount: state.amount.toFixed(2),
                    txnId: "TOPUP", currency: "INR",
                } });
            case "/ajax/payment/fcmkpayment.jsp":
                if (req.method === "POST") {
                    state.starts.push(Object.fromEntries(form));
                    state.amount = Number(form.get("amount"));
                    return send({ status: "redirect", url: "/ajax/payment/fcmkpayment.jsp?orderid=TOPUP" });
                }
                state.callback = url.searchParams.get("app_callback_path");
                res.writeHead(302, { Location: "https://gateway.invalid/pay" });
                return res.end();
            case "/ajax/paymentStatus.jsp":
                if (url.searchParams.get("orderid") !== "TOPUP") return send({}, 404);
                state.polls++;
                if (state.cancelled) return send({ status: "FAILURE" });
                if (state.polls <= state.pendingPolls) return send({ status: "PENDING" });
                if (!state.credits.length) {
                    state.balance += state.amount;
                    state.credits.push({ date: "16-12-2026 10:00 AM", type: "CREDIT", remarks: "Wallet deposit",
                        amount: state.amount, balance: state.balance, orderid: "TOPUP" });
                }
                return send({ status: "SUCCESS", order_id: "TOPUP", balance: state.balance, transaction: state.credits[0] });
            default:
                return send({ message: "Unknown fixture endpoint" }, 404);
        }
    };
}

export const test = base.extend({
    app: [async ({}, use) => {
        const state = {};
        const { publicKey, privateKey } = await generateKeyPair("RS256");
        const backend = await listen(foodcourt(privateKey, state));
        Object.assign(process.env, {
            DEV_MODE: "false", FOODCOURT_API_BASE_URL: backend.url,
            PASSKEY_FOODCOURT_API_BASE_URL: backend.url,
            EATRIGHT_JWT_ALGORITHM: "RS256", EATRIGHT_JWT_PUBLIC_KEY: await exportSPKI(publicKey),
            EATRIGHT_JWT_ISSUER: "local", EATRIGHT_JWT_AUDIENCE: "cibus",
        });
        let handler;
        const worker = await readFile("build/client/service-worker.js", "utf8");
        const server = await listen((req, res) => {
            if (req.url === "/service-worker.js") {
                res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
                // Change the script bytes to simulate a deployment without modifying the build.
                return res.end(worker + "\n// deployment " + state.version);
            }
            handler(req, res);
        });
        try {
            process.env.ORIGIN = server.url;
            ({ handler } = await import("../build/handler.js"));
            await use({ url: server.url, state });
        } finally {
            server.close();
            backend.close();
        }
    }, { scope: "worker" }],
    baseURL: async ({ app }, use) => use(app.url),
    shop: async ({ app, context }, use) => {
        const state = Object.assign(app.state, {
            amount: 50, credits: [], starts: [], checkoutError: null, callback: null,
            balance: 250, stock: 5, expired: false, failedMenu: null, version: 1,
            attempts: [], orders: new Set(), polls: 0, pendingPolls: 1, cancelled: false,
        });
        await context.route("**/*", route =>
            new URL(route.request().url()).origin === app.url ? route.continue() : route.abort());
        // Account screens check for registered passkeys, outside the scope of these flows.
        await context.route(app.url + "/api/v1/passkeys", route =>
            route.fulfill({ json: { passkeys: [] } }));
        await use(state);
    },
});

export async function signIn(page, user = "STUDENT1") {
    const response = await page.request.post("/api/v1/login", { data: { userId: user, password: "fixture" } });
    expect(response.status()).toBe(200);
}

export async function openCart(page) {
    await signIn(page);
    await page.goto("/view/order/1/1");
    await page.getByRole("button", { name: "Add Milk Tea to cart" }).click();
    await expect(page.getByRole("button", { name: "Add one Milk Tea" })).toBeVisible();
    await page.goto("/view/cart");
    await expect(placeOrder(page)).toBeEnabled();
}

export const placeOrder = page => page.getByRole("button", { name: /Place Order/ });
