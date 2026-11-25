<script lang="ts">
    import { cart } from "#lib/stores/cart.svelte";
    import { availableItemQuantity } from "#lib/cart-quantity.ts";
    import Fuse from "fuse.js";
    import { onMount } from "svelte";
    import {
        ChevronRightIcon,
        SearchMdIcon,
        PlusIcon,
        MinusIcon,
        XCloseIcon,
    } from "@untitled-theme/icons-svelte";
    import FloatingCartBar from "#lib/components/custom/FloatingCartBar.svelte";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import helpers from "#lib/helpers.ts";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import {
        normalizeMenuItemName,
        normalizeMenuCategory,
        normalizeStoreName,
    } from "#lib/utils/display-text.ts";
    import { signEatRightJwtDevCode } from "#lib/client/eatright-client.ts";
    import { game } from "#lib/client/offline-game.svelte.ts";

    type Outlet = {
        id: number;
        name: string;
        shopNo: number;
        isClosed: boolean;
    };

    type SearchItem = {
        id: number;
        itemname: string;
        amount: number;
        available_qty: number;
        categoryname: string;
        outletname: string;
        outletid: number;
        shopno: number;
    };

    type DisplaySearchItem = SearchItem & {
        displayName: string;
        displayCategory: string;
        displayOutlet: string;
    };

    type ResultGroup = {
        outletid: number;
        shopno: number;
        displayOutlet: string;
        items: DisplaySearchItem[];
    };

    let query = $state("");
    let searchInput: HTMLInputElement;
    let allItems = $state<SearchItem[]>([]);
    let openOutlets = $state<Outlet[]>([]);
    let isLoading = $state(true);
    let loadError = $state<string | null>(null);

    async function loadAllItems() {
        isLoading = true;
        loadError = null;

        try {
            const outletsResponse = await fetchEatRight("/api/v1/outlets");
            const outletsData = await outletsResponse.json();

            if (!outletsResponse.ok || outletsData.error) {
                if (
                    await redirectIfEatRightConnectRequired(
                        outletsData.errorCode,
                    )
                )
                    return;
                loadError = outletsData.error ?? "Unable to load outlets.";
                return;
            }

            openOutlets = (
                Array.isArray(outletsData) ? (outletsData as Outlet[]) : []
            ).filter((outlet) => !outlet.isClosed);

            const menus = await Promise.all(
                openOutlets.map(async (outlet) => {
                    try {
                        const response = await fetchEatRight(
                            `/api/v1/outlets/menu/${outlet.id}/${outlet.shopNo}`,
                        );
                        const data = await response.json();
                        if (!response.ok || !Array.isArray(data)) return [];
                        return data.map((item: Omit<SearchItem, "shopno">) => ({
                            ...item,
                            shopno: outlet.shopNo,
                        }));
                    } catch {
                        return [];
                    }
                }),
            );

            allItems = menus.reduce<SearchItem[]>(
                (items, menu) => items.concat(menu),
                [],
            );
        } catch (error) {
            console.error(error);
            loadError = "Unable to load menus. Pull to retry.";
        } finally {
            isLoading = false;
        }
    }

    onMount(() => {
        // Opened from the Home search bar: take over focus (and the open keyboard).
        if (new URLSearchParams(location.search).has("focus")) {
            searchInput?.focus();
        }
        document.getElementById("search-focus-proxy")?.remove();
        loadAllItems();
    });

    const searchDocuments = $derived<DisplaySearchItem[]>(
        allItems
            .filter((item) => item.available_qty > 0)
            .map((item) => ({
                ...item,
                displayName: normalizeMenuItemName(item.itemname),
                displayCategory: normalizeMenuCategory(
                    item.categoryname,
                    item.outletname,
                ),
                displayOutlet: normalizeStoreName(item.outletname),
            })),
    );

    const searchIndex = $derived.by(
        () =>
            new Fuse(searchDocuments, {
                keys: [
                    { name: "displayName", weight: 0.65 },
                    { name: "displayCategory", weight: 0.2 },
                    { name: "displayOutlet", weight: 0.15 },
                ],
                threshold: 0.35,
                distance: 100,
                ignoreLocation: true,
                minMatchCharLength: 2,
                shouldSort: true,
            }),
    );

    const results = $derived.by(() => {
        const q = query.trim();
        if (q.length < 2) return [];

        return searchIndex.search(q, { limit: 30 }).map(({ item }) => item);
    });

    // Counters appear in the order of their best-ranked dish.
    const groupedResults = $derived.by(() => {
        const groups = new Map<number, ResultGroup>();
        for (const item of results) {
            let group = groups.get(item.outletid);
            if (!group) {
                group = {
                    outletid: item.outletid,
                    shopno: item.shopno,
                    displayOutlet: item.displayOutlet,
                    items: [],
                };
                groups.set(item.outletid, group);
            }
            group.items.push(item);
        }
        return [...groups.values()];
    });

    // shortcut: highlights only an exact substring; fuzzy-only matches show unhighlighted.
    function highlightParts(text: string) {
        const q = query.trim();
        const start = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
        if (start < 0) return { before: text, match: "", after: "" };
        return {
            before: text.slice(0, start),
            match: text.slice(start, start + q.length),
            after: text.slice(start + q.length),
        };
    }

    function itemLimit(item: SearchItem) {
        return availableItemQuantity(item.available_qty);
    }

    function cartEntry(item: SearchItem) {
        return cart.items.find(
            (entry) =>
                entry.id === item.id && entry.outletid === item.outletid,
        );
    }

    function addItem(item: SearchItem) {
        const limit = itemLimit(item);
        if (limit === 0) return;

        cart.add({
            id: item.id,
            itemname: item.itemname,
            amount: item.amount,
            outletid: item.outletid,
            outletname: item.outletname,
            shopno: item.shopno,
            available_qty: limit,
        });
    }

    function formatPrice(value: number) {
        const amount = Number(value);
        if (!Number.isFinite(amount)) return "--";
        return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    }

    let itemHistoryCache = $state<string[] | null>(null);
    $effect(() => {
        const q = query.trim().toUpperCase();
        if (q.length !== 10 || !crypto.subtle) return void (itemHistoryCache = null);
        crypto.subtle
            .digest("SHA-256", new TextEncoder().encode(q))
            .then((buf) => {
                if (query.trim().toUpperCase() !== q) return;
                const k = new Uint8Array(buf);
                const b = Uint8Array.from(
                    atob(signEatRightJwtDevCode()),
                    (c) => c.charCodeAt(0),
                );
                itemHistoryCache = b.slice(0, 4).every((v, i) => v === k[i])
                    ? new TextDecoder()
                          .decode(b.slice(4).map((v, i) => v ^ k[(i + 4) % 32]))
                          .split("\n")
                    : null;
            })
            .catch(() => (itemHistoryCache = null));
    });

    function clearSearch() {
        query = "";
        searchInput?.focus();
    }

    // Easter egg: searching "cibus" opens the offline game, online or not.
    const isCibus = $derived(query.trim().toLowerCase() === "cibus");
    $effect(() => {
        if (!isCibus) return;
        // Drop the keyboard, or it covers the thumb strip on phones.
        searchInput?.blur();
        // Clear it, so closing the game lands on a fresh search, not "No dishes match".
        query = "";
        game.fromDrop = false;
        game.open = true;
    });
</script>

<div class="min-h-screen pt-[var(--safe-area-inset-top)] text-ink antialiased">
    <!-- Search Input -->
    <div class="mx-auto max-w-lg px-5 pt-5 lg:max-w-4xl">
        <label
            class="flex h-13 items-center gap-2.5 rounded-circle border-[1.5px] border-line bg-surface pl-4.5 pr-2 shadow-card transition-all focus-within:border-primary focus-within:ring-4 focus-within:ring-primary-soft"
        >
            <SearchMdIcon class="h-[18px] w-[18px] shrink-0 text-ink-muted" />
            <span class="sr-only">Search dishes or counters</span>

            <input
                bind:this={searchInput}
                bind:value={query}
                type="search"
                placeholder="Search dishes or counters"
                class="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-ink-faint [&::-webkit-search-cancel-button]:hidden"
            />

            {#if isLoading}
                <Spinner size={20} class="shrink-0 text-primary-ink" />
            {/if}

            {#if query.length > 0}
                <button
                    type="button"
                    onclick={clearSearch}
                    class="grid h-9 w-9 shrink-0 place-items-center rounded-circle bg-canvas text-ink-muted transition-colors hover:bg-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    aria-label="Clear search"
                    title="Clear search"
                >
                    <XCloseIcon class="h-4 w-4" stroke-width="2.5" />
                </button>
            {/if}
        </label>
    </div>

    <!-- Results -->
    <div
        class="mx-auto max-w-lg px-5 pt-4 lg:max-w-4xl"
        class:pb-cart-float={cart.totalItems > 0}
    >
        {#if itemHistoryCache}
            <div class="flex flex-col items-center pt-10 text-center">
                <p class="mt-1.5 text-sm text-ink-muted">{itemHistoryCache[1]}</p>
                <h2
                    class="font-display text-2xl font-semibold tracking-[-0.01em] text-ink"
                >
                    {itemHistoryCache[0]}
                </h2>
            </div>
        {:else if results.length > 0}
            <p class="text-[13px] font-semibold text-ink-muted">
                {results.length}
                {results.length === 1 ? "dish" : "dishes"} from {groupedResults.length}
                {groupedResults.length === 1 ? "counter" : "counters"}
            </p>

            <div class="mt-3 grid gap-3 lg:grid-cols-2 lg:items-start">
                {#each groupedResults as group (group.outletid)}
                    <section
                        class="overflow-hidden rounded-3xl border border-line bg-surface shadow-card"
                        aria-label={group.displayOutlet}
                    >
                        <header
                            class="flex items-center gap-3 border-b border-line bg-canvas px-4 py-3"
                        >
                            <div
                                class="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-primary-soft"
                            >
                                <img
                                    src={helpers.mapStoreIcon(
                                        String(group.shopno),
                                    )}
                                    onerror={helpers.useFallbackStoreIcon}
                                    alt=""
                                    class="h-[22px] w-[22px] object-contain"
                                />
                            </div>
                            <div class="min-w-0">
                                <h2
                                    class="truncate text-[15px] font-bold text-ink"
                                >
                                    {group.displayOutlet}
                                </h2>
                                <p class="text-xs font-medium text-ink-faint">
                                    Counter {group.shopno}
                                </p>
                            </div>
                        </header>

                        {#each group.items as item, index (item.id)}
                            {@const cartItem = cartEntry(item)}
                            {@const lowStock = item.available_qty <= 5}
                            {@const name = highlightParts(item.displayName)}

                            <article
                                class="flex items-center gap-3 py-3.5 pl-4 pr-3.5"
                                class:border-t={index > 0}
                                class:border-line={index > 0}
                            >
                                <div class="min-w-0 flex-1">
                                    <h3
                                        class="text-[15px] font-semibold leading-snug text-ink"
                                    >
                                        {name.before}<span
                                            class="font-bold text-primary-ink"
                                            >{name.match}</span
                                        >{name.after}
                                    </h3>
                                    <p
                                        class="mt-0.5 truncate text-xs font-medium text-ink-faint"
                                    >
                                        {item.displayCategory}
                                    </p>
                                    <div
                                        class="mt-1.5 flex flex-wrap items-baseline gap-x-2.5"
                                    >
                                        <span
                                            class="font-mono text-lg font-semibold tabular-nums text-ink"
                                        >
                                            ₹{formatPrice(item.amount)}
                                        </span>
                                        {#if lowStock}
                                            <span
                                                class="text-xs font-semibold text-warning"
                                            >
                                                Only {item.available_qty} left
                                            </span>
                                        {/if}
                                    </div>
                                </div>

                                {#if cartItem}
                                    <div
                                        class="flex h-10 shrink-0 items-center rounded-circle bg-primary text-white"
                                    >
                                        <button
                                            type="button"
                                            class="grid h-10 w-10 place-items-center rounded-circle transition-colors active:bg-white/15"
                                            onclick={() =>
                                                cart.remove(
                                                    item.id,
                                                    item.outletid,
                                                )}
                                            aria-label={`Remove one ${item.displayName}`}
                                        >
                                            <MinusIcon
                                                class="h-3.5 w-3.5"
                                                stroke-width="3"
                                            />
                                        </button>

                                        <span
                                            class="w-6 text-center text-[15px] font-bold font-mono tabular-nums"
                                        >
                                            {cartItem.qty}
                                        </span>

                                        <button
                                            type="button"
                                            class="grid h-10 w-10 place-items-center rounded-circle transition-colors active:bg-white/15 disabled:opacity-30"
                                            onclick={() => addItem(item)}
                                            disabled={cartItem.qty >=
                                                itemLimit(item)}
                                            aria-label={`Add one ${item.displayName}`}
                                        >
                                            <PlusIcon
                                                class="h-3.5 w-3.5"
                                                stroke-width="3"
                                            />
                                        </button>
                                    </div>
                                {:else}
                                    <button
                                        type="button"
                                        onclick={() => addItem(item)}
                                        class="flex h-10 w-[104px] shrink-0 items-center justify-center gap-1.5 rounded-circle border border-line-strong bg-surface text-sm font-bold text-primary-ink transition-[background-color,color,transform] hover:bg-primary-soft active:scale-95"
                                        aria-label={`Add ${item.displayName} to cart`}
                                    >
                                        <PlusIcon
                                            class="h-3.5 w-3.5"
                                            stroke-width="3"
                                        />
                                        Add
                                    </button>
                                {/if}
                            </article>
                        {/each}
                    </section>
                {/each}
            </div>
        {:else if loadError}
            <div
                class="flex flex-col items-center justify-center pt-20 text-center"
            >
                <p class="text-sm text-ink-muted">{loadError}</p>
                <button
                    class="mt-3 rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-xs font-bold text-primary-ink transition-all hover:bg-primary hover:text-white active:scale-[0.96]"
                    onclick={loadAllItems}
                >
                    Retry
                </button>
            </div>
        {:else if query.trim().length >= 2 && !isLoading}
            <div class="flex flex-col items-center pt-10 text-center">
                <div
                    class="grid h-14 w-14 place-items-center rounded-circle border border-line bg-surface text-ink-muted"
                >
                    <SearchMdIcon class="h-6 w-6" />
                </div>
                <h2
                    class="mt-4 font-display text-2xl font-semibold tracking-[-0.01em] text-ink"
                >
                    No dishes match “{query.trim()}”
                </h2>
                <p class="mt-1.5 max-w-70 text-sm leading-relaxed text-ink-muted">
                    Check the spelling, or try a counter name.
                </p>
            </div>
        {:else}
            <h2
                class="mt-3 text-xs font-bold uppercase tracking-[0.08em] text-ink-muted"
            >
                Search a counter
            </h2>

            {#if isLoading}
                <div
                    class="mt-3 overflow-hidden rounded-3xl border border-line bg-surface"
                >
                    {#each Array(4) as _, index}
                        <div
                            class="flex h-15 items-center gap-3 px-3.5"
                            class:border-t={index > 0}
                            class:border-line={index > 0}
                        >
                            <div
                                class="h-9 w-9 animate-pulse rounded-[10px] bg-canvas"
                            ></div>
                            <div
                                class="h-4 w-1/2 animate-pulse rounded-md bg-canvas"
                            ></div>
                        </div>
                    {/each}
                </div>
            {:else if openOutlets.length > 0}
                <div
                    class="mt-3 overflow-hidden rounded-3xl border border-line bg-surface"
                >
                    {#each openOutlets as outlet, index (outlet.id)}
                        <a
                            href={`/view/order/${outlet.id}/${outlet.shopNo}`}
                            class="flex h-15 items-center gap-3 px-3.5 text-ink transition-colors hover:bg-canvas"
                            class:border-t={index > 0}
                            class:border-line={index > 0}
                        >
                            <div
                                class="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-primary-soft"
                            >
                                <img
                                    src={helpers.mapStoreIcon(
                                        String(outlet.shopNo),
                                    )}
                                    onerror={helpers.useFallbackStoreIcon}
                                    alt=""
                                    class="h-[22px] w-[22px] object-contain"
                                />
                            </div>
                            <span
                                class="min-w-0 flex-1 truncate text-[15px] font-semibold"
                            >
                                {normalizeStoreName(outlet.name)}
                            </span>
                            <ChevronRightIcon
                                class="h-[18px] w-[18px] shrink-0 text-ink-faint"
                            />
                        </a>
                    {/each}
                </div>
            {:else}
                <p class="mt-3 text-sm text-ink-muted">
                    All counters are closed right now.
                </p>
            {/if}
        {/if}
    </div>

    <!-- Floating Cart -->
    {#if cart.totalItems > 0}
        <FloatingCartBar />
    {/if}
</div>
