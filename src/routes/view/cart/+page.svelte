<script lang="ts">
    import { goto } from "$app/navigation";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import {
        ArrowLeftIcon,
        ShoppingCart01Icon,
        AlertCircleIcon,
        ReceiptCheckIcon,
        MinusIcon,
        PlusIcon,
        Trash01Icon,
        ChevronRightIcon,
        ArrowRightIcon,
    } from "@untitled-theme/icons-svelte";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { cart, type CartItem } from "#lib/stores/cart.svelte";
    import { availableItemQuantity } from "#lib/cart-quantity.ts";
    import { onMount } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import helpers from "#lib/helpers.ts";
    import { fly, fade } from "svelte/transition";
    import { flip } from "svelte/animate";
    import { contentReveal, collapse } from "#lib/utils/transitions.ts";
    import { toast } from "svelte-sonner";
    import { createCheckoutCartSnapshot } from "#lib/checkout-cart-snapshot.ts";
    import {
        clearPendingOrderCheckout,
        getOrCreatePendingOrderCheckout,
    } from "#lib/client/pending-order-checkout.ts";
    import { normalizeStoreName } from "#lib/utils/display-text.ts";
    import { WalletIcon } from "@lucide/svelte";

    const ALL_STORES_CLOSED_MESSAGE =
        "All food counters are closed. Checkout is unavailable.";

    let isPlacingOrder = $state(false);
    let isWalletLoading = $state(true);
    let isConfirmOpen = $state(false);
    let error = $state("");
    let success = $state("");
    let walletBalance = $state<number | null>(null);
    let areAllStoresClosed = $state(false);
    let closedOutletIds = $state<Set<number>>(new Set());

    const checkoutAvailabilityMessage = $derived.by(() => {
        if (areAllStoresClosed) return ALL_STORES_CLOSED_MESSAGE;

        const closedStoreNames = Array.from(
            new Set(
                cart.items
                    .filter((item) => closedOutletIds.has(item.outletid))
                    .map((item) => normalizeStoreName(item.outletname)),
            ),
        );
        if (closedStoreNames.length === 0) return "";
        if (closedStoreNames.length === 1) {
            return `${closedStoreNames[0]} is closed. Remove its items to continue.`;
        }
        return "Some counters are closed. Remove their items to continue.";
    });

    const hasInsufficientBalance = $derived(
        walletBalance !== null && cart.totalAmount > walletBalance,
    );
    const rechargeShortfall = $derived(
        walletBalance === null
            ? 0
            : Number(Math.max(cart.totalAmount - walletBalance, 0).toFixed(2)),
    );
    const balanceAfterOrder = $derived(
        walletBalance === null
            ? null
            : Number(Math.max(walletBalance - cart.totalAmount, 0).toFixed(2)),
    );
    const walletCoveragePercent = $derived(
        walletBalance === null || cart.totalAmount <= 0
            ? 0
            : Math.min(
                  100,
                  Math.max(0, (walletBalance / cart.totalAmount) * 100),
              ),
    );
    const walletSpendPercent = $derived(
        walletBalance === null || walletBalance <= 0
            ? 0
            : Math.min(
                  100,
                  Math.max(0, (cart.totalAmount / walletBalance) * 100),
              ),
    );

    const grouped = $derived(cart.groupedByOutlet);

    // Distinct counters in the cart — drives the header subtitle.
    const counterCount = $derived(Object.keys(grouped).length);

    function outletUnitCount(items: CartItem[]) {
        return items.reduce((sum, item) => sum + item.qty, 0);
    }

    function formatAmount(amount: number | null) {
        if (amount === null || Number.isNaN(amount)) return "--";
        return amount.toFixed(2);
    }

    async function getWalletBalance(): Promise<number | null> {
        isWalletLoading = true;
        error = "";

        try {
            const response = await fetchEatRight("/api/v1/account/show");
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode)) {
                    return null;
                }

                error = data.error ?? "Unable to load wallet balance.";
                return null;
            }

            walletBalance = Number(data.walletBalance ?? 0);
            const outlets = (
                Array.isArray(data.outlets) ? data.outlets : []
            ) as unknown[];
            const nextClosedOutletIds = new Set<number>();
            for (const outlet of outlets) {
                if (
                    outlet === null ||
                    typeof outlet !== "object" ||
                    (outlet as { isClosed?: unknown }).isClosed !== true
                ) {
                    continue;
                }

                const outletId = Number((outlet as { id?: unknown }).id);
                if (Number.isSafeInteger(outletId) && outletId > 0) {
                    nextClosedOutletIds.add(outletId);
                }
            }
            closedOutletIds = nextClosedOutletIds;
            areAllStoresClosed =
                outlets.length === 0 ||
                outlets.every(
                    (outlet) =>
                        outlet !== null &&
                        typeof outlet === "object" &&
                        (outlet as { isClosed?: unknown }).isClosed === true,
                );
            return walletBalance;
        } catch {
            error = "Unable to load wallet balance.";
            return null;
        } finally {
            isWalletLoading = false;
        }
    }

    onMount(() => {
        void getWalletBalance();
    });

    function openOrderConfirmation() {
        error = "";
        success = "";

        if (checkoutAvailabilityMessage) {
            error = checkoutAvailabilityMessage;
            toast.error(error);
            return;
        }

        if (isWalletLoading) {
            error = "Checking wallet balance. Please wait.";
            return;
        }

        if (hasInsufficientBalance) {
            error = "Insufficient Eat Right wallet balance.";
            isConfirmOpen = true;
            return;
        }

        isConfirmOpen = true;
    }

    async function placeOrder() {
        if (isPlacingOrder || cart.items.length === 0) return;
        if (checkoutAvailabilityMessage) {
            error = checkoutAvailabilityMessage;
            isConfirmOpen = false;
            toast.error(error);
            return;
        }
        if (!cart.userId) {
            error = "Your account session is still loading. Please try again.";
            return;
        }
        if (hasInsufficientBalance) {
            error = "Insufficient Eat Right wallet balance.";
            isConfirmOpen = false;
            return;
        }

        isPlacingOrder = true;
        error = "";
        success = "";

        try {
            const checkoutId = getOrCreatePendingOrderCheckout(
                cart.userId,
                createCheckoutCartSnapshot(cart.items),
            );
            const response = await fetchEatRight("/api/v1/order", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    cart: cart.items,
                    checkoutId,
                }),
            });
            const responseText = await response.text();
            let data: Record<string, unknown>;
            try {
                data = JSON.parse(responseText) as Record<string, unknown>;
            } catch {
                error = response.ok
                    ? "EatRight returned an invalid checkout response."
                    : `Checkout service failed with HTTP ${response.status}.`;
                return;
            }

            if (!response.ok || data.error) {
                if (
                    await redirectIfEatRightConnectRequired(
                        typeof data.errorCode === "string"
                            ? data.errorCode
                            : undefined,
                    )
                ) {
                    return;
                }

                error =
                    typeof data.error === "string"
                        ? data.error
                        : "Unable to place your order.";
                return;
            }

            // Captured before the cart is emptied — the confirmation page
            // shows these in its celebration while the receipt loads.
            const placedCounters = Array.isArray(data.orders)
                ? data.orders.length
                : 1;
            const placedTotal =
                typeof data.grandTotal === "number" && data.grandTotal > 0
                    ? data.grandTotal
                    : cart.totalAmount;
            const placedItems = cart.totalItems;

            const placedUserId = cart.userId;
            await goto(
                typeof data.redirectUrl === "string"
                    ? data.redirectUrl
                    : "/view/history",
                {
                    state: {
                        orderPlaced: {
                            total: placedTotal,
                            counters: Math.max(placedCounters, 1),
                            items: placedItems,
                        },
                    },
                },
            );

            // Keep the completed cart rendered behind the placing-order veil
            // until navigation has finished. Clearing it earlier briefly shows
            // the empty-cart screen on slower connections.
            clearPendingOrderCheckout(placedUserId);
            cart.clear();
        } catch {
            error = "Unable to reach EatRight. Please try again.";
        } finally {
            isPlacingOrder = false;
        }
    }

    function gotoWalletWithShortAmount() {
        if (hasInsufficientBalance) {
            goto(`/view/wallet?shortAmount=${btoa(String(rechargeShortfall))}`);
        }
    }

    // Touch + mouse instead of pointer events: iOS 12 has no PointerEvent.
    function longpress(handler: () => void, ms = 500): Attachment<HTMLElement> {
        return (node) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const start = () => {
                clearTimeout(timer);
                timer = setTimeout(handler, ms);
            };
            const cancel = () => clearTimeout(timer);
            const noMenu = (event: Event) => event.preventDefault();
            const starts = ["touchstart", "mousedown"];
            const cancels = ["touchend", "touchmove", "touchcancel", "mouseup", "mouseleave"];

            for (const type of starts) node.addEventListener(type, start, { passive: true });
            for (const type of cancels) node.addEventListener(type, cancel, { passive: true });
            node.addEventListener("contextmenu", noMenu);
            return () => {
                cancel();
                for (const type of starts) node.removeEventListener(type, start);
                for (const type of cancels) node.removeEventListener(type, cancel);
                node.removeEventListener("contextmenu", noMenu);
            };
        };
    }
</script>

<div class="min-h-screen text-ink antialiased">
    <!-- Header Bar -->
    <div class="page-header">
        <div
            class="safe-top-offset flex items-center gap-3 px-5 py-4 max-w-md mx-auto lg:max-w-lg"
        >
            <button
                onclick={() => goto("/view/home")}
                class="icon-btn"
                aria-label="Go back"
            >
                <ArrowLeftIcon class="h-5 w-5 text-ink-muted" />
            </button>

            <div class="min-w-0 flex-1">
                <h1 class="text-2xl font-bold tracking-tight text-ink">Cart</h1>
                <p class="text-xs text-ink-muted font-medium mt-0.5">
                    {#if cart.items.length === 0}
                        Nothing added yet
                    {:else}
                        {cart.totalItems}
                        {cart.totalItems === 1
                            ? "item"
                            : "items"}{#if counterCount > 1}
                            · {counterCount} counters{/if}
                    {/if}
                </p>
            </div>

            <div class="flex items-center gap-2">
                {#if isWalletLoading}
                    <div
                        class="h-9 w-24 animate-pulse rounded-circle bg-line"
                        aria-label="Verifying balance"
                    ></div>
                {:else}
                    <a
                        href="/view/wallet"
                        class="flex items-center gap-2 rounded-circle py-1.5 pl-1.5 pr-3.5 bg-surface border border-line shadow-card transition-all hover:border-primary/30 active:scale-95"
                        aria-label="Open wallet"
                    >
                        <span
                            class="grid h-6 w-6 place-items-center rounded-circle bg-primary-soft"
                        >
                            <WalletIcon class="h-3.5 w-3.5 text-primary-ink" />
                        </span>
                        <span
                            class="text-sm font-semibold text-ink font-mono tabular-nums"
                        >
                            ₹{formatAmount(walletBalance)}
                        </span>
                    </a>
                {/if}
            </div>
        </div>
    </div>

    <!-- Scroll Container -->
    <div
        class="px-5 pt-4 max-w-md mx-auto lg:max-w-lg"
        style="padding-bottom: max(env(safe-area-inset-bottom), 168px)"
    >
        {#if error}
            <div
                class="mb-4 flex items-start gap-2.5 rounded-2xl border border-danger/10 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
                in:fly={{ duration: 150, y: -8 }}
            >
                <AlertCircleIcon class="h-4 w-4 mt-0.5 shrink-0" />
                <span>{error}</span>
            </div>
        {/if}

        {#if cart.items.length === 0}
            <div
                class="flex min-h-[62vh] flex-col items-center justify-center text-center"
                in:contentReveal={{ duration: 240 }}
            >
                <div
                    class="mb-5 grid h-20 w-20 place-items-center rounded-circle bg-surface border border-line shadow-card"
                >
                    <ShoppingCart01Icon class="h-9 w-9 text-ink-faint" />
                </div>
                <h2 class="text-lg font-semibold tracking-tight text-ink">
                    Your cart is empty
                </h2>
                <p
                    class="mt-1.5 max-w-xs text-sm text-ink-muted leading-relaxed"
                >
                    Browse the available food counters to fill your tray.
                </p>
                <a
                    href="/view/home"
                    class="btn-primary mt-6 rounded-circle px-6 py-3 text-sm shadow-md shadow-primary/20"
                >
                    Browse Counters
                    <ChevronRightIcon class="h-4 w-4" />
                </a>
            </div>
        {:else}
            <div
                class="flex flex-col gap-4"
                in:contentReveal={{ duration: 240 }}
            >
                {#each Object.entries(grouped) as [outlet, items] (outlet)}
                    {@const outletItems = items ?? []}
                    {@const unitCount = outletUnitCount(outletItems)}
                    {@const outletClosed = closedOutletIds.has(
                        outletItems[0].outletid,
                    )}
                    <div
                        class="card overflow-hidden rounded-[28px]"
                        out:collapse={{ duration: 320 }}
                        animate:flip={{ duration: 320 }}
                    >
                        <!-- Brand Section Header -->
                        <div
                            class="flex items-center gap-3 border-b border-line bg-canvas/50 px-4 py-3.5"
                        >
                            <div
                                class="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-soft border border-primary/10"
                            >
                                <img
                                    src={helpers.mapStoreIcon(
                                        String(outletItems[0].shopno),
                                    )}
                                    alt={normalizeStoreName(outlet)}
                                    class="h-8 w-8 object-contain"
                                />
                            </div>
                            <div class="min-w-0 flex-1">
                                <h2
                                    class="truncate text-base font-semibold tracking-tight text-ink"
                                >
                                    {normalizeStoreName(outlet)}
                                </h2>
                                <p
                                    class="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint"
                                >
                                    Counter {outletItems[0].shopno} · {unitCount}
                                    {unitCount === 1 ? "item" : "items"}
                                </p>
                            </div>
                            {#if outletClosed}
                                <span
                                    class="shrink-0 rounded-circle bg-danger-soft px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-danger"
                                >
                                    Closed
                                </span>
                            {/if}
                            <button
                                onclick={() => {
                                    cart.removeByOutlet(outlet);
                                    toast.success(
                                        "Cleared " + normalizeStoreName(outlet),
                                    );
                                }}
                                class="grid h-8 w-8 shrink-0 place-items-center rounded-circle text-ink-faint transition-colors hover:bg-danger-soft hover:text-danger active:scale-90"
                                aria-label={`Clear all items from ${normalizeStoreName(outlet)}`}
                            >
                                <!-- Inherits currentColor so the button's
                                     ink-faint → danger hover actually lands. -->
                                <Trash01Icon class="h-4.5 w-4.5" />
                            </button>
                        </div>

                        <!-- Individual Menu List Rows -->
                        <div class="divide-y divide-line/70 px-4">
                            {#each outletItems as item (item.id + "-" + item.outletid)}
                                {@const atMax =
                                    item.qty >=
                                    availableItemQuantity(item.available_qty)}
                                <div
                                    class="flex items-center gap-3 py-4"
                                    out:collapse={{ duration: 260 }}
                                    animate:flip={{ duration: 260 }}
                                >
                                    <div class="min-w-0 flex-1">
                                        <h3
                                            class="text-[15px] font-semibold text-ink leading-snug wrap-break-word pr-1"
                                        >
                                            {item.itemname}
                                        </h3>
                                        <p
                                            class="mt-1 text-xs text-ink-faint font-medium font-mono tabular-nums"
                                        >
                                            ₹{item.amount} each
                                        </p>
                                    </div>

                                    <!-- Quantity stepper — quiet outlined pill;
                                         minus becomes a delete affordance at the
                                         last unit, plus carries a soft accent. -->
                                    <div
                                        class="flex h-9 shrink-0 items-center gap-0.5 rounded-circle border border-line bg-canvas p-1"
                                    >
                                        <button
                                            class="grid h-7 w-7 place-items-center rounded-circle transition-all active:scale-90 {item.qty ===
                                            1
                                                ? 'text-danger hover:bg-danger-soft'
                                                : 'text-primary-ink hover:bg-surface hover:text-ink'}"
                                            onclick={() =>
                                                cart.remove(
                                                    item.id,
                                                    item.outletid,
                                                )}
                                            aria-label={item.qty === 1
                                                ? `Remove ${item.itemname}`
                                                : `Decrease ${item.itemname}`}
                                        >
                                            {#if item.qty === 1}
                                                <Trash01Icon class="h-4 w-4" />
                                            {:else}
                                                <MinusIcon
                                                    class="h-4 w-4"
                                                    stroke-width="2.5"
                                                />
                                            {/if}
                                        </button>

                                        <span
                                            class="w-6 text-center text-sm font-bold text-ink font-mono tabular-nums"
                                        >
                                            {item.qty}
                                        </span>

                                        <button
                                            class="grid h-7 w-7 place-items-center rounded-circle transition-all text-ink-muted hover:bg-surface active:scale-90 disabled:text-ink-faint disabled:opacity-40"
                                            onclick={() =>
                                                cart.add({
                                                    id: item.id,
                                                    itemname: item.itemname,
                                                    amount: item.amount,
                                                    outletid: item.outletid,
                                                    outletname: item.outletname,
                                                    shopno: item.shopno,
                                                    available_qty:
                                                        item.available_qty,
                                                })}
                                            disabled={atMax || outletClosed}
                                            aria-label={`Add one ${item.itemname}`}
                                        >
                                            <PlusIcon
                                                class="h-4 w-4"
                                                stroke-width="2.5"
                                            />
                                        </button>
                                    </div>

                                    <div
                                        class="w-16 shrink-0 text-right text-[15px] font-bold text-ink font-mono tabular-nums"
                                    >
                                        ₹{item.amount * item.qty}
                                    </div>
                                </div>
                            {/each}
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>

    <!-- Order Bar Summary Footer -->
    {#if cart.items.length > 0}
        <div
            class="pointer-events-none fixed bottom-0 left-0 right-0 z-40 lg:left-68"
            style="padding-right: var(--safe-area-inset-right); padding-bottom: var(--safe-area-inset-bottom); padding-left: var(--safe-area-inset-left);"
        >
            <!-- Floating pill: the wrapper lets taps through to the list; only the button catches them. -->
            <div class="mx-auto max-w-md px-4 pb-5 lg:max-w-lg">
                <button
                    class={`pointer-events-auto flex h-14 w-full items-center justify-between gap-3 rounded-circle pl-6 pr-5.5 text-base font-bold transition-[background-color,opacity,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none ${
                        checkoutAvailabilityMessage
                            ? "border border-line-strong bg-canvas text-ink-muted shadow-[0_10px_24px_-12px_rgba(28,25,23,0.25)]"
                            : "bg-primary text-white shadow-[0_14px_32px_-10px_rgba(225,50,14,0.55),0_2px_6px_rgba(28,25,23,0.12)] hover:bg-primary-strong disabled:opacity-60"
                    }`}
                    onclick={openOrderConfirmation}
                    disabled={isPlacingOrder ||
                        isWalletLoading ||
                        checkoutAvailabilityMessage !== ""}
                >
                    {#if isPlacingOrder}
                        <span
                            class="flex w-full items-center justify-center gap-2"
                        >
                            <Spinner size={18} />
                            Placing order…
                        </span>
                    {:else if areAllStoresClosed}
                        <span class="w-full text-center">Stores closed</span>
                    {:else if checkoutAvailabilityMessage}
                        <span class="w-full text-center">
                            Remove closed items
                        </span>
                    {:else}
                        <span>Review payment</span>
                        <span class="flex items-center gap-2.5">
                            <span
                                class="font-mono text-xl font-semibold tabular-nums"
                            >
                                ₹{cart.totalAmount}
                            </span>
                            <ArrowRightIcon
                                class="h-[18px] w-[18px]"
                                stroke-width="2.5"
                            />
                        </span>
                    {/if}
                </button>
            </div>
        </div>
    {/if}

    <!-- Order Confirmation Sheet -->
    {#if isConfirmOpen}
        <div
            class="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-sm sm:items-center sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-order-title"
            in:fade={{ duration: 150 }}
            out:fade={{ duration: 150 }}
        >
            <button
                class="absolute inset-0 cursor-default"
                onclick={() => {
                    isConfirmOpen = false;
                }}
                aria-label="Dismiss modal"
            ></button>

            <div
                class="relative flex max-h-[92vh] max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[32px] border border-line bg-surface shadow-float sm:rounded-[32px]"
                in:fly={{ duration: 220, y: 80 }}
                out:fly={{ duration: 160, y: 80 }}
            >
                <div class="flex justify-center pt-3 sm:hidden">
                    <div class="h-1 w-10 rounded-circle bg-line"></div>
                </div>

                <div
                    class="overflow-y-auto px-6 pb-5 pt-5 text-center sm:px-8 sm:pt-8"
                >
                    <div
                        class="mx-auto flex h-13 w-13 items-center justify-center rounded-2xl {hasInsufficientBalance
                            ? 'bg-warning-soft text-warning'
                            : 'bg-primary-soft text-primary-ink'}"
                    >
                        {#if hasInsufficientBalance}
                            <WalletIcon class="h-5 w-5" />
                        {:else}
                            <ReceiptCheckIcon class="h-5 w-5" />
                        {/if}
                    </div>

                    <div class="mt-4">
                        <h2
                            id="confirm-order-title"
                            class="text-2xl font-bold tracking-[-0.03em] text-ink"
                        >
                            {hasInsufficientBalance
                                ? "Insufficient wallet balance"
                                : "Review your payment"}
                        </h2>
                    </div>

                    <div
                        class="mt-6 overflow-hidden rounded-3xl border border-line bg-canvas/65 text-left"
                    >
                        <div class="px-5 pb-5 pt-5 text-center">
                            <p
                                class="text-[10px] font-bold uppercase tracking-[0.18em] {hasInsufficientBalance
                                    ? 'text-warning'
                                    : 'text-primary-ink'}"
                            >
                                {hasInsufficientBalance
                                    ? "Amount Short"
                                    : "Order total"}
                            </p>
                            <button
                                class="select-none [-webkit-touch-callout:none]"
                                {@attach longpress(gotoWalletWithShortAmount)}
                                onclick={(event) => {
                                    if (event.detail === 0) gotoWalletWithShortAmount();
                                }}
                            >
                                <p
                                    class="mt-1 text-[42px] font-semibold font-mono leading-none text-ink tabular-nums"
                                >
                                    ₹{formatAmount(
                                        hasInsufficientBalance
                                            ? rechargeShortfall
                                            : cart.totalAmount,
                                    )}
                                </p>
                            </button>
                        </div>

                        <div class="border-t border-line bg-surface px-5 py-4">
                            <div class="divide-y divide-line/80">
                                <div
                                    class="flex items-center justify-between py-2"
                                >
                                    <span
                                        class="text-xs font-medium text-ink-muted"
                                        >Wallet balance</span
                                    >
                                    <span
                                        class="font-mono text-sm font-semibold text-ink tabular-nums"
                                    >
                                        ₹{formatAmount(walletBalance)}
                                    </span>
                                </div>
                                <div
                                    class="flex items-center justify-between py-2"
                                >
                                    <span
                                        class="text-xs font-medium text-ink-muted"
                                        >Order total</span
                                    >
                                    <span
                                        class="font-mono text-sm font-semibold text-ink tabular-nums"
                                    >
                                        − ₹{formatAmount(cart.totalAmount)}
                                    </span>
                                </div>
                                <div
                                    class="flex items-center justify-between pt-3"
                                >
                                    <span class="text-sm font-bold text-ink">
                                        {hasInsufficientBalance
                                            ? "Still needed"
                                            : "Balance left"}
                                    </span>
                                    <span
                                        class="font-mono text-base font-semibold tabular-nums {hasInsufficientBalance
                                            ? 'text-warning'
                                            : 'text-success'}"
                                    >
                                        {hasInsufficientBalance
                                            ? "+ "
                                            : ""}₹{formatAmount(
                                            hasInsufficientBalance
                                                ? rechargeShortfall
                                                : balanceAfterOrder,
                                        )}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {#if error}
                        <div
                            class="mt-4 flex items-start gap-2.5 rounded-2xl border border-danger/10 bg-danger-soft px-4 py-3 text-left text-xs font-medium leading-relaxed text-danger"
                        >
                            <AlertCircleIcon class="h-4 w-4 mt-0.5 shrink-0" />
                            <span>{error}</span>
                        </div>
                    {/if}
                </div>

                <div
                    class="shrink-0 border-t border-line bg-surface px-6 pt-4"
                    style="padding-bottom: max(env(safe-area-inset-bottom), 24px)"
                >
                    {#if !hasInsufficientBalance}
                        <button
                            class="btn-primary h-13 w-full rounded-2xl px-4 text-sm shadow-sm"
                            onclick={() => placeOrder()}
                            disabled={isPlacingOrder}
                        >
                            {#if isPlacingOrder}
                                <Spinner />
                                Placing order…
                            {:else}
                                Place Order
                            {/if}
                        </button>
                    {/if}

                    <button
                        class="{hasInsufficientBalance
                            ? 'h-13 rounded-2xl border border-line'
                            : 'mt-2 h-10'} w-full text-sm font-semibold text-ink-muted transition-colors hover:text-ink disabled:opacity-40"
                        onclick={() => {
                            isConfirmOpen = false;
                        }}
                        disabled={isPlacingOrder}
                    >
                        Go back
                    </button>
                </div>
            </div>
        </div>
    {/if}

    {#if isPlacingOrder}
        <div
            class="fixed inset-0 z-70 flex min-h-[100vh] min-h-dvh items-center justify-center bg-canvas px-6 text-center"
            role="status"
            aria-live="assertive"
            aria-label="Order is being placed"
            in:fade={{ duration: 160 }}
        >
            <div class="flex flex-col items-center">
                <div
                    class="relative grid h-16 w-16 place-items-center rounded-circle bg-primary-soft text-primary-ink"
                    aria-hidden="true"
                >
                    <ReceiptCheckIcon class="h-7 w-7" />
                    <span
                        class="absolute inset-0 rounded-circle border-2 border-transparent border-t-primary motion-safe:animate-spin"
                    ></span>
                </div>
                <h2 class="mt-5 text-lg font-bold text-ink">
                    Order is being placed
                </h2>
                <p class="mt-1.5 text-sm font-medium text-ink-muted">
                    Please keep this page open
                </p>
            </div>
        </div>
    {/if}
</div>
