import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import { dataUrlToFile, openWorldlineCheckout, upiCheckoutMode } from "../src/lib/client/worldline-checkout.ts";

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

function checkoutBrowser(t: TestContext, globals: Record<string, unknown>) {
    for (const [key, value] of Object.entries(globals)) {
        // Checkout adds a page-wide leave-warning guard; these fakes don't need a real one.
        if (key === "window") (value as { addEventListener?: () => void }).addEventListener ??= () => {};
        const previous = Object.getOwnPropertyDescriptor(global, key);
        Object.defineProperty(global, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(global, key, previous);
            else Reflect.deleteProperty(global, key);
        });
    }
}

test("failed Worldline initialization leaves no observers or active callbacks", async (t) => {
    let observers = 0;
    let closes = 0;
    let respond: () => void;
    const globals = {
        navigator: { userAgent: IPHONE },
        document: {
            createElement: () => ({}),
            head: { appendChild: (script: HTMLScriptElement) => queueMicrotask(() => script.onload?.(new Event("load"))) },
        },
        window: {
            location: { origin: "https://example.test" },
            $: { pnCheckout({ consumerData }: { consumerData: { responseHandler: () => void } }) {
                respond = consumerData.responseHandler;
                throw new Error("checkout failed");
            } },
        },
        MutationObserver: class {
            observe() { observers++; }
            disconnect() { observers--; }
        },
    };
    checkoutBrowser(t, globals);
    for (let i = 0; i < 2; i++) {
        await assert.rejects(openWorldlineCheckout(
            { paymentMode: "UPI" }, () => closes++, { upiAppButtons: true },
        ), /checkout failed/);
        respond!();
        assert.equal(observers, 0);
        assert.equal(closes, 0);
    }
});

test("leaving during script loading prevents Worldline from opening", async (t) => {
    let opened = false;
    let active = true;
    checkoutBrowser(t, {
        navigator: { userAgent: IPHONE },
        window: { location: { origin: "https://example.test" }, $: { pnCheckout: () => opened = true } },
        document: {
            createElement: () => ({}),
            head: { appendChild: (script: HTMLScriptElement) => queueMicrotask(() => script.onload?.(new Event("load"))) },
        },
    });
    const opening = openWorldlineCheckout({}, () => {}, { isActive: () => active });
    await Promise.resolve();
    active = false;
    await opening;
    assert.equal(opened, false);
});

test("a late QR decode cannot replace the newer UPI link on the same image", async (t) => {
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (specifier !== "svelte" && !specifier.endsWith("UpiAppsSheet.svelte")) return next(specifier, context);
            const stub = `
                export default {};
                export function mount(_, options) { document.links.push(options.props.upiUri); Object.assign(document.sheet, options.props); return document; }
                export function unmount(app, options) { app.outros.push(options.outro); }
            `;
            return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(stub) };
        },
    });
    t.after(() => hooks.deregister());
    let changed!: () => void;
    let finishFirst!: () => void;
    const qr = { src: "data:A", offsetParent: {} };
    const links: string[] = [];
    const outros: boolean[] = [];
    const sheet = { links: [], onSave: undefined };
    checkoutBrowser(t, {
        navigator: { userAgent: IPHONE },
        document: {
            links, outros, sheet,
            createElement: () => ({}),
            head: { appendChild: (script: HTMLScriptElement) => queueMicrotask(() => script.onload?.(new Event("load"))) },
            querySelector: () => null, querySelectorAll: () => [qr],
        },
        window: {
            location: { origin: "https://example.test" },
            $: { pnCheckout() {} },
            BarcodeDetector: class {
                detect(img: HTMLImageElement) {
                    const amount = img.src === "data:C" ? "500" : "50";
                    return [{ rawValue: "upi://pay?pa=test&am=" + amount + "&tr=" + img.src }];
                }
            },
        },
        MutationObserver: class {
            constructor(callback: () => void) { changed = callback; }
            observe() {}
            disconnect() {}
        },
        Image: class {
            src = "";
            decode() {
                if (this.src === "data:A") return new Promise<void>(resolve => finishFirst = resolve);
                return Promise.resolve();
            }
        },
    });
    const dispose = await openWorldlineCheckout({ paymentMode: "UPI", totalamount: "50.00" }, () => {}, { upiAppButtons: true });
    t.after(dispose);
    changed();
    qr.src = "data:B";
    changed();
    await setImmediate();
    finishFirst();
    await setImmediate();
    assert.deepEqual(links, ["upi://pay?pa=test&am=50&tr=data:B"]);
    qr.src = "data:C";
    changed();
    assert.deepEqual(outros, [false]);
    await setImmediate();
    assert.deepEqual(links, ["upi://pay?pa=test&am=50&tr=data:B", ""]);
    assert.deepEqual(sheet.links, []);
    assert.equal(sheet.onSave, undefined);
});

test("an iPhone UPI app handoff keeps Checkout open and reports each handoff", async (t) => {
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (specifier !== "svelte" && !specifier.endsWith("UpiAppsSheet.svelte")) return next(specifier, context);
            const stub = `
                export default {};
                export function mount(_, options) { Object.assign(document.sheet, options.props); return document; }
                export function unmount() {}
            `;
            return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(stub) };
        },
    });
    t.after(() => hooks.deregister());
    let changed!: () => void;
    const sheet: { onHandoff?: () => void } = {};
    checkoutBrowser(t, {
        navigator: { userAgent: IPHONE },
        document: {
            sheet,
            createElement: () => ({}),
            head: { appendChild: (script: HTMLScriptElement) => queueMicrotask(() => script.onload?.(new Event("load"))) },
            querySelector: () => null, querySelectorAll: () => [{ src: "data:A", offsetParent: {} }],
        },
        window: {
            location: { origin: "https://example.test" },
            $: { pnCheckout() {} },
            BarcodeDetector: class { detect() { return [{ rawValue: "upi://pay?pa=test&am=50" }]; } },
        },
        MutationObserver: class {
            constructor(callback: () => void) { changed = callback; }
            observe() {}
            disconnect() {}
        },
        Image: class { src = ""; decode() { return Promise.resolve(); } },
    });
    let closes = 0;
    let handoffs = 0;
    const dispose = await openWorldlineCheckout({ paymentMode: "UPI", totalamount: "50.00" }, () => closes++, {
        upiAppButtons: true,
        onAppHandoff: () => handoffs++,
    });
    changed();
    await setImmediate();
    await setImmediate();
    sheet.onHandoff!();
    sheet.onHandoff!(); // a second app after coming back
    assert.equal(handoffs, 2);
    assert.equal(closes, 0);
    dispose();
    sheet.onHandoff!();
    assert.equal(handoffs, 2);
});

test("only abort codes signal cancellation and a duplicate callback is ignored", async (t) => {
    let respond!: (result?: unknown) => void;
    checkoutBrowser(t, {
        navigator: { userAgent: IPHONE },
        document: {
            createElement: () => ({}),
            head: { appendChild: (script: HTMLScriptElement) => queueMicrotask(() => script.onload?.(new Event("load"))) },
        },
        window: {
            location: { origin: "https://example.test" },
            $: { pnCheckout({ consumerData }: { consumerData: { responseHandler: typeof respond } }) {
                respond = consumerData.responseHandler;
            } },
        },
    });
    for (const statusCode of ["0392", "0397", "0399", "0300", "0398", undefined]) {
        const results: boolean[] = [];
        await openWorldlineCheckout({}, cancelled => results.push(cancelled));
        respond({ paymentMethod: { paymentTransaction: { statusCode } } });
        respond();
        assert.deepEqual(results, [statusCode === "0392" || statusCode === "0397"]);
    }
});
