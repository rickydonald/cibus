// iPhone UPI app addresses, as listed in Worldline Checkout's own config.json
// (`upiIntent[].appScheme`). Each takes the part of a upi:// link after "upi://".
// On Android the same link goes to the app's package through a Chrome intent URL.
// Logos are the ones Checkout itself shows (config.json `upiIntent[].icon`).
const UPI_LOGO_BASE = "https://www.paynimo.com/paynimocheckout/server/images/upi_logo/";

// `fit` says how the logo sits in a square app-icon tile so all four look the
// same size: "wordmark" (text logo), "banner" (very wide text logo), "mark" (round
// symbol), "fill" (its own icon).
export const UPI_IOS_APPS = [
    { name: "Google Pay", scheme: "gpay://upi/", pkg: "com.google.android.apps.nbu.paisa.user", logo: "googlepay.svg", fit: "wordmark" },
    { name: "PhonePe", scheme: "phonepe://upi/", pkg: "com.phonepe.app", logo: "phonepe.svg", fit: "mark" },
    { name: "Paytm", scheme: "paytm://", pkg: "net.one97.paytm", logo: "paytm.svg", fit: "banner" },
    { name: "CRED", scheme: "credpay://upi/", pkg: "com.dreamplug.androidapp", logo: "cred.png", fit: "fill" },
] as const;

export type UpiPlatform = "ios" | "android";
export type UpiLogoFit = (typeof UPI_IOS_APPS)[number]["fit"];
export type UpiAppLink = { name: string; href: string; logo: string; fit: UpiLogoFit };

// Compare decimal rupees without rounding fractional paise or accepting exponents.
export function samePaymentAmount(actual: string, expected: string): boolean {
    function paise(value: string) {
        if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return "";
        const [whole, fraction = ""] = value.split(".");
        return (whole + fraction.padEnd(2, "0")).replace(/^0+/, "");
    }
    const amount = paise(actual);
    return amount !== "" && amount === paise(expected);
}

/** Turns a `upi://pay?...` link into one link per UPI app; [] for anything else. */
export function upiAppLinks(upiUri: string, expectedAmount: string, platform: UpiPlatform = "ios"): UpiAppLink[] {
    const value = upiUri.trim();
    // Only a real UPI pay link goes into an href; never javascript: or other schemes.
    if (!/^upi:\/\/pay\?/i.test(value)) return [];
    const params = new URLSearchParams(value.slice(value.indexOf("?") + 1));
    let amountCount = 0;
    params.forEach((_, key) => {
        if (key.toLowerCase() === "am") amountCount++;
    });
    if (!params.get("pa") || amountCount !== 1 || !samePaymentAmount(params.get("am") ?? "", expectedAmount)) return [];
    if (params.getAll("cu").some(currency => currency !== "INR")) return [];
    const rest = value.slice("upi://".length);
    return UPI_IOS_APPS.map((app) => ({
        name: app.name,
        href: platform === "android" ? `intent://${rest}#Intent;scheme=upi;package=${app.pkg};end` : app.scheme + rest,
        logo: UPI_LOGO_BASE + app.logo,
        fit: app.fit,
    }));
}

export function isAndroidDevice(userAgent: string): boolean {
    return /Android/i.test(userAgent);
}

/** iPhone, iPod, or iPad (iPadOS reports a Mac user agent but has touch). */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
    return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

let openingApp = false;
let leaveGuarded = false;

/**
 * Worldline Checkout warns "Leave site?" on beforeunload, and Chrome on Android
 * treats an app's intent link as leaving, though the page stays open. Window
 * listeners run in the order added, so call this before Checkout loads: it
 * stops Checkout's warning only while openUpiApp hands off to an app.
 */
export function guardLeaveWarning(target: Window = window): void {
    if (leaveGuarded) return;
    target.addEventListener("beforeunload", (event) => {
        if (openingApp) event.stopImmediatePropagation();
    });
    leaveGuarded = true;
}

export function openUpiApp(href: string, target: Window = window): void {
    openingApp = true;
    setTimeout(() => (openingApp = false), 1000);
    target.location.href = href;
}
