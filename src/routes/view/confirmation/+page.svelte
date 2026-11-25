<script lang="ts">
    import { goto, replaceState } from "$app/navigation";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import { page } from "$app/state";
    import OrderPlacedOverlay from "#lib/components/custom/OrderPlacedOverlay.svelte";
    import {
        CheckIcon,
        DownloadIcon,
        EyeIcon,
        ReceiptTextIcon,
    } from "@lucide/svelte";
    import { XCloseIcon } from "@untitled-theme/icons-svelte";
    import InstallSheet from "#lib/components/custom/InstallSheet.svelte";
    import { install } from "#lib/client/install.svelte.ts";
    import { toast } from "svelte-sonner";
    import { scale } from "svelte/transition";
    import { onMount } from "svelte";
    import JsBarcode from "jsbarcode";
    import {
        createVisibilityPoller,
        type VisibilityPoller,
    } from "#lib/utils/visibility-poller.ts";
    import {
        normalizeMenuItemName,
        normalizeStoreName,
    } from "#lib/utils/display-text.ts";
    import { contentReveal, slideDown } from "#lib/utils/transitions.ts";
    import {
        ORDER_TIME_ZONE,
        isActiveOrder,
        orderState,
        parseOrderDate,
        pickupCode,
        type OrderState,
    } from "#lib/utils/orders.ts";
    import helpers from "#lib/helpers.ts";

    type OrderItem = {
        order_item_id: number;
        total: number;
        item_id: number;
        price: number;
        qty: number;
        item_name: string;
        status: string;
    };

    type OrderDetails = {
        order_no: string;
        created_on?: string | null;
        delivereddate: string | null;
        orderid: number;
        payment_status: string;
        // Only the order list reports this reliably; it is merged in below.
        order_status?: string | null;
        outletid: number;
        delivered: string;
        grand_total: number;
        outlet_name: string;
        items: OrderItem[];
    };

    type OrderHistoryEntry = {
        order_no: string;
        created_on?: string | null;
        delivered?: string;
        order_status?: string | null;
        payment_status?: string | null;
    };

    let orders = $state<OrderDetails[]>([]);
    let isLoading = $state(true);
    let error = $state("");
    // Outlet id -> counter number, for the counter icon and "Counter N".
    // Optional: the receipt reads fine without it.
    let shopNoByOutlet = $state(new Map<number, number>());
    let pager = $state<HTMLElement>();
    let activeIndex = $state(0);
    let isStatusRefreshing = $state(false);
    let lastStatusCheck = $state<Date | null>(null);
    let liveStatusUnavailable = $state(false);
    let statusPoller: VisibilityPoller | null = null;

    // Only a fresh checkout hands this over (see the cart's placeOrder). It is
    // read once at init so the veil is up before the first paint, then cleared
    // from the history entry in onMount so a refresh or a trip back through
    // history goes straight to the receipt.
    const checkoutSummary = page.state.orderPlaced;
    const arrivedFromCheckout = Boolean(checkoutSummary);
    let isCelebrating = $state(arrivedFromCheckout);

    // Once the veil lifts, the receipt drops in from above and its sections
    // cascade. Arriving any other way keeps the plain crossfade.
    function dropDelay(step: number) {
        return arrivedFromCheckout ? step * 85 : 0;
    }

    function isDelivered(order: OrderDetails) {
        return orderState(order) === "delivered";
    }

    function isCancelled(order: OrderDetails) {
        return orderState(order) === "cancelled";
    }

    function formatOrderDate(value?: string | null) {
        if (!value) return "Date unavailable";
        const date = parseOrderDate(value);
        if (!date) return "Date unavailable";

        return new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: ORDER_TIME_ZONE,
        }).format(date);
    }

    function orderBarcode(node: SVGSVGElement, orderNo: string) {
        function render(value: string) {
            JsBarcode(node, value, {
                format: "CODE128",
                displayValue: false,
                height: 40,
                width: 1.5,
                margin: 0,
                background: "transparent",
                lineColor: "currentColor",
            });
        }

        render(orderNo);

        return {
            update: render,
        };
    }

    function statusTextClass(status: string) {
        const normalized = status.toUpperCase();
        if (normalized === "PAID" || normalized === "CONFIRMED") {
            return "text-success";
        }
        if (normalized === "PENDING") {
            return "text-warning";
        }
        if (normalized === "CANCELLED") {
            return "text-danger";
        }
        return "text-ink-muted";
    }

    // Torn-paper sawtooth along the receipt's bottom edge
    const teethPoints = `0,0 ${Array.from(
        { length: 24 },
        (_, i) => `${i * 20 + 10},12 ${i * 20 + 20},0`,
    ).join(" ")}`;

    function outletShopNo(order: OrderDetails) {
        return shopNoByOutlet.get(Number(order.outletid)) ?? null;
    }

    function stateLabel(state: OrderState) {
        if (state === "delivered") return "Collected";
        if (state === "cancelled") return "Cancelled";
        if (state === "payment-pending") return "Payment pending";
        return "Preparing";
    }

    // Counters still to collect come first, so the receipt that opens is
    // one the counter needs to see. Sorted once at load: a live status
    // change must not reshuffle pages under the viewer's thumb.
    function pickupFirst(list: OrderDetails[]) {
        return [...list].sort(
            (a, b) => Number(isActiveOrder(b)) - Number(isActiveOrder(a)),
        );
    }

    function slideStep() {
        const first = pager?.firstElementChild as HTMLElement | null;
        if (!pager || !first) return 0;
        return first.offsetWidth + parseFloat(getComputedStyle(pager).columnGap || "0");
    }

    // While a chip tap is animating the pager, its scroll events pass
    // through the pages in between; following them made the chips flick
    // back to the old receipt mid-slide. Hold the tapped index until the
    // pager lands (or a swipe takes over after the timeout).
    let scrollTarget: number | null = null;
    let scrollTargetTimer: ReturnType<typeof setTimeout> | undefined;

    function releaseScrollTarget() {
        scrollTarget = null;
        clearTimeout(scrollTargetTimer);
    }

    function syncActiveReceipt() {
        const step = slideStep();
        if (!pager || step === 0) return;
        if (scrollTarget !== null) {
            if (Math.abs(pager.scrollLeft - scrollTarget) > 2) return;
            releaseScrollTarget();
        }
        activeIndex = Math.min(
            orders.length - 1,
            Math.max(0, Math.round(pager.scrollLeft / step)),
        );
    }

    function prefersReducedMotion() {
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    function goToReceipt(index: number) {
        if (!pager || index === activeIndex) return;
        activeIndex = index;
        const left = Math.min(
            index * slideStep(),
            pager.scrollWidth - pager.clientWidth,
        );
        releaseScrollTarget();
        scrollTarget = left;
        scrollTargetTimer = setTimeout(releaseScrollTarget, 900);
        pager.scrollTo({
            left,
            behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
    }

    // Full names on every chip when they fit; otherwise only the open
    // receipt's chip keeps its name and the rest shrink to icons.
    let chipRow = $state<HTMLElement>();
    let chipMeasure = $state<HTMLElement>();
    let namesFit = $state(false);

    $effect(() => {
        if (!chipRow || !chipMeasure) return;
        const row = chipRow;
        const measure = chipMeasure;
        const check = () => {
            namesFit = measure.scrollWidth <= row.clientWidth;
        };
        const observer = new ResizeObserver(check);
        observer.observe(row);
        observer.observe(measure);
        check();
        return () => observer.disconnect();
    });

    // Keep the open receipt's chip in view when the row overflows.
    $effect(() => {
        const index = activeIndex;
        const chip = chipRow?.querySelector<HTMLElement>(
            `[data-chip="${index}"]`,
        );
        if (!chipRow || !chip) return;
        const pad = 16;
        const left = chip.offsetLeft - pad;
        const right = chip.offsetLeft + chip.offsetWidth + pad;
        const view = chipRow.scrollLeft + chipRow.clientWidth;
        if (left >= chipRow.scrollLeft && right <= view) return;
        chipRow.scrollTo({
            left: left < chipRow.scrollLeft ? left : right - chipRow.clientWidth,
            behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
    });

    async function loadOutletShopNos() {
        try {
            const response = await fetchEatRight("/api/v1/outlets");
            if (!response.ok) return;
            const data = await response.json();
            if (!Array.isArray(data)) return;
            shopNoByOutlet = new Map(
                data
                    .filter(
                        (outlet) =>
                            typeof outlet?.id === "number" &&
                            typeof outlet?.shopNo === "number",
                    )
                    .map((outlet) => [outlet.id, outlet.shopNo]),
            );
        } catch {
            // Icons and counter numbers are decoration; the receipt stands without them.
        }
    }

    const allDelivered = $derived(
        orders.length > 0 && orders.every(isDelivered),
    );

    const hasActiveOrders = $derived(orders.some(isActiveOrder));

    const anyCancelled = $derived(orders.some(isCancelled));
    const isMultiOrder = $derived(orders.length > 1);
    const preparingCount = $derived(orders.filter(isActiveOrder).length);

    // A cancelled counter was never charged, so it must not inflate the
    // combined total shown across a multi-counter checkout.
    const chargedOrders = $derived(
        orders.filter((order) => !isCancelled(order)),
    );

    const totalPaid = $derived(
        chargedOrders.reduce((sum, o) => sum + Number(o.grand_total ?? 0), 0),
    );

    async function loadOrderDetails() {
        isLoading = true;
        error = "";

        const orderNos = page.url.searchParams.getAll("order_no");
        const outletIds = page.url.searchParams.getAll("outletid");

        if (orderNos.length === 0 || outletIds.length === 0) {
            error = "Order details are missing.";
            isLoading = false;
            return;
        }

        try {
            const historyPromise = fetchEatRight("/api/v1/orders")
                .then(async (response) => {
                    if (!response.ok) return [];
                    const data = await response.json();
                    return Array.isArray(data.orders)
                        ? (data.orders as OrderHistoryEntry[])
                        : [];
                })
                .catch(() => [] as OrderHistoryEntry[]);

            const responses = await Promise.all(
                orderNos.map(async (orderNo, index) => {
                    const outletId = outletIds[index] ?? outletIds[0];
                    const response = await fetchEatRight(
                        `/api/v1/order/details?order_no=${encodeURIComponent(orderNo)}&outletid=${encodeURIComponent(outletId)}`,
                    );
                    const data = await response.json();

                    if (!response.ok || data.error) {
                        if (
                            await redirectIfEatRightConnectRequired(
                                data.errorCode,
                            )
                        ) {
                            return [];
                        }
                        throw new Error(
                            data.error ?? "Unable to load order details.",
                        );
                    }

                    return Array.isArray(data.orders)
                        ? (data.orders as OrderDetails[])
                        : [];
                }),
            );

            const history = await historyPromise;
            const historyByOrderNo = new Map(
                history.map((order) => [order.order_no, order]),
            );

            orders = pickupFirst(responses
                .reduce<OrderDetails[]>(
                    (allOrders, responseOrders) =>
                        allOrders.concat(responseOrders),
                    [],
                )
                .map((order) => {
                    const listed = historyByOrderNo.get(order.order_no);
                    return {
                        ...order,
                        created_on:
                            order.created_on ?? listed?.created_on ?? null,
                        // getOrderDetails.jsp does not always carry order_status,
                        // so a cancellation may only be visible on the list.
                        order_status:
                            order.order_status ?? listed?.order_status,
                    };
                }));
            activeIndex = 0;
            lastStatusCheck = new Date();
            liveStatusUnavailable = false;
        } catch (err) {
            error =
                err instanceof Error
                    ? err.message
                    : "Unable to load order details.";
        } finally {
            isLoading = false;
        }
    }

    async function hydrateDeliveredOrders(orderNos: Set<string>) {
        const hydrated = new Map<string, OrderDetails>();

        await Promise.all(
            orders
                .filter((order) => orderNos.has(order.order_no))
                .map(async (order) => {
                    try {
                        const response = await fetchEatRight(
                            `/api/v1/order/details?order_no=${encodeURIComponent(order.order_no)}&outletid=${encodeURIComponent(order.outletid)}`,
                        );
                        if (!response.ok) return;
                        const data = await response.json();
                        const detail = Array.isArray(data.orders)
                            ? (data.orders[0] as OrderDetails | undefined)
                            : undefined;
                        if (detail) hydrated.set(order.order_no, detail);
                    } catch {
                        // The delivered flag is already current. Its timestamp
                        // can wait until the next full page load.
                    }
                }),
        );

        if (hydrated.size > 0) {
            orders = orders.map((order) => {
                const detail = hydrated.get(order.order_no);
                // Both fields were merged in from the order list and are not
                // reliably present on a details response — keep them.
                return detail
                    ? {
                          ...detail,
                          created_on: order.created_on,
                          order_status: detail.order_status ?? order.order_status,
                      }
                    : order;
            });
        }
    }

    async function refreshOrderStatus() {
        try {
            // One small list request covers every counter in a multi-outlet
            // order; full receipt data is not repeatedly downloaded.
            const response = await fetchEatRight("/api/v1/orders");
            const data = await response.json();
            if (!response.ok || data.error) {
                throw new Error(data.error ?? "Unable to refresh order status");
            }

            const latestOrders: OrderHistoryEntry[] = Array.isArray(data.orders)
                ? data.orders
                : Array.isArray(data)
                  ? data
                  : [];
            const latestByOrderNo = new Map(
                latestOrders.map((order) => [order.order_no, order]),
            );
            const newlyDelivered = new Set<string>();
            const newlyCancelled = new Set<string>();

            orders = orders.map((order) => {
                const latest = latestByOrderNo.get(order.order_no);
                if (!latest) return order;

                const next: OrderDetails = {
                    ...order,
                    delivered:
                        latest.delivered?.toUpperCase() ?? order.delivered,
                    order_status: latest.order_status ?? order.order_status,
                    payment_status:
                        latest.payment_status ?? order.payment_status,
                };

                const nextState = orderState(next);
                if (orderState(order) === nextState) return order;

                if (nextState === "delivered") {
                    newlyDelivered.add(order.order_no);
                } else if (nextState === "cancelled") {
                    newlyCancelled.add(order.order_no);
                }
                return next;
            });

            lastStatusCheck = new Date();
            liveStatusUnavailable = false;

            if (newlyCancelled.size > 0) {
                toast.error(
                    newlyCancelled.size === 1
                        ? "Your order was cancelled"
                        : `${newlyCancelled.size} orders were cancelled`,
                );
            }

            if (newlyDelivered.size > 0) {
                // Fetch details just once at the transition so the delivery
                // timestamp appears without polling the heavier endpoint.
                await hydrateDeliveredOrders(newlyDelivered);
                toast.success(
                    newlyDelivered.size === 1
                        ? "Your order has been delivered"
                        : `${newlyDelivered.size} orders have been delivered`,
                );
            }
        } catch (err) {
            liveStatusUnavailable = true;
            throw err;
        }
    }

    async function manuallyRefreshStatus() {
        if (isStatusRefreshing) return;
        isStatusRefreshing = true;
        try {
            if (statusPoller) {
                await statusPoller.refresh();
            } else {
                await refreshOrderStatus();
            }
            if (liveStatusUnavailable) {
                toast.error("Could not refresh order status");
            }
        } finally {
            isStatusRefreshing = false;
        }
    }

    // Live proof for the counter staff: a screenshot freezes the clock
    // and countdown, and a screen recording shows a stale time. The code
    // is only shown during a 5-minute live window; after that the viewer
    // must tap to restart it, so a code on screen is always fresh.
    const PREVIEW_TTL_MS = 5 * 60 * 1000;

    let now = $state(new Date());
    let previewDeadline = $state(Date.now() + PREVIEW_TTL_MS);

    const liveClock = $derived(
        new Intl.DateTimeFormat("en-IN", {
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
        }).format(now),
    );

    const lastCheckedLabel = $derived.by(() => {
        if (!lastStatusCheck) return "Checking status";
        const seconds = Math.max(
            0,
            Math.floor((now.getTime() - lastStatusCheck.getTime()) / 1000),
        );
        if (seconds < 10) return "Checked just now";
        if (seconds < 60) return `Checked ${seconds}s ago`;
        return `Checked ${Math.floor(seconds / 60)}m ago`;
    });

    const previewRemainingMs = $derived(
        Math.max(previewDeadline - now.getTime(), 0),
    );
    const isPreviewExpired = $derived(previewRemainingMs <= 0);
    const isPreviewEnding = $derived(previewRemainingMs < 60_000);
    const previewCountdown = $derived.by(() => {
        const totalSeconds = Math.ceil(previewRemainingMs / 1000);
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return `${minutes}:${String(seconds).padStart(2, "0")}`;
    });
    const previewProgress = $derived(
        (previewRemainingMs / PREVIEW_TTL_MS) * 100,
    );

    function restartPreview() {
        previewDeadline = Date.now() + PREVIEW_TTL_MS;
    }

    let installSheetOpen = $state(false);
    let showInstallNudge = $state(false);

    onMount(() => {
        if (arrivedFromCheckout) replaceState("", {});

        // Only on a genuinely fresh order — never when this receipt is
        // reopened from history.
        if (arrivedFromCheckout && install.shouldNudge) {
            showInstallNudge = true;
            install.countNudge();
        }

        void loadOrderDetails();
        void loadOutletShopNos();
        statusPoller = createVisibilityPoller({
            intervalMs: 30_000,
            shouldPoll: () => !isLoading && hasActiveOrders,
            poll: refreshOrderStatus,
        });
        const clockTimer = setInterval(() => (now = new Date()), 1000);
        return () => {
            clearInterval(clockTimer);
            statusPoller?.stop();
            statusPoller = null;
        };
    });
</script>

{#snippet tornEdge(top: boolean)}
    <svg
        class={`block h-2.5 w-full text-surface ${top ? "-scale-y-100" : ""}`}
        viewBox="0 0 480 12"
        preserveAspectRatio="none"
        aria-hidden="true"
    >
        <polygon points={teethPoints} fill="currentColor" />
    </svg>
{/snippet}

<!-- Tear line with notches punched out of both edges. -->
{#snippet perforation()}
    <div class="relative flex h-[22px]" aria-hidden="true">
        <span class="perf-cut-left -mr-px flex-1 bg-surface"></span>
        <span class="perf-cut-right flex-1 bg-surface"></span>
        <span
            class="absolute inset-x-[18px] top-2.5 border-t-2 border-dashed border-line-strong"
        ></span>
    </div>
{/snippet}

{#snippet progressSteps(order: OrderDetails)}
    {@const state = orderState(order)}
    {@const reached = state === "payment-pending" ? 0 : state === "delivered" ? 3 : 1}
    {@const steps = [reached === 0 ? "Paying" : "Paid", "Preparing", "Collected"]}
    <ol class="mt-4 flex items-center gap-2" aria-label="Order progress">
        {#each steps as step, i}
            <li
                class={`flex shrink-0 items-center gap-1.5 text-[11px] font-bold ${i < reached ? "text-ink" : i === reached ? "text-warning" : "text-ink-faint"}`}
                aria-current={i === reached ? "step" : undefined}
            >
                {#if i < reached}
                    <span
                        class="grid h-4 w-4 place-items-center rounded-circle bg-ink text-white"
                    >
                        <CheckIcon size={10} strokeWidth={3.5} />
                    </span>
                {:else if i === reached}
                    <span
                        class="grid h-4 w-4 place-items-center rounded-circle bg-warning-soft ring-[1.5px] ring-warning"
                    >
                        <span class="h-1.5 w-1.5 rounded-circle bg-warning"></span>
                    </span>
                {:else}
                    <span
                        class="h-4 w-4 rounded-circle border-[1.5px] border-dashed border-line-strong"
                    ></span>
                {/if}
                {step}
            </li>
            {#if i < steps.length - 1}
                <li
                    class={`min-w-2.5 flex-1 border-t-[1.5px] ${i < reached ? "border-solid border-ink" : "border-dotted border-line-strong"}`}
                    aria-hidden="true"
                ></li>
            {/if}
        {/each}
    </ol>
{/snippet}

{#snippet orderChip(
    order: OrderDetails,
    index: number,
    expanded: boolean,
    measuring: boolean,
)}
    {@const state = orderState(order)}
    {@const name = normalizeStoreName(order.outlet_name)}
    {@const selected = !measuring && index === activeIndex}
    <button
        type="button"
        role={measuring ? undefined : "tab"}
        aria-selected={measuring ? undefined : selected}
        aria-label={`${name}, ${stateLabel(state)}`}
        tabindex={measuring ? -1 : undefined}
        data-chip={measuring ? undefined : index}
        class={`order-chip flex h-11 shrink-0 items-center rounded-circle border p-[5px] text-left active:scale-95 ${selected ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}
        onclick={measuring ? undefined : () => goToReceipt(index)}
    >
        <span
            class={`relative grid h-8 w-8 shrink-0 place-items-center rounded-circle transition-colors duration-300 ${selected ? "bg-white/15" : "bg-primary-soft"}`}
        >
            <span class={isActiveOrder(order) ? "" : "opacity-50 grayscale"}>
                {@render counterMark(outletShopNo(order), name, selected)}
            </span>
            <span
                class={`absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-circle ring-2 transition-[box-shadow] duration-300 ${selected ? "ring-ink" : "ring-surface"} ${state === "delivered" ? "bg-ink text-white" : state === "cancelled" ? "bg-danger text-white" : "bg-warning-soft"}`}
                aria-hidden="true"
            >
                {#if state === "delivered"}
                    <CheckIcon size={8} strokeWidth={4} />
                {:else if state === "cancelled"}
                    <XCloseIcon class="h-2 w-2" />
                {:else}
                    <span class="h-1.5 w-1.5 rounded-circle bg-warning"></span>
                {/if}
            </span>
        </span>
        <span class="chip-label grid" class:open={expanded} aria-hidden="true">
            <span class="min-w-0 overflow-hidden">
                <span
                    class="block whitespace-nowrap pl-2 pr-2.5 text-[13px] font-bold leading-tight"
                    >{name}</span
                >
                <span
                    class={`mt-px block whitespace-nowrap pl-2 pr-2.5 text-[11px] font-semibold transition-colors duration-300 ${selected ? "text-white/70" : "text-ink-muted"}`}
                    >{stateLabel(state)}</span
                >
            </span>
        </span>
    </button>
{/snippet}

{#snippet counterMark(shopNo: number | null, name: string, onDark: boolean)}
    {#if shopNo}
        <img src={helpers.mapStoreIcon(String(shopNo))} alt="" class="h-5 w-5" />
    {:else}
        <span
            class={`text-xs font-bold ${onDark ? "text-white" : "text-primary-ink"}`}
            >{name.charAt(0)}</span
        >
    {/if}
{/snippet}

{#if isCelebrating && checkoutSummary}
    <OrderPlacedOverlay
        total={checkoutSummary.total}
        counters={checkoutSummary.counters}
        items={checkoutSummary.items}
        ready={!isLoading}
        onDone={() => (isCelebrating = false)}
    />
{/if}

<div class="min-h-screen pt-[var(--safe-area-inset-top)] text-ink antialiased">
    <div class="px-4 pb-12 pt-4 max-w-md mx-auto">
        {#if isCelebrating}
            <!-- Held back so the receipt starts its drop as the veil lifts,
                 rather than having already landed behind it. -->
        {:else if isLoading}
            <!-- Skeleton Ticket -->
            <div class="space-y-5 pt-4">
                <div class="flex flex-col items-center pt-4 pb-2">
                    <div
                        class="h-14 w-14 animate-pulse rounded-circle bg-line/60"
                    ></div>
                    <div
                        class="mt-4 h-5 w-40 animate-pulse rounded-circle bg-line/60"
                    ></div>
                    <div
                        class="mt-2 h-3 w-56 animate-pulse rounded-circle bg-line/50"
                    ></div>
                </div>
                {#each Array(1) as _}
                    <div class="card overflow-hidden">
                        <div class="px-6 pt-7 pb-2 space-y-4">
                            <div
                                class="h-3 w-24 mx-auto animate-pulse rounded bg-line/60"
                            ></div>
                            <div
                                class="h-16 w-36 mx-auto animate-pulse rounded-2xl bg-line/50"
                            ></div>
                            <div
                                class="h-4 w-40 mx-auto animate-pulse rounded bg-line/60"
                            ></div>
                        </div>
                        <div class="p-6 space-y-3">
                            {#each Array(3) as _}
                                <div class="flex justify-between gap-4">
                                    <div
                                        class="h-4 w-2/3 animate-pulse rounded bg-canvas"
                                    ></div>
                                    <div
                                        class="h-4 w-12 animate-pulse rounded bg-canvas"
                                    ></div>
                                </div>
                            {/each}
                        </div>
                    </div>
                {/each}
            </div>
        {:else if error}
            <div
                class="flex min-h-[60vh] flex-col items-center justify-center text-center px-4"
                in:contentReveal={{ duration: 500 }}
            >
                <div
                    class="h-12 w-12 rounded-circle bg-danger-soft flex items-center justify-center text-danger mb-3"
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke-width="2"
                        stroke="currentColor"
                        class="w-5 h-5"
                    >
                        <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
                        />
                    </svg>
                </div>
                <h2 class="text-base font-bold text-ink">
                    Could not load details
                </h2>
                <p class="mt-1 text-xs text-ink-muted max-w-xs">{error}</p>
                <button
                    class="btn-primary mt-5 w-full max-w-xs rounded-xl py-3 text-sm"
                    onclick={loadOrderDetails}
                >
                    Try Again
                </button>
            </div>
        {:else}
            <div class="space-y-5 pt-2">
                {#if isMultiOrder}
                    <!-- One checkout across counters: each receipt is a page
                         you swipe through, and the chips jump straight to one. -->
                    <header in:slideDown={{ delay: dropDelay(0) }}>
                        <h1
                            class="text-[22px] font-extrabold tracking-[-0.015em] text-ink"
                        >
                            Your orders
                        </h1>
                        <p class="mt-0.5 text-xs font-semibold text-ink-muted">
                            {orders.length} counters{preparingCount > 0
                                ? ` · ${preparingCount} preparing`
                                : ""} ·
                            <span class="font-geist-mono text-ink tabular-nums"
                                >₹{totalPaid.toFixed(2)}</span
                            >
                        </p>
                        <div class="relative -mx-4 mt-3">
                            <div
                                bind:this={chipRow}
                                class="no-scrollbar relative flex items-center gap-2 overflow-x-auto px-4 py-0.5"
                                role="tablist"
                                aria-label="Orders"
                            >
                                {#each orders as order, index (order.order_no)}
                                    {#if index > 0 && !isActiveOrder(order) && isActiveOrder(orders[index - 1])}
                                        <span
                                            class="mx-0.5 h-6 w-px shrink-0 bg-line"
                                            aria-hidden="true"
                                        ></span>
                                    {/if}
                                    {@render orderChip(
                                        order,
                                        index,
                                        namesFit || index === activeIndex,
                                        false,
                                    )}
                                {/each}
                            </div>
                            <!-- Invisible copy with every name shown, to
                                 test whether they all fit on one line. -->
                            <div
                                bind:this={chipMeasure}
                                class="pointer-events-none invisible absolute left-0 top-0 flex w-max items-center gap-2 px-4 py-0.5"
                                aria-hidden="true"
                                inert
                            >
                                {#each orders as order, index (order.order_no)}
                                    {#if index > 0 && !isActiveOrder(order) && isActiveOrder(orders[index - 1])}
                                        <span class="mx-0.5 h-6 w-px shrink-0"></span>
                                    {/if}
                                    {@render orderChip(order, index, true, true)}
                                {/each}
                            </div>
                        </div>
                    </header>
                {/if}

                <!-- Receipts -->
                <div
                    bind:this={pager}
                    class={isMultiOrder
                        ? "no-scrollbar relative -mx-4 -mb-3 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto scroll-px-4 px-4 pb-8 pt-1"
                        : ""}
                    onscroll={syncActiveReceipt}
                >
                    {#each orders as order, index (order.order_no)}
                        {@const cancelled = isCancelled(order)}
                        {@const delivered = isDelivered(order)}
                        {@const shopNo = outletShopNo(order)}
                        {@const name = normalizeStoreName(order.outlet_name)}
                        <article
                            class={`filter-[drop-shadow(0_1px_1px_rgb(28_25_23/0.05))_drop-shadow(0_16px_26px_rgb(28_25_23/0.09))] transition-opacity ${isMultiOrder ? "w-[calc(100%-28px)] shrink-0 snap-start" : ""} ${cancelled ? "opacity-75 grayscale" : ""}`}
                            aria-label={isMultiOrder
                                ? `${name}, receipt ${index + 1} of ${orders.length}`
                                : undefined}
                            in:slideDown={{ delay: dropDelay(index + 1) }}
                        >
                            {@render tornEdge(true)}
                            <!-- Receipt header -->
                            <header
                                class="bg-surface px-[22px] pb-[18px] pt-5 text-center"
                            >
                                {#if shopNo}
                                    <span
                                        class="mb-2.5 inline-grid h-[46px] w-[46px] place-items-center rounded-circle border-[1.5px] border-dashed border-line-strong"
                                    >
                                        <img
                                            src={helpers.mapStoreIcon(String(shopNo))}
                                            alt=""
                                            class="h-[26px] w-[26px]"
                                        />
                                    </span>
                                {/if}
                                <p
                                    class="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-faint"
                                >
                                    Eat Right · Campus Food Court
                                </p>
                                <h2
                                    class="mt-1.5 text-[21px] font-extrabold tracking-[-0.015em] text-ink"
                                >
                                    {name}
                                </h2>
                                <p
                                    class="mt-[3px] font-geist-mono text-[11px] font-medium text-ink-muted"
                                >
                                    {shopNo ? `Counter ${shopNo} · ` : ""}{formatOrderDate(
                                        order.created_on,
                                    )}
                                </p>
                                {#if cancelled}
                                    <span
                                        class="mt-3 inline-flex items-center gap-1.5 rounded-circle bg-danger-soft px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-danger"
                                    >
                                        <XCloseIcon class="h-3 w-3" />
                                        Cancelled
                                    </span>
                                {:else}
                                    {@render progressSteps(order)}
                                {/if}
                            </header>

                            {@render perforation()}

                            <!-- Pickup code stub -->
                            <div class="bg-surface px-[22px] pb-5 pt-1.5 text-center">
                                <p
                                    class="mb-3 text-[10px] font-bold uppercase tracking-[0.22em] text-ink-muted"
                                >
                                    Pickup code
                                </p>
                                {#if cancelled}
                                    <XCloseIcon class="mx-auto h-7 w-7 text-danger" />
                                    <p
                                        class="mt-2 text-sm font-bold uppercase tracking-[0.12em] text-danger"
                                    >
                                        Cancelled
                                    </p>
                                    <p class="mt-1 text-xs font-medium text-ink-muted">
                                        This order will not be prepared.
                                    </p>
                                {:else if delivered}
                                    <div class="relative">
                                        <p
                                            class="code-text text-line-strong"
                                            aria-hidden="true"
                                        >
                                            {pickupCode(order.order_no)}
                                        </p>
                                        <span
                                            class="stamp absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-surface text-xs text-ink-muted"
                                            >Collected</span
                                        >
                                    </div>
                                    {#if order.delivereddate}
                                        <p
                                            class="mt-2.5 text-xs font-medium text-ink-faint"
                                        >
                                            Collected {formatOrderDate(
                                                order.delivereddate,
                                            )}
                                        </p>
                                    {/if}
                                {:else if isPreviewExpired}
                                    <div
                                        role="status"
                                        in:scale={{ duration: 180, start: 0.97 }}
                                    >
                                        <div
                                            class="flex justify-center gap-[7px]"
                                            aria-label="Pickup code hidden"
                                        >
                                            {#each Array(3) as _}
                                                <span
                                                    class="code-veil h-[72px] w-[38px] rounded-[10px] border border-dashed border-line-strong"
                                                    style:corner-shape="round"
                                                ></span>
                                            {/each}
                                        </div>
                                        <button
                                            type="button"
                                            class="mt-4 inline-flex h-[46px] items-center gap-2 rounded-circle bg-ink px-[22px] text-sm font-bold text-white transition-transform active:scale-95"
                                            onclick={restartPreview}
                                        >
                                            <EyeIcon size={16} />
                                            Show code
                                        </button>
                                    </div>
                                {:else}
                                    <p class="code-text text-ink">
                                        {pickupCode(order.order_no)}
                                    </p>
                                    <p class="mt-2.5 text-xs font-medium text-ink-muted">
                                        Show this at the counter
                                    </p>
                                    <!-- Live proof for the counter staff: a
                                         screenshot freezes the clock. -->
                                    <div
                                        class="mt-3.5 rounded-[14px] bg-canvas px-3 pb-3 pt-[11px] text-left"
                                        style:corner-shape="round"
                                    >
                                        <div
                                            class="flex items-center justify-between gap-2.5"
                                        >
                                            <span class="flex items-center gap-2">
                                                <span class="relative flex h-2 w-2">
                                                    <span
                                                        class={`absolute inset-0 rounded-circle opacity-60 motion-safe:animate-ping ${isPreviewEnding ? "bg-warning" : "bg-success"}`}
                                                    ></span>
                                                    <span
                                                        class={`relative h-2 w-2 rounded-circle ${isPreviewEnding ? "bg-warning" : "bg-success"}`}
                                                    ></span>
                                                </span>
                                                <span
                                                    class={`font-geist-mono text-[11px] font-semibold tracking-[0.12em] ${isPreviewEnding ? "text-warning" : "text-success"}`}
                                                    >LIVE</span
                                                >
                                                <span
                                                    class="font-geist-mono text-[13px] font-semibold text-ink tabular-nums"
                                                    >{liveClock}</span
                                                >
                                            </span>
                                            <span
                                                class="text-[11px] font-semibold text-ink-muted"
                                            >
                                                hides in
                                                <span
                                                    class={`font-geist-mono text-[13px] font-semibold tabular-nums ${isPreviewEnding ? "text-warning" : "text-ink"}`}
                                                    aria-label={`${previewCountdown} remaining`}
                                                    >{previewCountdown}</span
                                                >
                                            </span>
                                        </div>
                                        <div
                                            class="mt-[9px] h-[3px] overflow-hidden rounded-circle bg-line"
                                            role="progressbar"
                                            aria-label="Live preview time remaining"
                                            aria-valuemin="0"
                                            aria-valuemax="300"
                                            aria-valuenow={Math.ceil(
                                                previewRemainingMs / 1000,
                                            )}
                                        >
                                            <div
                                                class={`h-full rounded-circle transition-[width] duration-1000 ease-linear ${isPreviewEnding ? "bg-warning" : "bg-success"}`}
                                                style={`width: ${previewProgress}%`}
                                            ></div>
                                        </div>
                                    </div>
                                {/if}
                            </div>

                            {@render perforation()}

                            <!-- Items, total, reference -->
                            <div class="bg-surface px-[22px] pb-5 pt-1">
                                <div
                                    class="flex justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-ink-faint"
                                >
                                    <span>Item</span>
                                    <span>Amount</span>
                                </div>
                                <div class="mt-0.5">
                                    {#each order.items as item}
                                        <div class="py-[7px]">
                                            <div class="flex items-baseline gap-2">
                                                <span
                                                    class="shrink-0 font-geist-mono text-xs text-ink-muted tabular-nums"
                                                    >{item.qty}×</span
                                                >
                                                <span
                                                    class="min-w-0 truncate text-sm font-semibold text-ink"
                                                    >{normalizeMenuItemName(
                                                        item.item_name,
                                                    )}</span
                                                >
                                                <span
                                                    class="min-w-3 flex-1 -translate-y-[3px] border-b-[1.5px] border-dotted border-line-strong"
                                                ></span>
                                                <span
                                                    class="shrink-0 font-geist-mono text-sm font-semibold text-ink tabular-nums"
                                                    >{Number(item.total).toFixed(2)}</span
                                                >
                                            </div>
                                            <p
                                                class="mt-px pl-[26px] font-geist-mono text-[11px] font-medium text-ink-faint tabular-nums"
                                            >
                                                @ ₹{Number(item.price).toFixed(2)}
                                            </p>
                                        </div>
                                    {/each}
                                </div>
                                <div
                                    class="mt-2 flex items-center justify-between border-t-[1.5px] border-dashed border-line-strong pt-3.5"
                                >
                                    <div class="flex items-center gap-3">
                                        <span
                                            class="text-[15px] font-extrabold uppercase tracking-[0.04em] text-ink"
                                            >Total</span
                                        >
                                        <span
                                            class={`stamp text-[11px] ${statusTextClass(order.payment_status)}`}
                                        >
                                            {order.payment_status}
                                        </span>
                                    </div>
                                    <p
                                        class="font-geist-mono text-[26px] font-semibold text-ink tabular-nums"
                                    >
                                        ₹{Number(order.grand_total).toFixed(2)}
                                    </p>
                                </div>
                                <!-- A cancelled order keeps its reference but
                                     drops the barcode: nothing left to scan. -->
                                <div
                                    class="mt-[18px] border-t-[1.5px] border-dashed border-line-strong pt-[18px] text-center"
                                >
                                    {#if !cancelled}
                                        <svg
                                            use:orderBarcode={order.order_no}
                                            class="mx-auto h-[38px] w-4/5 text-ink"
                                            role="img"
                                            aria-label={`Barcode for order ${order.order_no}`}
                                        ></svg>
                                    {/if}
                                    <p
                                        class="mt-2 break-all font-geist-mono text-[11px] font-semibold tracking-[0.22em] text-ink-muted"
                                    >
                                        {order.order_no}
                                    </p>
                                </div>
                                <p
                                    class="mt-4 text-center text-[10px] font-bold uppercase tracking-[0.24em] text-ink-faint"
                                >
                                    {cancelled
                                        ? "· Order cancelled ·"
                                        : "· Thank you · Eat well ·"}
                                </p>
                            </div>
                            {@render tornEdge(false)}
                        </article>
                    {/each}
                </div>

                {#if isMultiOrder}
                    <div
                        class="flex justify-center gap-1.5"
                        aria-hidden="true"
                    >
                        {#each orders as order, index (order.order_no)}
                            <span
                                class={`h-1.5 rounded-circle transition-all duration-300 ${index === activeIndex ? "w-[18px] bg-ink" : "w-1.5 bg-line-strong"}`}
                            ></span>
                        {/each}
                    </div>
                {/if}

                <!-- Add to home screen — asked here because the order just
                     proved the app works, and only until it's acted on. -->
                {#if showInstallNudge && !anyCancelled}
                    <div
                        class="flex items-center gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-card"
                        in:slideDown={{
                            delay: dropDelay(orders.length + 1),
                        }}
                    >
                        <span
                            class="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/10 bg-primary-soft text-primary-ink"
                        >
                            <DownloadIcon size={18} />
                        </span>
                        <div class="min-w-0 flex-1">
                            <p
                                class="text-sm font-semibold tracking-tight text-ink"
                            >
                                Order faster next time
                            </p>
                            <p
                                class="mt-0.5 text-xs font-medium leading-4 text-ink-muted"
                            >
                                Add Eat Right to your home screen.
                            </p>
                        </div>
                        <button
                            type="button"
                            class="btn-primary h-9 shrink-0 px-3.5 text-xs"
                            onclick={() => (installSheetOpen = true)}
                        >
                            Add
                        </button>
                        <button
                            type="button"
                            class="grid h-8 w-8 shrink-0 place-items-center rounded-circle text-ink-faint transition-colors hover:bg-canvas hover:text-ink"
                            aria-label="Dismiss"
                            onclick={() => {
                                install.dismiss();
                                showInstallNudge = false;
                            }}
                        >
                            <XCloseIcon class="h-4 w-4" />
                        </button>
                    </div>
                {/if}

                <!-- Actions -->
                <div
                    class="grid grid-cols-2 gap-3 pt-1"
                    in:slideDown={{
                        delay: dropDelay(orders.length + 1),
                    }}
                >
                    <button
                        class="btn-quiet py-3.5 text-sm"
                        onclick={() => goto("/view/history")}
                    >
                        <ReceiptTextIcon size={16} />
                        Order History
                    </button>
                    <button
                        class="btn-primary py-3.5 text-sm"
                        onclick={() => goto("/view/home")}
                    >
                        Back to Home
                    </button>
                </div>
            </div>
        {/if}
    </div>
</div>

<InstallSheet bind:open={installSheetOpen} />

<style>
    .code-text {
        font-family: var(--font-geist-mono);
        font-size: 60px;
        font-weight: 600;
        line-height: 72px;
        letter-spacing: 0.15em;
        margin-right: -0.15em;
        font-variant-numeric: tabular-nums;
    }

    /* Rubber stamp: PAID on the total, COLLECTED over a used code. */
    .stamp {
        display: inline-block;
        rotate: -8deg;
        border: 2px solid currentColor;
        border-radius: 6px;
        padding: 2px 7px;
        font-weight: 800;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        opacity: 0.85;
    }

    .order-chip {
        transition:
            background-color 300ms ease,
            border-color 300ms ease,
            color 300ms ease,
            scale 150ms ease;
    }

    /* Name slides open/closed by animating the column from 0fr to 1fr. */
    .chip-label {
        grid-template-columns: 0fr;
        transition: grid-template-columns 380ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .chip-label.open {
        grid-template-columns: 1fr;
    }

    @media (prefers-reduced-motion: reduce) {
        .order-chip,
        .chip-label {
            transition: none;
        }
    }

    .code-veil {
        background: repeating-linear-gradient(
            135deg,
            #f1eee9 0 6px,
            var(--color-canvas) 6px 12px
        );
    }

    .perf-cut-left {
        -webkit-mask: radial-gradient(circle 11px at left center, #0000 10.5px, #000 11px);
        mask: radial-gradient(circle 11px at left center, #0000 10.5px, #000 11px);
    }

    .perf-cut-right {
        -webkit-mask: radial-gradient(circle 11px at right center, #0000 10.5px, #000 11px);
        mask: radial-gradient(circle 11px at right center, #0000 10.5px, #000 11px);
    }
</style>
