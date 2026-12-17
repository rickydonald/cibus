import assert from "node:assert/strict";
import test from "node:test";
import { guardLeaveWarning, isIosDevice, openUpiApp, upiAppLinks } from "../src/lib/client/upi-app-links.ts";

const LINK =
    "upi://pay?pa=merchant@bank&pn=LOYOLA%20COLLEGE%20FOOD%20COURT&mc=5811&tr=ABC123&tn=Purchase&cu=INR&am=1.00&mam=1.00&mode=01";

test("builds one link per iPhone UPI app from Worldline's QR link", () => {
    const links = upiAppLinks(LINK, "1");
    assert.deepEqual(
        links.map((l) => l.name),
        ["Google Pay", "PhonePe", "Paytm", "CRED"],
    );
    const rest = LINK.slice("upi://".length);
    assert.equal(links[0].href, `gpay://upi/${rest}`);
    assert.equal(links[1].href, `phonepe://upi/${rest}`);
    assert.equal(links[2].href, `paytm://${rest}`);
    assert.ok(links.every((l) => l.logo.startsWith("https://www.paynimo.com/")));
});

test("builds Android intent links that open each app's package", () => {
    const links = upiAppLinks(LINK, "1", "android");
    const rest = LINK.slice("upi://".length);
    assert.equal(links[0].href, `intent://${rest}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`);
    assert.equal(links[1].href, `intent://${rest}#Intent;scheme=upi;package=com.phonepe.app;end`);
    assert.deepEqual(upiAppLinks("javascript:alert(1)", "1", "android"), []);
});

test("rejects anything that is not a complete upi://pay link", () => {
    assert.deepEqual(upiAppLinks("javascript:alert(1)", "1"), []);
    assert.deepEqual(upiAppLinks("https://example.com/pay?pa=x&am=1", "1"), []);
    assert.deepEqual(upiAppLinks("upi://pay?pn=NoPayee&am=1.00", "1"), []);
    assert.deepEqual(upiAppLinks("upi://pay?pa=x@bank", "1"), []);
    assert.deepEqual(upiAppLinks("upi://mandate?pa=x@bank&am=1", "1"), []);
});

test("detects iPhone and iPad but not Android or a Mac", () => {
    assert.equal(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", 5), true);
    assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true);
    assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false);
    assert.equal(isIosDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5), false);
});

test("QR amount must match the checkout exactly, including decimal and duplicate fields", () => {
    const qr = "upi://pay?pa=test&am=";
    for (const amount of ["50", "50.0", "50.00"]) {
        assert.equal(upiAppLinks(qr + amount, "50.00").length, 4);
    }
    for (const amount of ["500", "49.99", "50.01", "50.001", "5e1", "50&am=500", "50&AM=500", "50&cu=USD"]) {
        assert.deepEqual(upiAppLinks(qr + amount, "50.00"), []);
    }
    assert.deepEqual(upiAppLinks(qr + "0", "0"), []);
});

test("opening a UPI app skips Checkout's leave warning only briefly", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const page = Object.assign(new EventTarget(), { location: { href: "" } });
    let warned = 0;
    guardLeaveWarning(page as unknown as Window);
    page.addEventListener("beforeunload", () => warned++); // Checkout's, added later
    const leave = () => page.dispatchEvent(new Event("beforeunload"));

    leave();
    assert.equal(warned, 1, "closing the page still warns");

    openUpiApp("intent://pay#Intent;scheme=upi;end", page as unknown as Window);
    assert.equal(page.location.href, "intent://pay#Intent;scheme=upi;end");
    leave();
    assert.equal(warned, 1, "opening an app doesn't warn");

    t.mock.timers.tick(1000);
    leave();
    assert.equal(warned, 2, "the warning is back after the handoff");
});
