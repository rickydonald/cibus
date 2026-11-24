<script lang="ts">
    import ContentWrapper from "#lib/components/ui/ContentWrapper.svelte";
    import MainContainer from "#lib/components/ui/MainContainer.svelte";
    import { ChevronRightIcon } from "@untitled-theme/icons-svelte";

    import { goto } from "$app/navigation";
    import { onMount } from "svelte";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import {
        cacheEatRightProfile,
        getCachedEatRightProfile,
        type CachedEatRightProfile,
    } from "#lib/client/eatright-profile.ts";

    import { cart } from "#lib/store/cart.svelte.ts";

    import FloatingCartBar from "#lib/components/custom/FloatingCartBar.svelte";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { Plus, Search, Settings } from "@lucide/svelte";
    import helpers from "#lib/helpers.ts";
    import {
        greetingName,
        normalizePersonName,
    } from "#lib/utils/person-name.ts";
    import { normalizeStoreName } from "#lib/utils/display-text.ts";

    type Outlet = {
        id: number;
        name: string;
        shopNo: number;
        isClosed: boolean;
    };

    type EatRightAccountDetails = {
        name: string;
        userid: string;
        walletBalance: string;
        outlets: Outlet[];
    };

    let accountDetails = $state<EatRightAccountDetails | null>(null);
    let cachedProfile = $state<CachedEatRightProfile | null>(null);
    let navigatingOutletId = $state<number | null>(null);
    let hasCurrentOrder = $state<boolean>(false);

    let isAccountLoading: boolean = $state(false);

    function getBalanceMajor(balanceStr: string | undefined): string {
        if (!balanceStr) return "--";
        const num = parseFloat(balanceStr);
        return Math.floor(num).toString();
    }

    function getBalanceMinor(balanceStr: string | undefined): string {
        if (!balanceStr) return "00";
        const num = parseFloat(balanceStr);
        const fixed = num.toFixed(2);
        return fixed.split(".")[1] || "00";
    }

    /**
     * Method to get Account Details from Backend API
     */
    async function getAccountDetails() {
        try {
            isAccountLoading = true;
            const response = await fetchEatRight("/api/v1/account/show");
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode)) {
                    return;
                }

                throw new Error(
                    data.error ?? "Unable to load EatRight account",
                );
            }

            accountDetails = data;
            cachedProfile = cacheEatRightProfile(data.name, data.userid);
        } catch (error) {
            console.error(error);
        } finally {
            isAccountLoading = false;
        }
    }

    onMount(() => {
        cachedProfile = getCachedEatRightProfile();
        getAccountDetails();
    });

    // iOS opens the keyboard only for focus() inside the tap, so focus a hidden
    // input now; the search page moves focus to its real field and removes this.
    function openSearch(event: MouseEvent) {
        event.preventDefault();
        const proxy = document.createElement("input");
        proxy.id = "search-focus-proxy";
        proxy.setAttribute("aria-hidden", "true");
        proxy.tabIndex = -1;
        proxy.style.cssText =
            "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
        document.body.appendChild(proxy);
        proxy.focus();
        goto("/view/search?focus=1");
    }

    async function handleNavigation(outletId: number, shopNo: number) {
        if (navigatingOutletId !== null) return;
        navigatingOutletId = outletId;
        try {
            await goto(`/view/order/${outletId}/${shopNo}`);
        } catch (error) {
            console.error(error);
            navigatingOutletId = null;
        }
    }

    const allOutletsClosed = $derived(
        accountDetails?.outlets && accountDetails.outlets.length > 0
            ? accountDetails.outlets.every((o) => o.isClosed)
            : false,
    );
    const sortedOutlets = $derived.by(() =>
        [...(accountDetails?.outlets ?? [])].sort(
            (left, right) => Number(left.isClosed) - Number(right.isClosed),
        ),
    );

    const hasFloatingCart = $derived(
        cart.totalItems > 0 && !allOutletsClosed,
    );

    // Normalize Wallet Username
    const profile = $derived(cachedProfile);
    const walletOwnerName = $derived.by(() => {
        return greetingName(profile?.name, true);
    });

    // First + last initials for the avatar ("Ricky Donald" -> "RD").
    const profileInitials = $derived.by(() => {
        const words = normalizePersonName(profile?.name, {
            casing: "title",
            part: "full",
        })
            .split(/\s+/)
            .filter(Boolean);
        if (words.length === 0) return "";
        const first = words[0][0];
        const last = words.length > 1 ? words[words.length - 1][0] : "";
        return (first + last).toUpperCase();
    });

    // Check the current account belongs to student
    const isStudent = $derived.by(() => {
        return /^\d{2}-[A-Z]{3}-\d{3}$/.test(cachedProfile?.userid ?? "");
    });

    // Greeting based on Department
    const isFrenchDept = $derived(
        cachedProfile?.userid.split("-")[1].slice(1, 3) === "FR",
    );
    const isTamilDept = $derived(
        cachedProfile?.userid.split("-")[1].slice(1, 3) === "TL",
    );

    /**
     * Method to return Greet
     */
    function returnGreet(): string {
        if (isStudent) {
            if (isFrenchDept) return "Bonjour";
            else if (isTamilDept) return "Vanakkam";
            else return "Hello";
        } else {
            return "Hello";
        }
    }
</script>

<MainContainer>
    <div class="safe-top-offset antialiased">
        <div class="min-h-screen w-full">
            <ContentWrapper>
                <!-- Greeting + Wallet Card -->
                <div class="pt-1 px-5 max-w-md mx-auto lg:max-w-2xl">
                    <div
                        style:corner-shape="round"
                        class="relative overflow-hidden rounded-3xl bg-primary bg-[linear-gradient(140deg,rgba(255,255,255,0.18),rgba(255,255,255,0.04)_35%,rgba(255,255,255,0)_55%),linear-gradient(320deg,rgba(120,26,4,0.30),rgba(120,26,4,0)_50%)] py-4 pl-4.5 pr-4 text-white shadow-card"
                    >
                        <!-- Account row: opens settings -->
                        <a
                            href="/view/settings"
                            aria-label="Open Account Settings"
                            class="flex items-center gap-3 text-white"
                        >
                            <span
                                class="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-circle border-[1.5px] border-white/55 bg-[rgba(110,22,4,0.32)] text-sm font-bold tracking-[0.04em]"
                                aria-hidden="true"
                            >
                                {profileInitials}
                            </span>
                            <span class="min-w-0 flex-1">
                                {#if walletOwnerName}
                                    <span
                                        class="block text-xs font-semibold leading-snug"
                                    >
                                        {returnGreet()},
                                    </span>
                                    <h1
                                        class="truncate text-[17px] font-bold leading-tight tracking-[-0.01em]"
                                    >
                                        {walletOwnerName}
                                    </h1>
                                {:else}
                                    <h1
                                        class="truncate text-[17px] font-bold leading-tight tracking-[-0.01em]"
                                    >
                                        Welcome
                                    </h1>
                                {/if}
                            </span>
                            <span class="flex shrink-0 items-center gap-1.5">
                                <Settings size="18" aria-hidden="true" />
                                <ChevronRightIcon class="h-[18px] w-[18px]" />
                            </span>
                        </a>

                        <div class="my-4 h-px bg-white/20"></div>

                        <div class="flex items-end justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-xs font-semibold">
                                    Wallet balance
                                </p>
                                <div class="mt-0.5 h-10 flex items-center">
                                    {#if accountDetails}
                                        <h2
                                            class="truncate font-mono text-[30px] font-medium leading-none tabular-nums"
                                        >
                                            ₹{getBalanceMajor(
                                                accountDetails?.walletBalance,
                                            )}.{getBalanceMinor(
                                                accountDetails?.walletBalance,
                                            )}
                                        </h2>
                                    {:else}
                                        <div
                                            class="h-8 w-32 animate-pulse rounded-circle bg-white/15"
                                        ></div>
                                    {/if}
                                </div>
                            </div>

                            <button
                                onclick={() =>
                                    goto("/view/wallet?action=add-money")}
                                class="h-11 shrink-0 rounded-circle bg-surface px-4 text-sm text-primary-ink flex items-center gap-1.5 font-bold hover:bg-primary-soft active:scale-98 transition whitespace-nowrap"
                                aria-label="Add Money to Wallet"
                            >
                                <Plus size="16" strokeWidth={2.5} />
                                <span>Add money</span>
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Search shortcut: opens the Search tab -->
                <div class="mt-3 px-5 max-w-md mx-auto lg:max-w-2xl">
                    <a
                        href="/view/search?focus=1"
                        onclick={openSearch}
                        class="flex h-12 items-center gap-2.5 rounded-circle border border-line bg-surface px-4 text-sm font-medium text-ink-faint transition-[border-color,transform] hover:border-line-strong active:scale-[0.99]"
                    >
                        <Search size="18" class="shrink-0 text-ink-muted" />
                        Search dishes or counters
                    </a>
                </div>

                <!-- Section Subheader -->
                <div class="mt-6 px-5 max-w-md mx-auto lg:max-w-2xl">
                    <h2
                        class="pl-[17px] text-xs font-bold uppercase tracking-[0.08em] text-ink-muted"
                    >
                        Food counters
                    </h2>
                </div>

                <!-- Outlets list: one card, numbered rows -->
                <div
                    class="mt-2.5 px-5 max-w-md mx-auto lg:max-w-2xl"
                    class:pb-cart-float={hasFloatingCart && !hasCurrentOrder}
                    class:pb-current-order-float={hasCurrentOrder &&
                        !hasFloatingCart}
                    class:pb-cart-order-float={hasFloatingCart &&
                        hasCurrentOrder}
                >
                    <div
                        style:corner-shape="round"
                        class="overflow-hidden rounded-3xl border border-line bg-surface"
                    >
                        {#if accountDetails}
                            {#each sortedOutlets as outlet, index (outlet.id)}
                                {@const isNavigating =
                                    navigatingOutletId === outlet.id}
                                <button
                                    onclick={() =>
                                        handleNavigation(
                                            outlet.id,
                                            outlet.shopNo,
                                        )}
                                    disabled={outlet.isClosed ||
                                        navigatingOutletId !== null}
                                    aria-busy={isNavigating}
                                    class="group flex min-h-[68px] w-full items-center gap-3 py-3 pl-4 pr-3.5 text-left transition-colors hover:bg-canvas active:bg-canvas disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                    class:border-t={index > 0}
                                    class:border-line={index > 0}
                                    class:opacity-60={navigatingOutletId !==
                                        null && !isNavigating}
                                >
                                    <div
                                        style:corner-shape="round"
                                        class={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${
                                            outlet.isClosed
                                                ? "bg-canvas"
                                                : "bg-primary-soft"
                                        }`}
                                    >
                                        <img
                                            src={helpers.mapStoreIcon(
                                                String(outlet.shopNo),
                                            )}
                                            alt=""
                                            class="h-7 w-7 object-contain"
                                            class:grayscale={outlet.isClosed}
                                            class:opacity-60={outlet.isClosed}
                                        />
                                    </div>

                                    <div class="min-w-0 flex-1">
                                        <h3
                                            class={`truncate text-[15px] font-semibold ${
                                                outlet.isClosed
                                                    ? "text-ink-muted"
                                                    : "text-ink"
                                            }`}
                                        >
                                            {normalizeStoreName(outlet.name)}
                                        </h3>
                                        {#if outlet.isClosed}
                                            <p
                                                class="mt-0.5 text-xs font-semibold text-ink-faint"
                                            >
                                                Closed
                                            </p>
                                        {/if}
                                    </div>

                                    {#if isNavigating}
                                        <Spinner
                                            size={18}
                                            class="shrink-0 text-primary-ink"
                                        />
                                    {:else if !outlet.isClosed}
                                        <ChevronRightIcon
                                            class="h-[18px] w-[18px] shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5"
                                        />
                                    {/if}
                                </button>
                            {/each}
                        {:else}
                            {#each Array(4) as _, index}
                                <div
                                    class="flex min-h-[68px] items-center gap-3 py-3 pl-4 pr-3.5"
                                    class:border-t={index > 0}
                                    class:border-line={index > 0}
                                >
                                    <div
                                        style:corner-shape="round"
                                        class="h-11 w-11 animate-pulse rounded-xl bg-canvas"
                                    ></div>
                                    <div class="flex-1">
                                        <div
                                            class="h-4 w-1/2 animate-pulse rounded-md bg-canvas"
                                        ></div>
                                    </div>
                                </div>
                            {/each}
                        {/if}
                    </div>
                </div>
            </ContentWrapper>
        </div>

        <!-- Sticky Bottom Floating Action Overlay Tray -->
        {#if hasFloatingCart}
            <FloatingCartBar />
        {/if}
    </div>
</MainContainer>
