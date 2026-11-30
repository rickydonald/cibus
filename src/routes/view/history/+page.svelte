<script lang="ts">
    import { goto } from "$app/navigation";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import {
        CheckIcon,
        ChevronRightIcon,
        ClockIcon,
        RefreshCw01Icon,
        XCloseIcon,
    } from "@untitled-theme/icons-svelte";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { onMount } from "svelte";
    import {
        confirmationUrl,
        orderState,
        orderTime,
        parseOrderDate,
        type EatRightOrder,
    } from "#lib/utils/orders.ts";
    import { normalizeStoreName } from "#lib/utils/display-text.ts";
    import { ArrowRightIcon, ReceiptTextIcon } from "@lucide/svelte";
    import { contentReveal } from "#lib/utils/transitions.ts";
    import SafeTopBar from "#lib/components/custom/SafeTopBar.svelte";

    type OrderFilter = "all" | "active" | "delivered" | "cancelled";

    let orders = $state<EatRightOrder[]>([]);
    let isLoading = $state(true);
    let error = $state("");
    let activeFilter = $state<OrderFilter>("all");

    const STATE_VISUALS = {
        cancelled: {
            icon: XCloseIcon,
            chip: "bg-danger-soft text-danger",
            text: "text-danger",
            label: "Cancelled",
            filter: "cancelled",
        },
        delivered: {
            icon: CheckIcon,
            chip: "bg-success-soft text-success",
            text: "text-success",
            label: "Delivered",
            filter: "delivered",
        },
        "payment-pending": {
            icon: ClockIcon,
            chip: "bg-warning-soft text-warning",
            text: "text-warning",
            label: "Payment pending",
            filter: "active",
        },
        preparing: {
            icon: ClockIcon,
            chip: "bg-primary-soft text-primary-ink",
            text: "text-primary-ink",
            label: "Preparing",
            filter: "active",
        },
    } as const;

    function orderVisual(order: EatRightOrder) {
        return STATE_VISUALS[orderState(order)];
    }

    function dayLabel(date: Date): string {
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);

        if (date.toDateString() === today.toDateString()) return "Today";
        if (date.toDateString() === yesterday.toDateString())
            return "Yesterday";

        return new Intl.DateTimeFormat("en-IN", {
            day: "numeric",
            month: "short",
            ...(date.getFullYear() !== today.getFullYear() && {
                year: "numeric",
            }),
        }).format(date);
    }

    function orderMeta(order: EatRightOrder): string {
        return [orderTime(order), order.order_no].filter(Boolean).join(" · ");
    }

    const filteredOrders = $derived(
        activeFilter === "all"
            ? orders
            : orders.filter(
                  (order) => orderVisual(order).filter === activeFilter,
              ),
    );

    function isInProgress(order: EatRightOrder): boolean {
        const state = orderState(order);
        return state === "preparing" || state === "payment-pending";
    }

    const orderGroups = $derived.by(() => {
        const sorted = filteredOrders
            .map((order, index) => ({
                order,
                index,
                time: parseOrderDate(order.created_on)?.getTime() ?? null,
            }))
            .sort((a, b) => {
                if (a.time === null && b.time === null)
                    return a.index - b.index;
                if (a.time === null) return 1;
                if (b.time === null) return -1;
                return b.time - a.time;
            });

        const groups: { label: string; orders: EatRightOrder[] }[] = [];
        // Orders still cooking or awaiting payment come first, whatever their day.
        const inProgress = sorted
            .map((entry) => entry.order)
            .filter(isInProgress);
        if (inProgress.length > 0) {
            groups.push({ label: "In progress", orders: inProgress });
        }
        for (const entry of sorted) {
            if (isInProgress(entry.order)) continue;
            const date = parseOrderDate(entry.order.created_on);
            const label = date ? dayLabel(date) : "Earlier";
            const last = groups[groups.length - 1];
            if (last?.label === label) {
                last.orders.push(entry.order);
            } else {
                groups.push({ label, orders: [entry.order] });
            }
        }
        return groups;
    });

    function splitPrice(value: number | string | null) {
        const num = Number(value);
        if (!Number.isFinite(num)) return { main: "--", decimal: "00" };
        const [main, decimal] = num.toFixed(2).split(".");
        return { main, decimal };
    }

    function openOrder(order: EatRightOrder) {
        goto(confirmationUrl(order));
    }

    async function getOrders() {
        isLoading = true;
        error = "";

        try {
            const response = await fetchEatRight("/api/v1/orders");
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode)) {
                    return;
                }

                error = data.error ?? "Unable to load order history.";
                return;
            }

            orders = Array.isArray(data.orders)
                ? data.orders
                : Array.isArray(data)
                  ? data
                  : [];
        } catch {
            error = "Unable to load order history.";
        } finally {
            isLoading = false;
        }
    }

    onMount(() => {
        getOrders();
    });
</script>

{#snippet emptyState(
    title: string,
    faded: string,
    text: string,
    action: string,
    onclick: () => void,
    isError: boolean,
)}
    <div
        class="flex min-h-[58vh] flex-col items-center justify-center px-2 text-center"
        in:contentReveal={{ duration: 360 }}
    >
        <div
            class="grid h-20 w-20 -rotate-6 place-items-center rounded-circle shadow-[0_0_0_4px_var(--color-surface),0_16px_32px_-14px_rgb(120_26_4/0.35)] {isError
                ? 'bg-danger-soft text-danger'
                : 'bg-primary-soft text-primary-ink'}"
            aria-hidden="true"
        >
            {#if isError}
                <XCloseIcon class="h-8 w-8" />
            {:else}
                <ReceiptTextIcon size={34} strokeWidth={1.6} />
            {/if}
        </div>
        <h2 class="mt-7 text-[2.75rem] font-light leading-[1.04] tracking-[-0.035em] text-ink">
            <span class="block">{title}</span>
            <span class="block text-ink-faint/70">{faded}</span>
        </h2>
        <p class="mt-3.5 max-w-xs text-sm font-medium leading-6 text-ink-muted">
            {text}
        </p>
        <button
            class="btn-primary mt-7 h-14 w-full max-w-xs rounded-circle text-[15px] font-bold"
            {onclick}
        >
            {action}
            <ArrowRightIcon size={17} strokeWidth={2.4} />
        </button>
    </div>
{/snippet}

<SafeTopBar tone="canvas" />

<div class="min-h-screen pt-(--safe-area-inset-top) text-ink antialiased">
    <div class="px-safe pt-5 max-w-md mx-auto lg:max-w-2xl">
        <!-- Page header -->
        <div class="flex items-center justify-between">
            <span class="w-10" aria-hidden="true"></span>
            <h1 class="text-[17px] font-semibold tracking-tight text-ink">
                Eat Right <span class="text-ink-faint/70">Orders</span>
            </h1>
            <button
                class="icon-btn"
                aria-label="Refresh order history"
                onclick={getOrders}
                disabled={isLoading}
            >
                {#if isLoading}
                    <Spinner size={20} class="text-ink-muted" />
                {:else}
                    <RefreshCw01Icon class="h-5 w-5 text-ink-muted" />
                {/if}
            </button>
        </div>

        {#if isLoading}
            <!-- Skeleton mirrors the grouped list below -->
            <div class="mt-6">
                <div class="ml-4 h-3 w-20 animate-pulse rounded bg-line"></div>
                <div class="card mt-2 overflow-hidden">
                    {#each Array(4) as _, i}
                        {#if i > 0}
                            <div class="ml-17 border-t border-line/60"></div>
                        {/if}
                        <div class="flex items-center gap-3.5 p-4">
                            <div
                                class="h-10 w-10 shrink-0 animate-pulse rounded-circle bg-canvas"
                            ></div>
                            <div class="flex-1 space-y-2">
                                <div
                                    class="h-3.5 w-2/3 animate-pulse rounded bg-canvas"
                                ></div>
                                <div
                                    class="h-3 w-1/3 animate-pulse rounded bg-canvas"
                                ></div>
                            </div>
                            <div
                                class="h-4 w-14 animate-pulse rounded bg-canvas"
                            ></div>
                        </div>
                    {/each}
                </div>
            </div>
        {:else if error}
            {@render emptyState(
                "Couldn't",
                "load orders",
                error,
                "Try again",
                getOrders,
                true,
            )}
        {:else if orders.length === 0}
            {@render emptyState(
                "Nothing",
                "yet",
                "Your orders will show up here.",
                "Browse counters",
                () => goto("/view/home"),
                false,
            )}
        {:else}
            <div in:contentReveal={{ duration: 280 }}>
                {#if filteredOrders.length === 0}
                    <div
                        class="card mt-4 p-8 text-center text-xs font-medium text-ink-faint"
                    >
                        No {activeFilter} orders yet.
                    </div>
                {:else}
                    {#each orderGroups as group}
                        <section class="mt-6">
                            <h2 class="section-label pl-4">{group.label}</h2>

                            <div class="card mt-2 overflow-hidden">
                                {#each group.orders as order, i (order.order_no)}
                                    {@const price = splitPrice(
                                        order.grand_total,
                                    )}
                                    {@const visual = orderVisual(order)}
                                    {#if i > 0}
                                        <div
                                            class="ml-[4.25rem] border-t border-line/60"
                                        ></div>
                                    {/if}
                                    <button
                                        class="flex w-full items-center gap-3.5 p-4 text-left transition-colors hover:bg-canvas/60 active:bg-canvas"
                                        onclick={() => openOrder(order)}
                                    >
                                        <span
                                            class={`grid h-10 w-10 shrink-0 place-items-center rounded-circle ${visual.chip}`}
                                        >
                                            <visual.icon
                                                class="h-[18px] w-[18px]"
                                            />
                                        </span>

                                        <div class="min-w-0 flex-1">
                                            <h3
                                                class="truncate text-sm font-semibold leading-snug text-ink"
                                            >
                                                {normalizeStoreName(
                                                    order.outletname,
                                                )}
                                            </h3>
                                            <p
                                                class="mt-0.5 truncate text-[11px] font-medium text-ink-faint"
                                            >
                                                {orderMeta(order)}
                                            </p>
                                        </div>

                                        <div class="shrink-0 text-right">
                                            <p
                                                class="text-sm font-bold font-mono tabular-nums text-ink"
                                            >
                                                ₹{price.main}<span
                                                    class="font-normal text-ink-muted"
                                                    >.{price.decimal}</span
                                                >
                                            </p>
                                            <p
                                                class={`mt-0.5 text-[10px] font-bold uppercase tracking-wider ${visual.text}`}
                                            >
                                                {visual.label}
                                            </p>
                                        </div>

                                        <ChevronRightIcon
                                            class="h-4 w-4 shrink-0 text-ink-faint"
                                        />
                                    </button>
                                {/each}
                            </div>
                        </section>
                    {/each}
                {/if}
            </div>
        {/if}
    </div>
</div>
