<script lang="ts">
    import type { PageProps } from "./$types";
    import { cart } from "#lib/store/cart.svelte.ts";
    import { availableItemQuantity } from "#lib/cart-quantity.ts";
    import { onMount } from "svelte";
    import {
        ArrowLeftIcon,
        MinusIcon,
        PlusIcon,
        RefreshCw01Icon,
        SearchMdIcon,
        ShoppingBag01Icon,
        XCloseIcon,
    } from "@untitled-theme/icons-svelte";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import FloatingCartBar from "#lib/components/custom/FloatingCartBar.svelte";
    import helpers from "#lib/helpers.ts";
    import {
        normalizeMenuCategory,
        normalizeMenuItemName,
        normalizeStoreName,
    } from "#lib/utils/display-text.ts";
    import { contentReveal } from "#lib/utils/transitions.ts";
    import { goto } from "$app/navigation";

    let { params }: PageProps = $props();

    type MenuItem = {
        id: number;
        itemname: string;
        amount: number;
        available_qty: number;
        categoryname: string;
        outletname: string;
        outletid: number;
    };

    type DisplayMenuItem = MenuItem & {
        displayName: string;
        displayCategory: string;
    };

    let items = $state<MenuItem[]>([]);
    let search = $state("");
    let selectedCategory = $state("All");
    let isLoading = $state(true);
    let loadError = $state("");
    let isHeaderCollapsed = $state(false);
    let isScrolled = $state(false);
    let isSearchOpen = $state(false);
    let searchInput = $state<HTMLInputElement>();
    let stickyHeader = $state<HTMLElement>();
    let lastScrollY = 0;
    let scrollTravel = 0;

    async function getItems() {
        isLoading = true;
        loadError = "";

        try {
            const response = await fetchEatRight(
                `/api/v1/outlets/menu/${params.outlet_id}/${params.shop_no}`,
            );
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode)) {
                    return;
                }
                throw new Error(data.error ?? "Unable to load this menu.");
            }

            items = Array.isArray(data) ? data : [];
        } catch (error) {
            loadError =
                error instanceof Error
                    ? error.message
                    : "Unable to load this menu.";
        } finally {
            isLoading = false;
        }
    }

    onMount(() => {
        void getItems();
    });

    const displayItems = $derived(
        items.map((item) => ({
            ...item,
            displayName: normalizeMenuItemName(item.itemname),
            displayCategory: normalizeMenuCategory(
                item.categoryname,
                item.outletname,
            ),
        })),
    );

    const outletName = $derived(
        items[0]?.outletname ? normalizeStoreName(items[0].outletname) : "Menu",
    );

    const categories = $derived([
        "All",
        ...new Set(
            displayItems
                .map((item) => item.displayCategory)
                .filter((category) => category && category !== "All"),
        ),
    ]);

    const filteredItems = $derived.by(() => {
        const query = search.trim().toLowerCase();

        return displayItems.filter((item) => {
            const matchesSearch =
                query.length === 0 ||
                `${item.displayName} ${item.displayCategory}`
                    .toLowerCase()
                    .includes(query);
            const matchesCategory =
                selectedCategory === "All" ||
                item.displayCategory === selectedCategory;

            return matchesSearch && matchesCategory;
        });
    });

    const menuGroups = $derived.by(() => {
        const groups = new Map<string, DisplayMenuItem[]>();

        for (const item of filteredItems) {
            if (item.available_qty <= 0) continue;

            const existing = groups.get(item.displayCategory);
            if (existing) {
                existing.push(item);
            } else {
                groups.set(item.displayCategory, [item]);
            }
        }

        const availableGroups = Array.from(
            groups,
            ([category, groupedItems]) => ({
                category,
                items: groupedItems,
                unavailable: false,
            }),
        );
        const unavailableItems = filteredItems.filter(
            (item) => item.available_qty <= 0,
        );

        if (unavailableItems.length > 0) {
            availableGroups.push({
                category: "Sold out",
                items: unavailableItems,
                unavailable: true,
            });
        }

        return availableGroups;
    });

    const hasActiveFilters = $derived(
        search.trim().length > 0 || selectedCategory !== "All",
    );

    function clearFilters() {
        search = "";
        selectedCategory = "All";
    }

    // Splits a name around the typed query so the match can be highlighted.
    function highlightParts(text: string) {
        const q = search.trim();
        const start = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
        if (start < 0) return { before: text, match: "", after: "" };
        return {
            before: text.slice(0, start),
            match: text.slice(start, start + q.length),
            after: text.slice(start + q.length),
        };
    }

    function prefersReducedMotion() {
        return (
            typeof window !== "undefined" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
        );
    }

    // The input is always mounted so focus() runs inside the tap; iOS only opens the keyboard then.
    function openSearch() {
        isSearchOpen = true;
        isHeaderCollapsed = false;
        searchInput?.focus({ preventScroll: true });
    }

    function closeSearch() {
        search = "";
        isSearchOpen = false;
        searchInput?.blur();
    }

    // Sliding highlight behind the selected category chip.
    let chipNav = $state<HTMLElement>();
    let chipEls = $state<HTMLButtonElement[]>([]);
    let indicator = $state({ x: 0, w: 0 });
    let indicatorReady = $state(false);

    function measureIndicator() {
        const el = chipEls[categories.indexOf(selectedCategory)];
        if (!el) return;
        indicator = { x: el.offsetLeft, w: el.offsetWidth };
    }

    $effect(() => {
        const el = chipEls[categories.indexOf(selectedCategory)];
        if (!el) return;
        indicator = { x: el.offsetLeft, w: el.offsetWidth };
        // Enable the slide only after the first placement, so it doesn't animate in from 0.
        if (!indicatorReady)
            requestAnimationFrame(() => (indicatorReady = true));
    });

    onMount(() => {
        document.fonts?.ready.then(measureIndicator);
        window.addEventListener("resize", measureIndicator);
        return () => window.removeEventListener("resize", measureIndicator);
    });

    function selectCategory(category: string, el: HTMLButtonElement) {
        selectedCategory = category;
        chipNav?.scrollTo({
            left: el.offsetLeft - (chipNav.clientWidth - el.offsetWidth) / 2,
            behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
    }

    function itemLimit(item: MenuItem) {
        return availableItemQuantity(item.available_qty);
    }

    function cartEntry(item: MenuItem) {
        return cart.items.find(
            (entry) => entry.id === item.id && entry.outletid === item.outletid,
        );
    }

    function addItem(item: MenuItem) {
        const limit = itemLimit(item);
        if (limit === 0) return;

        cart.add({
            id: item.id,
            itemname: item.itemname,
            amount: item.amount,
            outletid: item.outletid,
            outletname: item.outletname,
            shopno: Number(params.shop_no),
            available_qty: limit,
        });
    }

    function formatPrice(value: number) {
        const amount = Number(value);
        if (!Number.isFinite(amount)) return "--";
        return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    }

    // Hide after a deliberate push down, show on a small pull up. Distance is summed per
    // direction so slow drags and iOS momentum tails don't flicker the header.
    const HIDE_AFTER = 28;
    const SHOW_AFTER = 14;

    function handleWindowScroll() {
        // Clamp out iOS rubber-band overscroll so the bounce never reads as a direction change.
        const maxY = document.documentElement.scrollHeight - window.innerHeight;
        const y = Math.min(Math.max(window.scrollY, 0), Math.max(maxY, 0));
        isScrolled = y > 4;
        const delta = y - lastScrollY;
        lastScrollY = y;
        if (delta === 0) return;

        if (isSearchOpen || y <= (stickyHeader?.offsetHeight ?? 120)) {
            isHeaderCollapsed = false;
            scrollTravel = 0;
            return;
        }

        // Reset the running distance whenever the direction flips.
        scrollTravel =
            Math.sign(delta) === Math.sign(scrollTravel)
                ? scrollTravel + delta
                : delta;

        if (scrollTravel > HIDE_AFTER) isHeaderCollapsed = true;
        else if (scrollTravel < -SHOW_AFTER) isHeaderCollapsed = false;
    }
</script>

<svelte:window onscroll={handleWindowScroll} />

<div class="min-h-screen supports-[min-height:100dvh]:min-h-dvh text-ink antialiased">
    <div
        bind:this={stickyHeader}
        class="sticky-header sticky top-0 z-40"
        class:collapsed={isHeaderCollapsed && !isLoading}
        class:scrolled={isScrolled}
    >
        <div class="mx-auto max-w-lg lg:max-w-4xl">
            <header class="safe-top-offset px-5 pb-3.5">
                <!-- Top bar: back + search button, or back + open search field -->
                <div class="flex h-12 items-center">
                    <button
                        type="button"
                        onclick={() => goto("/view/home")}
                        class="press mr-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-circle border border-line bg-surface text-ink"
                        aria-label="Go back"
                    >
                        <ArrowLeftIcon class="h-5 w-5" />
                    </button>

                    <!-- One pill that stretches from the search button into the field -->
                    <div
                        class="search-pill relative ml-auto flex h-11 min-w-0 items-center overflow-hidden rounded-circle bg-surface"
                        class:open={isSearchOpen}
                    >
                        <SearchMdIcon
                            class="ml-2.75 h-4.75 w-4.75 shrink-0 text-ink"
                        />
                        <input
                            bind:this={searchInput}
                            bind:value={search}
                            type="search"
                            placeholder="Search this menu"
                            autocomplete="off"
                            aria-label="Search this menu"
                            tabindex={isSearchOpen ? 0 : -1}
                            onkeydown={(event) =>
                                event.key === "Escape" && closeSearch()}
                            class="search-input ml-2 min-w-0 flex-1 bg-transparent text-[15px] font-medium text-ink outline-none placeholder:text-ink-faint"
                        />
                        <button
                            type="button"
                            onclick={() => {
                                search = "";
                                searchInput?.focus();
                            }}
                            tabindex={isSearchOpen && search ? 0 : -1}
                            class="search-clear mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-circle bg-canvas text-ink-muted active:scale-90"
                            class:visible={isSearchOpen && search.length > 0}
                            aria-label="Clear search"
                        >
                            <XCloseIcon class="h-4 w-4" stroke-width="2.5" />
                        </button>

                        {#if !isSearchOpen}
                            <button
                                type="button"
                                onclick={openSearch}
                                class="absolute inset-0 rounded-circle"
                                aria-label="Search this menu"
                            ></button>
                        {/if}
                    </div>

                    <div
                        class="search-cancel shrink-0"
                        class:open={isSearchOpen}
                    >
                        <button
                            type="button"
                            onclick={closeSearch}
                            tabindex={isSearchOpen ? 0 : -1}
                            class="h-11 whitespace-nowrap pl-3 pr-0.5 text-sm font-bold text-primary-ink active:opacity-60"
                        >
                            Cancel
                        </button>
                    </div>
                </div>

                <!-- Counter title -->
                <div class="mt-4 flex items-center gap-3.5">
                    <div
                        class="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-surface shadow-[0_1px_2px_rgba(28,25,23,0.06),0_6px_16px_-8px_rgba(120,26,4,0.25)]"
                    >
                        <img
                            src={helpers.mapStoreIcon(String(params.shop_no))}
                            onerror={helpers.useFallbackStoreIcon}
                            alt=""
                            class="h-9 w-9 object-contain"
                        />
                    </div>
                    <div class="min-w-0 flex-1">
                        {#if isLoading}
                            <div
                                class="h-7 w-44 animate-pulse rounded-md bg-line"
                            ></div>
                            <div
                                class="mt-2 h-3.5 w-20 animate-pulse rounded bg-line/70"
                            ></div>
                        {:else}
                            <h1
                                class="truncate text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
                            >
                                {outletName}
                            </h1>
                            <p
                                class="mt-0.5 text-[13px] font-medium text-ink-faint"
                            >
                                Counter {params.shop_no}
                            </p>
                        {/if}
                    </div>
                </div>
            </header>

            {#if !isLoading && categories.length > 1}
                <nav
                    bind:this={chipNav}
                    class="no-scrollbar mask-gradient relative flex gap-2 overflow-x-auto px-5 pb-3.5"
                    aria-label="Menu categories"
                >
                    <span
                        class="chip-indicator pointer-events-none absolute left-0 top-0 z-10 h-10 rounded-circle bg-primary"
                        class:animated={indicatorReady}
                        style:transform={`translateX(${indicator.x}px)`}
                        style:width={`${indicator.w}px`}
                        aria-hidden="true"
                    ></span>
                    {#each categories as category, index}
                        {@const isSelected = selectedCategory === category}
                        <button
                            bind:this={chipEls[index]}
                            type="button"
                            onclick={(event) =>
                                selectCategory(category, event.currentTarget)}
                            aria-pressed={isSelected}
                            class={`menu-chip relative h-10 shrink-0 whitespace-nowrap rounded-circle px-4 text-sm font-semibold ring-1 ring-inset ${
                                isSelected
                                    ? "z-20 bg-transparent text-white ring-transparent"
                                    : "bg-surface text-ink ring-line hover:ring-line-strong"
                            }`}
                        >
                            <!-- White chips sit under the sliding highlight; the label sits above it. -->
                            <span class="relative z-20">{category}</span>
                        </button>
                    {/each}
                </nav>
            {/if}
        </div>
    </div>

    <main
        class="mx-auto max-w-lg px-5 pt-5 lg:max-w-4xl lg:pt-7"
        style:padding-bottom={cart.totalItems > 0
            ? "calc(env(safe-area-inset-bottom, 0px) + 6.25rem)"
            : "calc(env(safe-area-inset-bottom, 0px) + 2.5rem)"}
    >
        {#if isLoading}
            <div class="space-y-6">
                {#each Array(2) as _}
                    <section>
                        <div
                            class="ml-1 h-3 w-20 animate-pulse rounded bg-line"
                        ></div>
                        <div
                            class="mt-2.5 overflow-hidden rounded-3xl border border-line bg-surface"
                        >
                            {#each Array(3) as _, index}
                                <div
                                    class="flex items-center gap-3 py-4 pl-4 pr-3.5"
                                    class:border-t={index > 0}
                                    class:border-line={index > 0}
                                >
                                    <div class="min-w-0 flex-1 space-y-2.5">
                                        <div
                                            class="h-4 w-3/5 animate-pulse rounded bg-canvas"
                                        ></div>
                                        <div
                                            class="h-4 w-1/4 animate-pulse rounded bg-canvas"
                                        ></div>
                                    </div>
                                    <div
                                        class="h-10 w-26 shrink-0 animate-pulse rounded-circle bg-canvas"
                                    ></div>
                                </div>
                            {/each}
                        </div>
                    </section>
                {/each}
            </div>
        {:else if loadError}
            <div
                class="flex min-h-[52vh] flex-col items-center justify-center px-4 text-center"
                in:contentReveal={{ duration: 240 }}
            >
                <div
                    class="grid h-14 w-14 place-items-center rounded-circle bg-danger-soft text-danger"
                >
                    <ShoppingBag01Icon class="h-6 w-6" />
                </div>
                <h2 class="mt-4 text-base font-bold text-ink">
                    Could not load menu
                </h2>
                <p
                    class="mt-1 max-w-xs text-xs font-medium leading-relaxed text-ink-muted"
                >
                    {loadError}
                </p>
                <button
                    type="button"
                    class="btn-primary mt-5 h-11 px-5 text-xs"
                    onclick={getItems}
                >
                    <RefreshCw01Icon class="h-4 w-4" />
                    Try again
                </button>
            </div>
        {:else if filteredItems.length === 0}
            <div
                class="flex min-h-[44vh] flex-col items-center justify-center px-4 text-center"
                in:contentReveal={{ duration: 240 }}
            >
                <div
                    class="grid h-14 w-14 place-items-center rounded-circle border border-line bg-surface text-ink-muted"
                >
                    {#if items.length === 0}
                        <ShoppingBag01Icon class="h-6 w-6" />
                    {:else}
                        <SearchMdIcon class="h-6 w-6" />
                    {/if}
                </div>
                <h2
                    class="mt-4 text-2xl font-semibold tracking-[-0.01em] text-ink"
                >
                    {#if items.length === 0}
                        Menu unavailable
                    {:else if search.trim()}
                        No dishes match “{search.trim()}”
                    {:else}
                        No dishes here
                    {/if}
                </h2>
                <p
                    class="mt-1.5 max-w-xs text-sm leading-relaxed text-ink-muted"
                >
                    {items.length === 0
                        ? "This counter has not listed any items yet."
                        : "Try a different search or category."}
                </p>
                {#if hasActiveFilters}
                    <button
                        type="button"
                        class="mt-5 h-11 rounded-circle border border-line-strong bg-surface px-5 text-sm font-bold text-primary-ink transition-transform active:scale-95"
                        onclick={clearFilters}
                    >
                        Clear filters
                    </button>
                {/if}
            </div>
        {:else}
            <div class="space-y-6" in:contentReveal={{ duration: 260 }}>
                {#each menuGroups as group, groupIndex}
                    <section aria-labelledby={`menu-category-${groupIndex}`}>
                        <h2
                            id={`menu-category-${groupIndex}`}
                            class="px-4 text-xs font-bold uppercase tracking-[0.08em] text-ink-muted"
                        >
                            {group.category}
                        </h2>

                        <div
                            class={`mt-2.5 overflow-hidden rounded-3xl border border-line bg-surface lg:grid lg:grid-cols-2 ${
                                group.unavailable ? "" : "shadow-card"
                            }`}
                        >
                            {#each group.items as item, index (`${item.outletid}-${item.id}`)}
                                {@const selectedItem = cartEntry(item)}
                                {@const soldOut = item.available_qty <= 0}
                                {@const lowStock =
                                    !soldOut && item.available_qty <= 5}
                                {@const name = highlightParts(item.displayName)}

                                <article
                                    class={`flex items-center gap-3 py-3.5 pl-4 pr-3.5 ${
                                        index > 0 ? "border-t border-line" : ""
                                    } ${
                                        index % 2 === 1
                                            ? "lg:border-l lg:border-line"
                                            : ""
                                    } ${
                                        index === 1
                                            ? "lg:border-t-0"
                                            : index > 1
                                              ? "lg:border-t lg:border-line"
                                              : ""
                                    }`}
                                >
                                    <div class="min-w-0 flex-1">
                                        <h3
                                            class={`pr-4 text-[14px] font-bold leading-snug ${
                                                soldOut
                                                    ? "text-ink-muted"
                                                    : "text-ink"
                                            }`}
                                        >
                                            {name.before}<span
                                                class={`font-bold ${soldOut ? "" : "text-primary-ink"}`}
                                                >{name.match}</span
                                            >{name.after}
                                        </h3>
                                        {#if group.unavailable}
                                            <p
                                                class="mt-0.5 truncate text-xs font-medium text-ink-faint"
                                            >
                                                {item.displayCategory}
                                            </p>
                                        {/if}

                                        <div
                                            class="mt-1.5 flex flex-wrap items-baseline gap-x-2.5"
                                        >
                                            <span
                                                class={`font-sans text-sm font-semibold tabular-nums ${
                                                    soldOut
                                                        ? "text-ink-faint"
                                                        : "text-ink"
                                                }`}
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

                                    {#if selectedItem}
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
                                                {selectedItem.qty}
                                            </span>

                                            <button
                                                type="button"
                                                class="grid h-10 w-10 place-items-center rounded-circle transition-colors active:bg-white/15 disabled:opacity-30"
                                                onclick={() => addItem(item)}
                                                disabled={selectedItem.qty >=
                                                    itemLimit(item)}
                                                aria-label={`Add one ${item.displayName}`}
                                            >
                                                <PlusIcon
                                                    class="h-3.5 w-3.5"
                                                    stroke-width="3"
                                                />
                                            </button>
                                        </div>
                                    {:else if soldOut}
                                        <span
                                            class="flex h-8 shrink-0 items-center rounded-circle bg-line px-3 text-xs font-bold text-ink-muted"
                                        >
                                            Sold out
                                        </span>
                                    {:else}
                                        <button
                                            type="button"
                                            onclick={() => addItem(item)}
                                            class="flex h-10 w-26 shrink-0 items-center justify-center gap-1.5 rounded-circle border border-line-strong bg-surface text-sm font-bold text-primary-ink transition-[background-color,transform] hover:bg-primary-soft active:scale-95"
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
                        </div>
                    </section>
                {/each}
            </div>
        {/if}
    </main>

    {#if cart.totalItems > 0}
        <FloatingCartBar />
    {/if}
</div>

<style>
    .mask-gradient {
        -webkit-mask-image: linear-gradient(
            to right,
            black 90%,
            transparent 100%
        );
        mask-image: linear-gradient(to right, black 90%, transparent 100%);
    }

    input[type="search"]::-webkit-search-cancel-button {
        display: none;
    }

    /* Shows with a soft spring; hides a touch quicker so it gets out of the way. */
    /* Counter tint at the top, fading into the page by the chips; no line until the menu scrolls under. */
    .sticky-header {
        background: linear-gradient(
            180deg,
            color-mix(in srgb, var(--color-primary) 18%, var(--color-canvas)),
            var(--color-primary-soft) 55%,
            var(--color-canvas)
        );
        transform: translate3d(0, 0, 0);
        will-change: transform;
        transition:
            transform 420ms cubic-bezier(0.32, 0.72, 0, 1),
            box-shadow 220ms ease;
    }
    .sticky-header.scrolled {
        box-shadow: 0 10px 24px -14px rgba(28, 25, 23, 0.28);
    }
    .sticky-header.collapsed {
        transform: translate3d(0, calc(-100% - 1px), 0);
        transition-duration: 320ms;
    }

    /* iOS-style spring-ish curve shared by the search morph and chip slide. */
    .search-pill,
    .search-cancel,
    .chip-indicator.animated {
        --ease-spring: cubic-bezier(0.32, 0.72, 0, 1);
    }

    /* Closed: a 44px round button. Open: grows to fill the row. */
    .search-pill {
        flex: 0 0 44px;
        border: 1.5px solid var(--color-line);
        box-shadow: 0 0 0 0 var(--color-primary-soft);
        transition:
            flex-grow 440ms var(--ease-spring),
            border-color 220ms ease,
            box-shadow 320ms var(--ease-spring);
    }
    .search-pill.open {
        flex-grow: 1;
        border-color: var(--color-primary);
        box-shadow: 0 0 0 4px var(--color-primary-soft);
    }
    .search-pill:not(.open):active {
        transform: scale(0.94);
        transition: transform 120ms ease-out;
    }

    .search-input {
        opacity: 0;
        transition: opacity 140ms ease;
    }
    .search-pill.open .search-input {
        opacity: 1;
        transition: opacity 220ms ease 140ms;
    }

    .search-clear {
        opacity: 0;
        transform: scale(0.6);
        pointer-events: none;
        transition:
            opacity 160ms ease,
            transform 220ms var(--ease-spring, ease);
    }
    .search-clear.visible {
        opacity: 1;
        transform: scale(1);
        pointer-events: auto;
    }

    .search-cancel {
        max-width: 0;
        opacity: 0;
        overflow: hidden;
        transition:
            max-width 440ms var(--ease-spring),
            opacity 160ms ease;
    }
    .search-cancel.open {
        max-width: 5rem;
        opacity: 1;
        transition:
            max-width 440ms var(--ease-spring),
            opacity 240ms ease 160ms;
    }

    .chip-indicator.animated {
        transition:
            transform 380ms var(--ease-spring),
            width 380ms var(--ease-spring);
    }

    .menu-chip {
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        transition:
            color 220ms ease,
            box-shadow 220ms ease,
            transform 180ms cubic-bezier(0.32, 0.72, 0, 1);
    }
    .menu-chip:active {
        transform: scale(0.95);
        transition-duration: 220ms, 220ms, 80ms;
    }

    /* Quick, springy press feedback; no 300ms tap delay or grey flash. */
    .press {
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        transition: transform 160ms cubic-bezier(0.32, 0.72, 0, 1);
    }
    .press:active {
        transform: scale(0.94);
        transition-duration: 80ms;
    }

    @media (prefers-reduced-motion: reduce) {
        .sticky-header,
        .search-pill,
        .search-input,
        .search-clear,
        .search-cancel,
        .chip-indicator.animated,
        .menu-chip,
        .press {
            transition: none;
        }
    }
</style>
