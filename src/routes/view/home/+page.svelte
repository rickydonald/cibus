<script lang="ts">
    import ContentWrapper from "#lib/components/ui/ContentWrapper.svelte";
    import MainContainer from "#lib/components/ui/MainContainer.svelte";
    import { ChevronRightIcon, XCloseIcon } from "@untitled-theme/icons-svelte";

    import { goto } from "$app/navigation";
    import { onMount, untrack } from "svelte";
    import PasskeySheet from "#lib/components/custom/PasskeySheet.svelte";
    import { listPasskeys, supportsPasskeys } from "#lib/client/passkeys.ts";
    import { isGuestUserId } from "#lib/password-reset.ts";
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
    import { KeyRound, MessageSquareText, Plus, Settings } from "@lucide/svelte";
    import { slide } from "svelte/transition";
    import helpers from "#lib/helpers.ts";
    import {
        avatarUrl,
        greetingName,
        personInitials,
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
    let scrollY = $state(0);
    let cachedProfile = $state<CachedEatRightProfile | null>(null);
    let navigatingOutletId = $state<number | null>(null);
    let hasCurrentOrder = $state<boolean>(false);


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

    async function getAccountDetails() {
        try {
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
        }
    }

    // Once closed (or opened), the feedback prompt stays gone on this device.
    const FEEDBACK_PROMPT_KEY = "kairos:eatright:feedback-prompt-dismissed";
    let showFeedbackPrompt = $state(false);

    function dismissFeedbackPrompt() {
        showFeedbackPrompt = false;
        try {
            localStorage.setItem(FEEDBACK_PROMPT_KEY, "1");
        } catch {
            // Storage blocked: it just hides for this visit.
        }
    }

    // Shown until the account has a passkey, or closed for good on this device.
    const PASSKEY_PROMPT_KEY = "kairos:eatright:passkey-prompt-dismissed";
    let showPasskeyPrompt = $state(false);
    let passkeySheetOpen = $state(false);
    // Both prompts start collapsed like a notification stack; a tap fans them out.
    let promptsExpanded = $state(false);
    const promptsStacked = $derived(
        showPasskeyPrompt && showFeedbackPrompt && !promptsExpanded,
    );

    async function refreshPasskeyPrompt() {
        try {
            if (
                localStorage.getItem(PASSKEY_PROMPT_KEY) === "1" ||
                !supportsPasskeys()
            ) {
                showPasskeyPrompt = false;
                return;
            }
            showPasskeyPrompt = (await listPasskeys()).length === 0;
        } catch {
            showPasskeyPrompt = false;
        }
    }

    function dismissPasskeyPrompt() {
        showPasskeyPrompt = false;
        try {
            localStorage.setItem(PASSKEY_PROMPT_KEY, "1");
        } catch {
            // Storage blocked: it just hides for this visit.
        }
    }

    // Runs on load and each time the sheet closes, so a new passkey hides the card.
    $effect(() => {
        if (!passkeySheetOpen) untrack(() => void refreshPasskeyPrompt());
    });

    onMount(() => {
        cachedProfile = getCachedEatRightProfile();
        getAccountDetails();
        try {
            showFeedbackPrompt =
                localStorage.getItem(FEEDBACK_PROMPT_KEY) !== "1";
        } catch {
            showFeedbackPrompt = false;
        }
    });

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

    const hasFloatingCart = $derived(cart.totalItems > 0 && !allOutletsClosed);

    // Normalize Wallet Username
    const profile = $derived(cachedProfile);
    const walletOwnerName = $derived.by(() => {
        return greetingName(profile?.name, true);
    });

    const profileInitials = $derived(personInitials(profile?.name));
    const profileAvatar = $derived(avatarUrl(profile?.userid));

    // Check the current account belongs to student
    const isStudent = $derived.by(() => {
        return /^\d{2}-[A-Z]{3}-(?:[A-Z]{2}-)?\d{3}$/.test(cachedProfile?.userid ?? "");
    });

    // Greeting based on Department
    const dept = $derived(cachedProfile?.userid.split("-")[1]?.slice(1, 3));

    function returnGreet(): string {
        if (isStudent) {
            if (dept === "FR") return "Bonjour";
            if (dept === "TL") return "Vanakkam";
        }
        return "Hello";
    }
</script>

<svelte:window bind:scrollY />

<MainContainer>
    <div class="antialiased">
        <div class="min-h-screen w-full">
            <ContentWrapper>
                <!-- Greeting + wallet on a striped food-stall awning -->
                <div class="mx-auto max-w-md sm:px-5 sm:pt-4 lg:max-w-2xl">
                    <!-- iOS tints the status bar from a fixed element at the top; this continues the stripes up there until the awning scrolls away. -->
                    <div
                        class="awning-status pointer-events-none fixed inset-x-0 top-0 z-30 sm:hidden"
                        class:faded={scrollY > 40}
                        aria-hidden="true"
                    ></div>
                    <div class="awning text-white">
                        <div class="awning-body px-5 pb-4.5 sm:rounded-t-3xl">
                            <!-- Account row: opens settings -->
                            <a
                                href="/view/settings"
                                aria-label="Open Account Settings"
                                class="group flex items-center gap-3 text-white"
                            >
                                <span
                                    class="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-circle bg-white text-sm font-bold tracking-[0.04em] text-primary-ink shadow-[0_2px_8px_rgba(110,22,4,0.25)] ring-2 ring-white/30"
                                    aria-hidden="true"
                                >
                                    {profileInitials}
                                    {#if profileAvatar}
                                        <!-- Initials stay underneath if the image can't load. -->
                                        <img
                                            src={profileAvatar}
                                            alt=""
                                            class="absolute inset-0 h-full w-full"
                                            onerror={(event) =>
                                                event.currentTarget.remove()}
                                        />
                                    {/if}
                                </span>
                                <span class="min-w-0 flex-1">
                                    {#if walletOwnerName}
                                        <span
                                            class="block text-[13px] font-medium leading-snug text-white/80"
                                        >
                                            {returnGreet()},
                                        </span>
                                        <h1
                                            class="truncate text-[19px] font-bold leading-tight tracking-[-0.015em]"
                                        >
                                            {walletOwnerName}
                                        </h1>
                                    {:else}
                                        <h1
                                            class="truncate text-[19px] font-bold leading-tight tracking-[-0.015em]"
                                        >
                                            Welcome
                                        </h1>
                                    {/if}
                                </span>
                                <span
                                    class="grid h-11 w-11 shrink-0 place-items-center rounded-circle bg-white/14 ring-1 ring-inset ring-white/25 transition-colors group-hover:bg-white/20"
                                    aria-hidden="true"
                                >
                                    <Settings size="19" />
                                </span>
                            </a>

                            <!-- Wallet inset -->
                            <div
                                class="mt-5 flex items-center justify-between gap-3 rounded-[20px] bg-[rgba(110,22,4,0.30)] py-3.5 pl-4 pr-3"
                            >
                                <div class="min-w-0">
                                    <p
                                        class="text-xs font-semibold text-white/80"
                                    >
                                        Wallet balance
                                    </p>
                                    <div class="mt-1 flex h-9 items-center">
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
                                    class="flex h-10.5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-circle bg-surface pl-3.5 pr-4 text-sm font-bold text-primary-ink transition hover:bg-primary-soft active:scale-98"
                                    aria-label="Add Money to Wallet"
                                >
                                    <Plus size="16" strokeWidth={2.5} />
                                    <span>Add money</span>
                                </button>
                            </div>
                        </div>
                        <!-- Scalloped awning edge -->
                        <div class="awning-edge" aria-hidden="true"></div>
                    </div>
                </div>

                {#if showPasskeyPrompt || showFeedbackPrompt}
                    <!-- Prompts: a collapsed stack when both show; tap to expand -->
                    <div
                        class="mt-4 max-w-md mx-auto lg:max-w-2xl"
                        out:slide={{ duration: 220 }}
                    >
                        <div class="relative flex flex-col gap-2 px-5">
                            {#if showPasskeyPrompt}
                            <div class="relative z-10" out:slide={{ duration: 220 }}>
                                <div
                                    class="flex items-center gap-1 rounded-circle border border-line bg-surface py-1 pl-1 pr-1"
                                >
                                    <button
                                        type="button"
                                        onclick={() => (passkeySheetOpen = true)}
                                        class="flex min-w-0 flex-1 items-center gap-2.5 rounded-circle py-1.5 pl-1.5 pr-2 text-left text-sm transition-transform active:scale-[0.99]"
                                    >
                                        <span
                                            class="grid h-8 w-8 shrink-0 place-items-center rounded-circle bg-primary-soft text-primary-ink"
                                        >
                                            <KeyRound size={16} />
                                        </span>
                                        <span
                                            class="min-w-0 truncate font-medium text-ink-muted"
                                        >
                                            Skip the password.
                                            <span class="font-semibold text-primary-ink"
                                                >Add a passkey</span
                                            >
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        class="grid h-9 w-9 shrink-0 place-items-center rounded-circle text-ink-faint transition-colors hover:bg-canvas hover:text-ink"
                                        aria-label="Dismiss passkey prompt"
                                        onclick={dismissPasskeyPrompt}
                                    >
                                        <XCloseIcon class="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                            {/if}
                            {#if showFeedbackPrompt}
                            <div
                                class="relative origin-bottom transition-[margin,transform,opacity] duration-300 ease-out {promptsStacked
                                    ? '-mt-[44px] scale-[0.94] opacity-60'
                                    : ''}"
                                inert={promptsStacked}
                                out:slide={{ duration: 220 }}
                            >
                                <div
                                    class="flex items-center gap-1 rounded-circle border border-line bg-surface py-1 pl-1 pr-1"
                                >
                                    <a
                                        href="/view/feedback"
                                        onclick={dismissFeedbackPrompt}
                                        class="flex min-w-0 flex-1 items-center gap-2.5 rounded-circle py-1.5 pl-1.5 pr-2 text-sm transition-transform active:scale-[0.99]"
                                    >
                                        <span
                                            class="grid h-8 w-8 shrink-0 place-items-center rounded-circle bg-primary-soft text-primary-ink"
                                        >
                                            <MessageSquareText size={16} />
                                        </span>
                                        <span
                                            class="min-w-0 truncate font-medium text-ink-muted"
                                        >
                                            Got a minute?
                                            <span class="font-semibold text-primary-ink"
                                                >Share feedback</span
                                            >
                                        </span>
                                    </a>
                                    <button
                                        type="button"
                                        class="grid h-9 w-9 shrink-0 place-items-center rounded-circle text-ink-faint transition-colors hover:bg-canvas hover:text-ink"
                                        aria-label="Dismiss feedback prompt"
                                        onclick={dismissFeedbackPrompt}
                                    >
                                        <XCloseIcon class="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                            {/if}
                            {#if promptsStacked}
                                <button
                                    type="button"
                                    class="absolute inset-0 z-20 rounded-circle"
                                    aria-label="Show 2 suggestions"
                                    onclick={() => (promptsExpanded = true)}
                                ></button>
                            {/if}
                        </div>
                    </div>
                {/if}
                <!-- Section Subheader -->
                <div class="mt-6 px-5 max-w-md mx-auto lg:max-w-2xl">
                    <h2
                        class="pl-4.25 text-xs font-bold uppercase tracking-[0.08em] text-ink-muted"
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
                                            onerror={helpers.useFallbackStoreIcon}
                                            alt=""
                                            class="h-7 w-7 object-contain"
                                            class:grayscale={outlet.isClosed}
                                            class:opacity-60={outlet.isClosed}
                                        />
                                    </div>

                                    <div class="min-w-0 flex-1">
                                        <h3
                                            class={`truncate text-[16px] font-semibold ${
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

                <!-- Feedback prompt: one quiet line, gone for good once closed -->
            </ContentWrapper>
        </div>

        <!-- Sticky Bottom Floating Action Overlay Tray -->
        {#if hasFloatingCart}
            <FloatingCartBar />
        {/if}
    </div>
</MainContainer>

<PasskeySheet
    bind:open={passkeySheetOpen}
    isGuestAccount={isGuestUserId(accountDetails?.userid ?? cachedProfile?.userid)}
/>

<style>
    /* Food-stall awning: two close reds so the stripes read as texture, not contrast. */
    .awning {
        --stripe-a: var(--color-primary);
        --stripe-b: #e63e1a;
        --stripe: 28px;
    }
    .awning-body {
        padding-top: calc(env(safe-area-inset-top, 0px) + 2.5rem);
        background: repeating-linear-gradient(
            90deg,
            var(--stripe-a) 0 var(--stripe),
            var(--stripe-b) var(--stripe) calc(var(--stripe) * 2)
        );
    }
    /* Half circles that continue each stripe, like the hem of a stall awning. */
    .awning-edge {
        height: 14px;
        background:
            radial-gradient(
                    circle at 50% 0,
                    var(--stripe-a) 14px,
                    transparent 14.5px
                )
                0 0 / calc(var(--stripe) * 2) 14px repeat-x,
            radial-gradient(
                    circle at 50% 0,
                    var(--stripe-b) 14px,
                    transparent 14.5px
                )
                var(--stripe) 0 / calc(var(--stripe) * 2) 14px repeat-x;
        filter: drop-shadow(0 4px 4px rgb(120 26 4 / 0.14));
    }
    .awning-status {
        height: env(safe-area-inset-top, 0px);
        background: repeating-linear-gradient(
            90deg,
            var(--color-primary) 0 28px,
            #e63e1a 28px 56px
        );
        transition: opacity 200ms ease;
    }
    .awning-status.faded {
        opacity: 0;
    }
    @media (min-width: 640px) {
        .awning-body {
            padding-top: 1.25rem;
        }
    }
</style>
