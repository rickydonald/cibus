// Loads Worldline Checkout.js (it needs Worldline's own jQuery) and opens it
// with the request the backend signed in fccheckout.jsp.
const JQUERY_URL = "https://www.paynimo.com/paynimocheckout/client/lib/jquery.min.js";
const CHECKOUT_URL = "https://www.paynimo.com/paynimocheckout/server/lib/checkout.js";

import { guardLeaveWarning, isAndroidDevice, isIosDevice, upiAppLinks, type UpiAppLink, type UpiPlatform } from "./upi-app-links.ts";

type PnCheckout = (request: Record<string, unknown>) => void;
type CheckoutWindow = Window & { $?: { pnCheckout?: PnCheckout } };

const loaded = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
    let promise = loaded.get(src);
    if (!promise) {
        promise = new Promise<void>((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.async = false;
            script.onload = () => resolve();
            script.onerror = () => {
                loaded.delete(src);
                script.remove();
                reject(new Error(`Failed to load ${src}`));
            };
            document.head.appendChild(script);
        });
        loaded.set(src, promise);
    }
    return promise;
}

/**
 * For merchant L1120193, Worldline's "UPI" mode only shows pay-by-app on Android
 * (iOS intent is off and no UPI-ID bank is set up), so it is empty on iPhone and
 * desktop. Its Scan & Pay mode ("MVISA") shows the UPI QR instead. paymentMode
 * is not part of the signed token, so it can be switched here. With our app panel
 * on, Android gets the QR too, and the panel adds pay-by-app on top of it.
 */
export function upiCheckoutMode(mode: unknown, userAgent: string, appPanel = false): unknown {
    return mode === "UPI" && (appPanel || !isAndroidDevice(userAgent)) ? "MVISA" : mode;
}

function upiPlatform(): UpiPlatform | null {
    if (isAndroidDevice(navigator.userAgent)) return "android";
    return isIosDevice(navigator.userAgent, navigator.maxTouchPoints) ? "ios" : null;
}

/**
 * Opens Checkout. On payment Worldline posts to `checkout.returnUrl`, which
 * navigates the page away; `onClose` runs if the user closes the sheet or
 * Checkout reports back without navigating. `onAppHandoff` runs each time an
 * iPhone user leaves for a UPI app (or saves the QR); Checkout stays open.
 */
export async function openWorldlineCheckout(
    checkout: Record<string, unknown>,
    onClose: (cancelled: boolean) => void,
    options: { upiAppButtons?: boolean; isActive?: () => boolean; onAppHandoff?: () => void } = {},
): Promise<() => void> {
    guardLeaveWarning();
    await loadScript(JQUERY_URL);
    if (options.isActive?.() === false) return () => {};
    await loadScript(CHECKOUT_URL);
    if (options.isActive?.() === false) return () => {};
    const pnCheckout = (window as CheckoutWindow).$?.pnCheckout;
    if (typeof pnCheckout !== "function") throw new Error("Worldline Checkout is unavailable");

    let closed = false;
    const platform = options.upiAppButtons && checkout.paymentMode === "UPI" ? upiPlatform() : null;
    function onHandoff() {
        if (!closed && platform === "ios") options.onAppHandoff?.();
    }
    function dispose() {
        if (closed) return;
        closed = true;
        stopUpiApps?.();
    }
    function finish(cancelled: boolean) {
        if (closed) return;
        dispose();
        onClose(cancelled);
    }
    const stopUpiApps = platform
        ? watchUpiQrForApps(String(checkout.totalamount ?? ""), platform, onHandoff, () => finish(true))
        : null;

    // Saved cards/UPI need the consumerId the backend signed into the token.
    const expressPay = typeof checkout.consumerId === "string" && checkout.consumerId !== "";
    try {
        pnCheckout({
            features: {
                enableAbortResponse: true,
                showPGResponseMsg: false,
                enableExpressPay: expressPay,
                enableInstrumentDeRegistration: expressPay,
            },
            consumerData: {
                ...checkout,
                merchantLogoUrl: new URL("/icons/192.png", window.location.origin).href,
                paymentMode: upiCheckoutMode(checkout.paymentMode, navigator.userAgent, platform !== null),
                responseHandler(response?: { paymentMethod?: { paymentTransaction?: { statusCode?: string } } }) {
                    const code = response?.paymentMethod?.paymentTransaction?.statusCode;
                    // Worldline user abort / abort. The backend still decides settlement.
                    finish(code === "0392" || code === "0397");
                },
                customStyle: {
                    PRIMARY_COLOR_CODE: "#e1320e",
                    SECONDARY_COLOR_CODE: "#FFFFFF",
                    BUTTON_COLOR_CODE_1: "#e1320e",
                    BUTTON_COLOR_CODE_2: "#FFFFFF",
                },
            },
        });
    } catch (error) {
        dispose();
        throw error;
    }
    return dispose;
}

// ---------------------------------------------------------------------------
// Experimental (PUBLIC_UPI_APP_BUTTONS=true): iPhone and Android pay-by-app on top of
// Worldline's UPI QR. Worldline has iOS intent switched off for this merchant,
// so we decode the QR's upi://pay link and offer the app's own iPhone address.
// shortcut: relies on Checkout's undocumented DOM (.scanBtn, img.upiQrImage)
// and on apps accepting a QR-mode (mode=01) link; drop this once Worldline
// enables iOSIntentSupported for L1120193.

async function decodeQrImage(src: string): Promise<string | null> {
    const img = new Image();
    img.src = src;
    await img.decode();
    const Detector = (window as Window & {
        BarcodeDetector?: new (o: { formats: string[] }) => {
            detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
        };
    }).BarcodeDetector;
    if (Detector) {
        try {
            const [code] = await new Detector({ formats: ["qr_code"] }).detect(img);
            if (code?.rawValue) return code.rawValue;
        } catch {
            // Fall through to jsQR.
        }
    }
    // Safari has no BarcodeDetector.
    const { default: jsQR } = await import("jsqr");
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(img, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(pixels.data, canvas.width, canvas.height)?.data ?? null;
}

const QR_FILE_NAME = "eat-right-upi-qr.png";

/** Turns Checkout's `data:image/...;base64,` QR into a File for sharing or saving. */
export function dataUrlToFile(dataUrl: string, name: string): File | null {
    const match = /^data:([^;,]+);base64,(.*)$/.exec(dataUrl);
    if (!match) return null;
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], name, { type: match[1] });
}

/** iOS: the share sheet's "Save Image" puts it in Photos. Android: a download, which the gallery picks up. */
function saveQr(qrSrc: string, platform: UpiPlatform): Promise<boolean> {
    const file = platform === "ios" ? dataUrlToFile(qrSrc, QR_FILE_NAME) : null;
    const nav = navigator as Navigator & {
        canShare?: (data: { files: File[] }) => boolean;
        share?: (data: { files: File[] }) => Promise<void>;
    };
    if (file && nav.canShare?.({ files: [file] }) && nav.share) {
        return nav.share({ files: [file] }).then(() => true, () => false);
    }
    const a = document.createElement("a");
    a.href = qrSrc;
    a.download = QR_FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return Promise.resolve(true);
}

type MountedSheet = { app: Record<string, unknown>; unmount: (app: Record<string, unknown>, o: { outro: boolean }) => Promise<void> };
let sheet: MountedSheet | null = null;
let sheetVersion = 0;

function hideUpiApps(outro = true) {
    sheetVersion++;
    const current = sheet;
    sheet = null;
    if (current) void current.unmount(current.app, { outro });
}

// Loaded on demand so this module stays importable from node tests.
async function showUpiApps(
    links: UpiAppLink[],
    upiUri: string,
    qrSrc: string,
    amount: string,
    platform: UpiPlatform,
    onHandoff: () => void,
    onDismiss: () => void,
) {
    const version = sheetVersion;
    const [{ mount, unmount }, { default: UpiAppsSheet }] = await Promise.all([
        import("svelte"),
        import("#lib/components/custom/UpiAppsSheet.svelte"),
    ]);
    if (version !== sheetVersion) return; // QR changed or Checkout closed meanwhile
    const app = mount(UpiAppsSheet, {
        target: document.body,
        intro: true,
        props: { links, upiUri, amount, onHandoff, onSave: qrSrc ? () => saveQr(qrSrc, platform) : undefined, onDismiss },
    });
    sheet = { app, unmount };
}

/** Watches Checkout for the UPI QR; returns a function that stops and removes the panel. */
function watchUpiQrForApps(amount: string, platform: UpiPlatform, onHandoff: () => void, onDismiss: () => void): () => void {
    let clickedScan = false;
    let decodedSrc = "";
    const check = () => {
        const scan = document.querySelector<HTMLElement>(".upiScanner .scanBtn");
        if (!clickedScan && scan && scan.offsetParent !== null) {
            clickedScan = true;
            scan.click();
        }
        const qr = Array.from(document.querySelectorAll<HTMLImageElement>("img.upiQrImage")).find(
            (img) => img.src.startsWith("data:") && img.offsetParent !== null,
        );
        if (!qr) {
            // QR gone (sheet closed or expired): hide the buttons with it.
            if (decodedSrc) hideUpiApps(false);
            decodedSrc = "";
            return;
        }
        if (qr.src === decodedSrc) return;
        // Checkout can reuse the same image node for a different payment reference.
        hideUpiApps(false);
        const version = sheetVersion;
        const source = qr.src;
        decodedSrc = source;
        const src = source.replace(/\s/g, "");
        void decodeQrImage(src)
            .then((value) => {
                if (!value || version !== sheetVersion || qr.src !== source) return;
                const links = upiAppLinks(value, amount, platform);
                // An invalid QR gets an error sheet with no app URI or image to save.
                void showUpiApps(links, links.length ? value.trim() : "", links.length ? src : "",
                    amount, platform, onHandoff, onDismiss);
            })
            .catch(() => undefined);
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style", "class"] });
    return () => {
        decodedSrc = "";
        observer.disconnect();
        hideUpiApps();
    };
}
