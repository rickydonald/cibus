<!--
    Pay-by-app sheet shown over Worldline Checkout's UPI QR (mounted by
    src/lib/client/worldline-checkout.ts, outside the app's layout).
    Styles are anchored on #cibus-upi-apps so Checkout's own CSS can't win.
-->
<script module lang="ts">
    import { cubicIn, cubicOut, quintOut } from "svelte/easing";

    const reduceMotion = () =>
        typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

    /** Slides the sheet up from below the screen edge. */
    function sheet(_node: Element, { out = false } = {}) {
        return {
            duration: reduceMotion() ? 0 : out ? 220 : 420,
            easing: out ? cubicIn : quintOut,
            css: (t: number) => `transform: translateY(${(1 - t) * 105}%)`,
        };
    }

    /**
     * Collapses height, padding and opacity, for minimise / show apps. Spacing
     * must be padding, not a child's margin: overflow:hidden stops margins
     * collapsing through, which made the sheet jump at the start and end.
     */
    function fold(node: Element) {
        const style = getComputedStyle(node);
        const height = (node as HTMLElement).offsetHeight;
        const top = parseFloat(style.paddingTop);
        const bottom = parseFloat(style.paddingBottom);
        return {
            duration: reduceMotion() ? 0 : 280,
            easing: cubicOut,
            css: (t: number) =>
                `overflow: hidden; height: ${t * height}px; padding-top: ${t * top}px; padding-bottom: ${t * bottom}px; opacity: ${Math.min(1, t * 1.6)}`,
        };
    }

    /** App icons rise in one after another. */
    function rise(_node: Element, { delay = 0 } = {}) {
        return {
            delay: reduceMotion() ? 0 : delay,
            duration: reduceMotion() ? 0 : 320,
            easing: cubicOut,
            css: (t: number) => `opacity: ${t}; transform: translateY(${(1 - t) * 10}px) scale(${0.92 + t * 0.08})`,
        };
    }

    /**
     * One tap = one action. Over Checkout's live QR countdown, iOS treats the
     * first tap as a hover and swallows the click, so act on touchend (still a
     * user gesture for share and app links) and keep click for mouse and keyboard.
     */
    function tap(node: HTMLElement, action: () => void) {
        let startX = 0;
        let startY = 0;
        const start = (event: TouchEvent) => {
            startX = event.touches[0].clientX;
            startY = event.touches[0].clientY;
        };
        const end = (event: TouchEvent) => {
            const touch = event.changedTouches[0];
            if (Math.abs(touch.clientX - startX) > 10 || Math.abs(touch.clientY - startY) > 10) return;
            event.preventDefault(); // no synthetic click afterwards
            action();
        };
        const click = (event: MouseEvent) => {
            event.preventDefault();
            action();
        };
        node.addEventListener("touchstart", start, { passive: true });
        node.addEventListener("touchend", end);
        node.addEventListener("click", click);
        return {
            update(next: () => void) {
                action = next;
            },
            destroy() {
                node.removeEventListener("touchstart", start);
                node.removeEventListener("touchend", end);
                node.removeEventListener("click", click);
            },
        };
    }
</script>

<script lang="ts">
    import { CheckIcon, ChevronDownIcon, DownloadIcon, LayoutGridIcon } from "@lucide/svelte";
    import { openUpiApp, type UpiAppLink } from "#lib/client/upi-app-links.ts";

    let {
        links,
        upiUri,
        amount,
        onHandoff,
        onSave,
        onDismiss,
    }: {
        links: UpiAppLink[];
        upiUri: string;
        amount: string;
        onHandoff: () => void;
        onSave?: () => Promise<boolean>;
        onDismiss: () => void;
    } = $props();

    let minimised = $state(false);
    let saved = $state(false);
    let waiting = $state(false);
    let failedLogos = $state<string[]>([]);

    const title = $derived.by(() => {
        const value = Number(amount);
        return Number.isFinite(value) && value > 0 ? `Pay ₹${value.toFixed(2)} with UPI` : "Pay with a UPI app";
    });

    function open(href: string) {
        waiting = true;
        onHandoff();
        openUpiApp(href);
    }

    function save() {
        void onSave?.().then((ok) => {
            if (ok) {
                saved = true;
                onHandoff();
            }
        });
    }
</script>

{#if !links.length}
    <div id="cibus-upi-apps" class="invalid-qr" role="alert">
        <strong>Unable to verify the QR payment amount</strong>
        <p>Do not pay with this code. Close checkout and check your wallet before trying again.</p>
        <button type="button" class="cancel" use:tap={onDismiss}>Close checkout</button>
    </div>
{:else}
<div id="cibus-upi-apps" role="dialog" aria-label="Pay with a UPI app" in:sheet out:sheet={{ out: true }}>
    <button
        type="button"
        class="top"
        aria-expanded={!minimised}
        aria-label={minimised ? "Show UPI apps" : "Minimise UPI apps"}
        use:tap={() => (minimised = !minimised)}
    >
        <span class="handle"></span>
        <span class="head">
            <span class="heading">
                <span class="title">{title}</span>
                {#if !minimised}
                    <span class="sub" transition:fold>
                        {saved
                            ? "Open your UPI app and choose Scan from gallery."
                            : waiting
                              ? "Waiting for your payment. This updates on its own, or pick another app."
                              : "Approve in the app, then come back here."}
                    </span>
                {/if}
            </span>
            <span class="toggle">
                <span class="toggle-label">{minimised ? "Show apps" : "Minimise"}</span>
                <span class="chev" class:up={minimised}><ChevronDownIcon size={16} /></span>
            </span>
        </span>
    </button>

    {#if !minimised}
        <div class="body" transition:fold>
            <div class="apps">
                {#each links as link, i (link.name)}
                    <a class="app" href={link.href} use:tap={() => open(link.href)} in:rise|global={{ delay: 120 + i * 45 }}>
                        <span class="icon">
                            {#if failedLogos.includes(link.name)}
                                <span class="mark">{link.name.charAt(0)}</span>
                            {:else}
                                <img
                                    class="logo"
                                    data-fit={link.fit}
                                    src={link.logo}
                                    alt=""
                                    onerror={() => (failedLogos = [...failedLogos, link.name])}
                                />
                            {/if}
                        </span>
                        <span>{link.name}</span>
                    </a>
                {/each}
            </div>

            <div class="more">
                <!-- Any other installed UPI app: Android shows its chooser; iOS picks one itself. -->
                <a class="alt" href={upiUri} use:tap={() => open(upiUri)}>
                    <LayoutGridIcon size={17} aria-hidden="true" />
                    <span>Other UPI app</span>
                </a>
                <button type="button" class="alt" class:done={saved} use:tap={save}>
                    {#key saved}
                        <span class="alt-icon" in:rise>
                            {#if saved}<CheckIcon size={17} aria-hidden="true" />{:else}<DownloadIcon size={17} aria-hidden="true" />{/if}
                        </span>
                    {/key}
                    <span>{saved ? "QR saved" : "Save QR"}</span>
                </button>
            </div>

            <button type="button" class="cancel" use:tap={onDismiss}>Cancel payment</button>
        </div>
    {/if}
</div>
{/if}

<style>
    #cibus-upi-apps.invalid-qr {
        top: 0;
        display: grid;
        align-content: center;
        gap: 12px;
        text-align: center;
        border-radius: 0;
    }
    #cibus-upi-apps {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 2147483647;
        box-sizing: border-box;
        padding: 12px 24px calc(20px + env(safe-area-inset-bottom));
        background: #fff;
        color: #1c1917;
        border-radius: 28px 28px 0 0;
        box-shadow: 0 -8px 32px rgba(28, 25, 23, 0.16);
        font: 500 14px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
        will-change: transform;
    }
    #cibus-upi-apps * {
        box-sizing: border-box;
        touch-action: manipulation;
    }
    #cibus-upi-apps .top {
        display: block;
        width: 100%;
        margin: 0;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
    }
    #cibus-upi-apps .top:focus-visible {
        outline: 2px solid #e1320e;
        outline-offset: 4px;
        border-radius: 12px;
    }
    #cibus-upi-apps .handle {
        display: block;
        width: 36px;
        height: 4px;
        margin: 0 auto 16px;
        border-radius: 2px;
        background: #e7e5e4;
    }
    #cibus-upi-apps .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
    }
    #cibus-upi-apps .heading {
        display: block;
        min-width: 0;
    }
    #cibus-upi-apps .title {
        display: block;
        font-size: 18px;
        font-weight: 700;
        letter-spacing: -0.01em;
    }
    #cibus-upi-apps .sub {
        display: block;
        padding-top: 4px;
        font-size: 13px;
        color: #78716c;
    }
    #cibus-upi-apps .toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
        height: 34px;
        padding: 0 10px 0 14px;
        border-radius: 999px;
        background: #f5f5f4;
        color: #44403c;
        font-size: 13px;
        font-weight: 600;
        white-space: nowrap;
        transition: background-color 0.15s, transform 0.15s;
    }
    #cibus-upi-apps .top:active .toggle {
        background: #e7e5e4;
        transform: scale(0.96);
    }
    #cibus-upi-apps .chev {
        display: inline-flex;
        transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #cibus-upi-apps .chev.up {
        transform: rotate(180deg);
    }
    #cibus-upi-apps .body {
        padding-top: 24px;
    }
    #cibus-upi-apps .apps {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin: 0 -4px;
    }
    #cibus-upi-apps .app {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 4px 0;
        border-radius: 16px;
        color: #1c1917;
        text-decoration: none;
        font-size: 12px;
        font-weight: 600;
        text-align: center;
        -webkit-tap-highlight-color: transparent;
    }
    #cibus-upi-apps .app:focus-visible,
    #cibus-upi-apps .cancel:focus-visible,
    #cibus-upi-apps .alt:focus-visible {
        outline: 2px solid #e1320e;
        outline-offset: 2px;
    }
    #cibus-upi-apps .icon {
        display: grid;
        place-items: center;
        width: 60px;
        height: 60px;
        overflow: hidden;
        border-radius: 18px;
        background: #fff;
        box-shadow: 0 0 0 1px rgba(28, 25, 23, 0.08), 0 2px 8px rgba(28, 25, 23, 0.08);
        transition: transform 0.15s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.15s;
    }
    #cibus-upi-apps .app:active .icon {
        transform: scale(0.92);
        box-shadow: 0 0 0 1px rgba(28, 25, 23, 0.08);
    }
    #cibus-upi-apps .logo {
        display: block;
        object-fit: contain;
    }
    #cibus-upi-apps .logo[data-fit="wordmark"] {
        width: 46px;
        height: 24px;
    }
    #cibus-upi-apps .logo[data-fit="banner"] {
        width: 64px;
        height: 26px;
    }
    #cibus-upi-apps .logo[data-fit="mark"] {
        width: 44px;
        height: 44px;
    }
    #cibus-upi-apps .logo[data-fit="fill"] {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    #cibus-upi-apps .mark {
        display: grid;
        place-items: center;
        width: 100%;
        height: 100%;
        background: #e1320e;
        color: #fff;
        font-size: 20px;
        font-weight: 700;
    }
    #cibus-upi-apps .more {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 24px;
    }
    #cibus-upi-apps .alt {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 46px;
        padding: 0 10px;
        border: 0;
        border-radius: 999px;
        background: #f5f5f4;
        color: #1c1917;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 0.2s, color 0.2s, transform 0.15s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #cibus-upi-apps .alt:active {
        background: #e7e5e4;
        transform: scale(0.97);
    }
    #cibus-upi-apps .alt.done {
        background: #ecfdf5;
        color: #047857;
    }
    #cibus-upi-apps .alt-icon {
        display: inline-flex;
    }
    #cibus-upi-apps .cancel {
        display: block;
        width: 100%;
        min-height: 46px;
        margin-top: 12px;
        border: 0;
        border-radius: 999px;
        background: none;
        color: #dc2626;
        font: inherit;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 0.15s;
    }
    #cibus-upi-apps .cancel:active {
        background: #fef2f2;
    }

    /* Short screens (iPhone SE): keep the QR above visible. */
    @media (max-height: 700px) {
        #cibus-upi-apps {
            padding-top: 10px;
            padding-bottom: calc(12px + env(safe-area-inset-bottom));
        }
        #cibus-upi-apps .handle {
            margin-bottom: 10px;
        }
        #cibus-upi-apps .sub {
            display: none;
        }
        #cibus-upi-apps .body {
            padding-top: 16px;
        }
        #cibus-upi-apps .app {
            gap: 6px;
            font-size: 11px;
        }
        #cibus-upi-apps .icon {
            width: 50px;
            height: 50px;
            border-radius: 15px;
        }
        #cibus-upi-apps .logo[data-fit="wordmark"] {
            width: 38px;
            height: 20px;
        }
        #cibus-upi-apps .logo[data-fit="banner"] {
            width: 54px;
            height: 22px;
        }
        #cibus-upi-apps .logo[data-fit="mark"] {
            width: 36px;
            height: 36px;
        }
        #cibus-upi-apps .more {
            margin-top: 16px;
        }
        #cibus-upi-apps .alt {
            min-height: 42px;
        }
        #cibus-upi-apps .cancel {
            min-height: 42px;
            margin-top: 6px;
        }
    }
</style>
