import assert from "node:assert/strict";
import test from "node:test";
import { isIosDevice, upiAppLinks } from "../src/lib/client/upi-app-links.ts";

const LINK =
    "upi://pay?pa=merchant@bank&pn=LOYOLA%20COLLEGE%20FOOD%20COURT&mc=5811&tr=ABC123&tn=Purchase&cu=INR&am=1.00&mam=1.00&mode=01";

test("builds one link per iPhone UPI app from Worldline's QR link", () => {
    const links = upiAppLinks(LINK);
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
    const links = upiAppLinks(LINK, "android");
    const rest = LINK.slice("upi://".length);
    assert.equal(links[0].href, `intent://${rest}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`);
    assert.equal(links[1].href, `intent://${rest}#Intent;scheme=upi;package=com.phonepe.app;end`);
    assert.deepEqual(upiAppLinks("javascript:alert(1)", "android"), []);
});

test("rejects anything that is not a complete upi://pay link", () => {
    assert.deepEqual(upiAppLinks("javascript:alert(1)"), []);
    assert.deepEqual(upiAppLinks("https://example.com/pay?pa=x&am=1"), []);
    assert.deepEqual(upiAppLinks("upi://pay?pn=NoPayee&am=1.00"), []);
    assert.deepEqual(upiAppLinks("upi://pay?pa=x@bank"), []);
    assert.deepEqual(upiAppLinks("upi://mandate?pa=x@bank&am=1"), []);
});

test("detects iPhone and iPad but not Android or a Mac", () => {
    assert.equal(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", 5), true);
    assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true);
    assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false);
    assert.equal(isIosDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5), false);
});
