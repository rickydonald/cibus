<script lang="ts">
    import { onMount, tick } from "svelte";
    import { Sheet } from "@ricky-donald/hades";
    import { flip } from "svelte/animate";
    import { fade, fly, scale } from "svelte/transition";
    import { cubicOut, quintOut } from "svelte/easing";
    import { prefersReducedMotion } from "svelte/motion";
    import {
        ArrowLeftIcon,
        CheckIcon,
        FingerprintPatternIcon,
        KeyRoundIcon,
        PlusIcon,
        RefreshCwIcon,
        ScanFaceIcon,
        TriangleAlertIcon,
        Trash2Icon,
        XIcon,
    } from "@lucide/svelte";
    import { toast } from "svelte-sonner";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { redirectIfEatRightConnectRequired } from "#lib/client/eatright-client.ts";
    import {
        MAX_PASSKEYS_PER_ACCOUNT,
        PasskeyApiError,
        formatPasskeyDate,
        formatPasskeyDateCompact,
        getPasskeyErrorMessage,
        listPasskeys,
        registerPasskey,
        revokePasskey,
        supportsPasskeys,
        type PasskeySummary,
    } from "#lib/client/passkeys.ts";

    let {
        open = $bindable(false),
        isGuestAccount = false,
    }: {
        open?: boolean;
        isGuestAccount?: boolean;
    } = $props();

    let passkeys = $state<PasskeySummary[]>([]);
    let passkeysSupported = $state(false);
    let isLoading = $state(false);
    let hasLoaded = $state(false);
    let loadError = $state("");

    /**
     * The sheet is a two-step stack rather than one screen that grows panels.
     * Setup replaces the list instead of being wedged above the footer, which
     * is what used to resize the sheet — and drag its title — mid-interaction.
     */
    let step = $state<"list" | "add">("list");
    /** 1 pushes the new step in from the right, -1 pops it back from the left. */
    let stepDirection = $state<1 | -1>(1);

    let passkeyName = $state("My device");
    let registrationPassword = $state("");
    let registrationError = $state("");
    let isRegistering = $state(false);

    let passkeyToRevoke = $state<PasskeySummary | null>(null);
    let revokePassword = $state("");
    let revokeError = $state("");
    let isRevoking = $state(false);

    /** Briefly marks the row that just appeared so the eye lands on the change. */
    let justAddedId = $state<string | null>(null);
    let justAddedTimer: ReturnType<typeof setTimeout> | undefined;

    const isBusy = $derived(isRegistering || isRevoking);
    const mutationDisabled = $derived(isLoading || isBusy);
    const showSkeleton = $derived(isLoading && !hasLoaded && !loadError);
    /**
     * Only gate on a list we actually have. Treating an unloaded list as "at
     * the limit" would disable setup for someone whose list request failed.
     */
    const atPasskeyLimit = $derived(
        hasLoaded && passkeys.length >= MAX_PASSKEYS_PER_ACCOUNT,
    );
    const canAddPasskey = $derived(
        passkeysSupported && !showSkeleton && !atPasskeyLimit,
    );

    let refreshRequestId = 0;
    /**
     * A refresh that collides with a mutation must not clobber the optimistic
     * result, but dropping it outright leaves the sheet claiming the account has
     * no passkeys. Remember it instead and reconcile once the mutation settles.
     */
    let refreshQueued = false;
    let passkeyNameInput = $state<HTMLInputElement | null>(null);
    let revokePasswordInput = $state<HTMLInputElement | null>(null);
    let addPasskeyButton = $state<HTMLButtonElement | null>(null);
    let savedPasskeysHeading = $state<HTMLHeadingElement | null>(null);
    let revokeReturnFocus: HTMLElement | null = null;

    /*
     * Motion
     *
     * The sheet chrome itself already carries a velocity-projected drag and a
     * long iOS-style settle. Everything that animates *inside* it borrows the
     * same curve so the two read as one movement. `quintOut` is the closest
     * built-in to the sheet's cubic-bezier(0.32, 0.72, 0, 1); exits use the
     * shorter `cubicOut` so leaving never feels slower than arriving.
     */
    const ENTER_MS = 340;
    const EXIT_MS = 220;
    const STEP_MS = 300;
    const STAGGER_MS = 45;
    /** Beyond this the stagger stops reading as cascade and starts as lag. */
    const MAX_STAGGERED_ROWS = 6;

    const reduced = $derived(prefersReducedMotion.current);

    function rowDelay(index: number): number {
        if (reduced) return 0;
        return Math.min(index, MAX_STAGGERED_ROWS) * STAGGER_MS;
    }

    /**
     * Height-and-fade for panels that push their siblings. Reduced motion keeps
     * the information change but drops the vestibular part, so the panel simply
     * cross-fades in place.
     */
    function collapse(
        node: HTMLElement,
        { duration = ENTER_MS, delay = 0 }: { duration?: number; delay?: number } = {},
    ) {
        if (reduced) {
            return { duration: 140, delay, css: (t: number) => `opacity:${t}` };
        }

        const style = getComputedStyle(node);
        const height = Number.parseFloat(style.height) || 0;
        const paddingTop = Number.parseFloat(style.paddingTop) || 0;
        const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
        const marginTop = Number.parseFloat(style.marginTop) || 0;
        const marginBottom = Number.parseFloat(style.marginBottom) || 0;

        return {
            duration,
            delay,
            easing: duration <= EXIT_MS ? cubicOut : quintOut,
            css: (t: number) =>
                `overflow:hidden;` +
                `height:${t * height}px;` +
                `padding-top:${t * paddingTop}px;` +
                `padding-bottom:${t * paddingBottom}px;` +
                `margin-top:${t * marginTop}px;` +
                `margin-bottom:${t * marginBottom}px;` +
                // Opacity leads the height so content is legible before the
                // box has finished making room for it.
                `opacity:${Math.min(1, t * 1.9)};`,
        };
    }

    /** Removal reads as the row being taken away, not just hidden. */
    function dismissRow(node: HTMLElement) {
        const shrink = collapse(node, { duration: reduced ? 140 : EXIT_MS });
        if (reduced) return shrink;
        return {
            ...shrink,
            css: (t: number, u: number) =>
                `${shrink.css(t)}transform:translateX(${u * 14}px) scale(${0.97 + t * 0.03});`,
        };
    }

    const flipConfig = $derived(
        reduced ? { duration: 0 } : { duration: 380, easing: quintOut },
    );

    /**
     * A short double tap on commit. Kept under reduced motion — touch is a
     * separate sense, not motion — and only fired for outcomes worth feeling.
     */
    function haptic(pattern: number | number[]) {
        try {
            navigator.vibrate?.(pattern);
        } catch {
            // Vibration is unsupported or blocked by policy.
        }
    }

    onMount(() => {
        passkeysSupported = supportsPasskeys();
        return () => clearTimeout(justAddedTimer);
    });

    function markJustAdded(id: string) {
        clearTimeout(justAddedTimer);
        justAddedId = id;
        justAddedTimer = setTimeout(() => (justAddedId = null), 1600);
    }

    async function redirectIfSessionExpired(error: unknown): Promise<boolean> {
        return error instanceof PasskeyApiError
            ? redirectIfEatRightConnectRequired(error.errorCode)
            : false;
    }

    async function refreshPasskeys() {
        // Starting a mutation before the list has loaded must not cost the load
        // itself — the sheet would then claim the account has no passkeys.
        if (isBusy) {
            refreshQueued = true;
            return;
        }
        if (isLoading) return;

        const requestId = ++refreshRequestId;
        refreshQueued = false;
        isLoading = true;
        loadError = "";
        try {
            const refreshedPasskeys = await listPasskeys();
            if (requestId !== refreshRequestId) return;
            if (isBusy) {
                refreshQueued = true;
                return;
            }

            passkeys = refreshedPasskeys;
            hasLoaded = true;
        } catch (error) {
            if (requestId !== refreshRequestId) return;
            if (await redirectIfSessionExpired(error)) return;
            if (requestId !== refreshRequestId) return;
            loadError = getPasskeyErrorMessage(error, "list");
        } finally {
            if (requestId === refreshRequestId) isLoading = false;
        }
    }

    function resetSensitiveFields() {
        refreshRequestId += 1;
        refreshQueued = false;
        isLoading = false;
        registrationPassword = "";
        revokePassword = "";
        registrationError = "";
        revokeError = "";
        step = "list";
        stepDirection = 1;
        passkeyToRevoke = null;
        revokeReturnFocus = null;
        clearTimeout(justAddedTimer);
        justAddedId = null;
    }

    function activeElement(): HTMLElement | null {
        return document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
    }

    function focusStableControl(preferred: HTMLElement | null = null) {
        if (preferred?.isConnected && !preferred.matches(":disabled")) {
            preferred.focus();
            return;
        }
        if (addPasskeyButton?.isConnected && !addPasskeyButton.disabled) {
            addPasskeyButton.focus();
            return;
        }
        savedPasskeysHeading?.focus();
    }

    async function beginRegistration() {
        if (mutationDisabled || atPasskeyLimit) return;

        revokeReturnFocus = null;
        passkeyToRevoke = null;
        revokePassword = "";
        revokeError = "";
        registrationError = "";
        passkeyName = "My device";
        stepDirection = 1;
        step = "add";
        await tick();
        passkeyNameInput?.focus();
        passkeyNameInput?.select();
    }

    async function cancelRegistration() {
        if (isRegistering) return;

        registrationPassword = "";
        registrationError = "";
        stepDirection = -1;
        step = "list";
        await tick();
        focusStableControl();
    }

    async function beginRevoke(passkey: PasskeySummary) {
        if (mutationDisabled) return;

        revokeReturnFocus = activeElement();
        registrationPassword = "";
        registrationError = "";
        passkeyToRevoke = passkey;
        revokePassword = "";
        revokeError = "";
        await tick();
        revokePasswordInput?.focus();
    }

    async function cancelRevoke() {
        if (isRevoking) return;

        const returnFocus = revokeReturnFocus;
        revokePassword = "";
        revokeError = "";
        passkeyToRevoke = null;
        revokeReturnFocus = null;
        await tick();
        focusStableControl(returnFocus);
    }

    async function handleRegistration(event: SubmitEvent) {
        event.preventDefault();
        if (mutationDisabled) return;

        registrationError = "";
        const name = passkeyName.trim();
        if (!name) {
            registrationError = "Give this passkey a name so you can recognise it later.";
            return;
        }
        if (name.length > 64) {
            registrationError = "Passkey names must be 64 characters or fewer.";
            return;
        }
        if (!registrationPassword) {
            registrationError = "Enter your current password to confirm it's you.";
            return;
        }

        let succeeded = false;
        isRegistering = true;
        try {
            const request = registerPasskey({
                currentPassword: registrationPassword,
                name,
            });
            registrationPassword = "";
            const passkey = await request;
            passkeys = [
                passkey,
                ...passkeys.filter((item) => item.id !== passkey.id),
            ];
            stepDirection = -1;
            step = "list";
            succeeded = true;
            markJustAdded(passkey.id);
            haptic([12, 44, 20]);
            toast.success("Passkey added — you can use it the next time you sign in");
        } catch (error) {
            if (await redirectIfSessionExpired(error)) return;
            registrationError = getPasskeyErrorMessage(error, "register");
        } finally {
            registrationPassword = "";
            isRegistering = false;
            if (succeeded) {
                await tick();
                focusStableControl();
            }
            if (refreshQueued) void refreshPasskeys();
        }
    }

    async function handleRevoke(event: SubmitEvent) {
        event.preventDefault();
        if (mutationDisabled || !passkeyToRevoke) return;

        revokeError = "";
        if (!revokePassword) {
            revokeError = "Enter your current password to remove this passkey.";
            return;
        }

        const selected = passkeyToRevoke;
        let succeeded = false;
        isRevoking = true;
        try {
            const request = revokePasskey({
                credentialId: selected.id,
                currentPassword: revokePassword,
            });
            revokePassword = "";
            await request;
            passkeys = passkeys.filter((passkey) => passkey.id !== selected.id);
            passkeyToRevoke = null;
            revokeReturnFocus = null;
            succeeded = true;
            haptic(18);
            toast.success(`${selected.name} removed`);
        } catch (error) {
            if (await redirectIfSessionExpired(error)) return;
            revokeError = getPasskeyErrorMessage(error, "revoke");
        } finally {
            revokePassword = "";
            isRevoking = false;
            if (succeeded) {
                await tick();
                focusStableControl();
            }
            if (refreshQueued) void refreshPasskeys();
        }
    }

    const hasPasskey = $derived(hasLoaded && passkeys.length > 0);

    const UNLOCK_METHODS: {
        label: string;
        icon?: typeof ScanFaceIcon;
        /** Outline path drawn on the 287-unit grid below, stroked like a Lucide icon. */
        path?: string;
    }[] = [
        { icon: ScanFaceIcon, label: "Face" },
        { icon: FingerprintPatternIcon, label: "Fingerprint" },
        {
            // Traced from shusseki-assets/cibus/device-pin-icon.svg.
            path: "m 101.36074,256.60314 -52.32908,-36.97922 64.19033,-64.19033 v -1.39544 l -90.006007,-14.65214 19.536188,-61.399451 80.935639,41.863261 1.39544,-0.69772 -13.2567,-90.006011 h 62.79489 l -13.95442,90.006011 2.09316,0.69772 80.23792,-41.863261 19.53619,61.399451 -89.30829,13.95442 v 2.09316 l 63.49261,62.79489 -50.93363,38.37466 -41.86326,-81.63336 h -1.39544 z",
            label: "Device PIN",
        },
    ];


    /*
     * The two steps share one grid cell, so running both halves at once puts
     * two dense screens on top of each other and the midpoint reads as muddy.
     * The outgoing screen leaves first and the incoming one follows it in —
     * sequential, so there is never a frame with both fully visible.
     */
    const stepEnter = $derived({
        x: reduced ? 0 : 22 * stepDirection,
        duration: reduced ? 160 : STEP_MS,
        delay: reduced ? 90 : 130,
        easing: quintOut,
        opacity: 0,
    });
    const stepExit = $derived({
        x: reduced ? 0 : -18 * stepDirection,
        duration: reduced ? 90 : 150,
        easing: cubicOut,
        opacity: 0,
    });
</script>

<Sheet
    bind:open
    title="Passkeys"
    showClose
    dismissible={!isBusy}
    onopen={refreshPasskeys}
    onclose={resetSensitiveFields}
    style="--hades-padding-top: 10px"
    detents={['80%']}
>
    <!-- No inner scroller: the sheet grows with its content and scrolls itself past 94% of the screen. -->
    <div class="px-2 pt-6">
        <div class="steps">
            {#if step === "list"}
                <div class="step" in:fly={stepEnter} out:fly={stepExit}>
                    <div class="flex flex-col gap-4 pb-1">
                        <!-- Status card: on/off at a glance. -->
                        <div
                            class="status-card relative flex items-center gap-3.5 overflow-hidden rounded-3xl p-4"
                            class:is-on={hasPasskey}
                        >
                            <FingerprintPatternIcon
                                size={112}
                                strokeWidth={1.2}
                                class="pointer-events-none absolute -right-5 -bottom-7 text-primary/[0.07]"
                                aria-hidden="true"
                            />
                            <span
                                class="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-surface text-primary-ink shadow-[0_2px_8px_rgba(194,44,10,0.12)]"
                            >
                                <FingerprintPatternIcon size={24} strokeWidth={1.8} />
                                {#if hasPasskey}
                                    <span
                                        class="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-circle bg-success text-white ring-[3px] ring-surface"
                                        in:scale={{
                                            start: 0.4,
                                            duration: reduced ? 0 : ENTER_MS,
                                            easing: quintOut,
                                        }}
                                    >
                                        <CheckIcon size={11} strokeWidth={3.4} />
                                    </span>
                                {/if}
                            </span>
                            <div class="relative min-w-0 flex-1">
                                <p
                                    class="text-[15px] font-bold tracking-tight text-ink"
                                    aria-live="polite"
                                >
                                    {hasPasskey ? "Passkey is on" : "Sign in with a passkey"}
                                </p>
                                <p class="mt-0.5 text-xs font-medium text-ink-muted">
                                    {hasPasskey ? "No password needed" : "Faster and secure alternative to your password"}
                                </p>
                            </div>
                            {#if hasLoaded}
                                <span
                                    class={`relative shrink-0 rounded-circle px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] ${hasPasskey ? "bg-success text-white" : "bg-surface text-ink-faint"}`}
                                    in:fade={{ duration: reduced ? 0 : 180 }}
                                >
                                    {hasPasskey ? "On" : "Off"}
                                </span>
                            {/if}
                        </div>

                        {#if showSkeleton}
                            <section aria-busy="true" aria-live="polite">
                                <div class="flex items-center gap-2 px-1 pb-2">
                                    <h3 class="section-label">Your passkey</h3>
                                </div>
                                <div
                                    class="overflow-hidden rounded-3xl border border-line bg-surface"
                                >
                                    {#each [0] as row (row)}
                                        <div
                                            class="flex items-center gap-3 px-4 py-3.5 {row > 0
                                                ? 'border-t border-line'
                                                : ''}"
                                            style="--skeleton-delay: {row * 130}ms"
                                        >
                                            <span
                                                class="skeleton h-10 w-10 shrink-0 rounded-xl"
                                            ></span>
                                            <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                                                <span
                                                    class="skeleton h-3 rounded-circle"
                                                    style="width: {58 - row * 12}%"
                                                ></span>
                                                <span
                                                    class="skeleton h-2.5 rounded-circle"
                                                    style="width: {40 - row * 6}%"
                                                ></span>
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                                <span class="sr-only">Loading your passkeys…</span>
                            </section>
                        {:else if loadError && !hasLoaded}
                            <div
                                role="alert"
                                class="flex items-center gap-3 rounded-3xl border border-danger/15 bg-danger-soft py-3 pl-4 pr-3"
                            >
                                <TriangleAlertIcon size={18} class="shrink-0 text-danger" />
                                <p class="min-w-0 flex-1 text-[13px] font-medium leading-5 text-danger">
                                    {loadError}
                                </p>
                                <button
                                    type="button"
                                    class="btn-quiet h-10 px-4 text-xs"
                                    onclick={refreshPasskeys}
                                    disabled={mutationDisabled}
                                >
                                    <RefreshCwIcon size={15} />
                                    Try again
                                </button>
                            </div>
                        {:else}
                            {#if loadError}
                                <div
                                    role="alert"
                                    class="flex items-center justify-between gap-3 rounded-2xl border border-warning/20 bg-warning-soft px-4 py-3"
                                    transition:collapse
                                >
                                    <p class="text-xs font-semibold leading-5 text-ink">
                                        {loadError}
                                    </p>
                                    <button
                                        type="button"
                                        class="shrink-0 text-xs font-bold text-warning transition-colors hover:text-ink"
                                        onclick={refreshPasskeys}
                                        disabled={mutationDisabled}
                                    >
                                        Retry
                                    </button>
                                </div>
                            {/if}

                            {#if !passkeysSupported}
                                <div
                                    class="flex items-start gap-3 rounded-2xl border border-warning/20 bg-warning-soft px-4 py-3.5"
                                >
                                    <TriangleAlertIcon
                                        size={17}
                                        class="mt-0.5 shrink-0 text-warning"
                                    />
                                    <p class="text-[12.5px] font-semibold leading-5 text-ink">
                                        This browser can't add passkeys.
                                    </p>
                                </div>
                            {/if}

                            <section aria-labelledby="saved-passkeys-heading">
                                <div class="flex items-center justify-between gap-3 px-1 pb-2">
                                    <h3
                                        id="saved-passkeys-heading"
                                        class="section-label"
                                        tabindex="-1"
                                        bind:this={savedPasskeysHeading}
                                    >
                                        {passkeys.length > 0 ? "Your passkey" : "Works with"}
                                    </h3>
                                    {#if isLoading}
                                        <span
                                            class="flex items-center gap-1.5 text-[11px] font-semibold text-ink-faint"
                                            aria-live="polite"
                                            transition:fade={{ duration: 150 }}
                                        >
                                            <Spinner size={13} /> Refreshing
                                        </span>
                                    {/if}
                                </div>

                                {#if passkeys.length === 0}
                                    <ul class="grid grid-cols-3 gap-2">
                                        {#each UNLOCK_METHODS as method, index (method.label)}
                                            <li
                                                class="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3"
                                                in:fly|global={{
                                                    y: reduced ? 0 : 10,
                                                    duration: reduced ? 160 : ENTER_MS,
                                                    delay: rowDelay(index),
                                                    easing: quintOut,
                                                }}
                                            >
                                                <span
                                                    class="grid h-9 w-9 place-items-center rounded-xl bg-canvas text-ink"
                                                >
                                                    {#if method.path}
                                                        <!-- Same box as Lucide at size 18 (glyph spans 20 of 24 units); stroke 1.5 because the outline doubles every edge. -->
                                                        <svg
                                                            width="18"
                                                            height="18"
                                                            viewBox="-0.72 -0.72 287.18 287.18"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            stroke-width={(1.5 * 287.18) / 24}
                                                            stroke-linecap="round"
                                                            stroke-linejoin="round"
                                                            aria-hidden="true"
                                                        >
                                                            <path d={method.path} />
                                                        </svg>
                                                    {:else if method.icon}
                                                        <method.icon size={18} strokeWidth={1.9} />
                                                    {/if}
                                                </span>
                                                <span class="text-xs font-semibold text-ink">
                                                    {method.label}
                                                </span>
                                            </li>
                                        {/each}
                                    </ul>
                                {:else}
                                    <div
                                        class="overflow-hidden rounded-3xl border border-line bg-surface"
                                    >
                                        {#each passkeys as passkey, index (passkey.id)}
                                            {@const addedDate = formatPasskeyDateCompact(
                                                passkey.createdAt,
                                            )}
                                            {@const lastUsedDate = formatPasskeyDateCompact(
                                                passkey.lastUsedAt,
                                            )}
                                            {@const exactDate = formatPasskeyDate(
                                                passkey.lastUsedAt ?? passkey.createdAt,
                                            )}
                                            {@const confirming =
                                                passkeyToRevoke?.id === passkey.id}
                                            <div
                                                class="row-group"
                                                class:is-new={justAddedId === passkey.id}
                                                class:is-confirming={confirming}
                                                animate:flip={flipConfig}
                                                in:fly|global={{
                                                    y: reduced ? 0 : 12,
                                                    duration: reduced ? 160 : ENTER_MS,
                                                    delay: rowDelay(index),
                                                    easing: quintOut,
                                                }}
                                                out:dismissRow
                                            >
                                                <div
                                                    class="flex items-center gap-3 px-4 py-3.5 {index >
                                                    0
                                                        ? 'border-t border-line'
                                                        : ''}"
                                                >
                                                    <span class="row-chip">
                                                        {#if confirming}
                                                            <Trash2Icon size={17} />
                                                        {:else}
                                                            <KeyRoundIcon size={18} />
                                                        {/if}
                                                    </span>
                                                    <!--
                                                        The name owns the full width; sync
                                                        state and date share the line
                                                        beneath. Badges beside the name
                                                        truncated exactly the string people
                                                        identify a key by.
                                                    -->
                                                    <div class="min-w-0 flex-1">
                                                        <h4
                                                            class="truncate text-sm font-bold tracking-tight text-ink"
                                                        >
                                                            {passkey.name}
                                                        </h4>
                                                        <p
                                                            class="mt-1 flex min-w-0 items-center gap-1 text-[11px] font-medium text-ink-muted"
                                                        >
                                                            {#if passkey.backupEligible && passkey.backupState}
                                                                <span
                                                                    class="flex shrink-0 items-center gap-1 rounded-circle bg-success-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-success"
                                                                    title="This passkey is backed up by your passkey provider"
                                                                >
                                                                    <CheckIcon
                                                                        size={9}
                                                                        strokeWidth={3}
                                                                    /> Synced
                                                                </span>
                                                            {:else}
                                                                <span
                                                                    class="shrink-0"
                                                                    title="This passkey only works on the device that created it"
                                                                >
                                                                    This device
                                                                </span>
                                                            {/if}
                                                            <span
                                                                class="shrink-0 text-line-strong"
                                                                >·</span
                                                            >
                                                            <span
                                                                class="truncate"
                                                                title={exactDate ?? undefined}
                                                            >
                                                                {#if lastUsedDate}
                                                                    Used {lastUsedDate}
                                                                {:else if addedDate}
                                                                    Added {addedDate}
                                                                {:else}
                                                                    Ready to use
                                                                {/if}
                                                            </span>
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        class="row-action grid h-9 w-9 shrink-0 place-items-center rounded-circle text-ink-faint"
                                                        onclick={() =>
                                                            confirming
                                                                ? cancelRevoke()
                                                                : beginRevoke(passkey)}
                                                        disabled={mutationDisabled &&
                                                            !confirming}
                                                        aria-expanded={confirming}
                                                        aria-label={confirming
                                                            ? `Keep ${passkey.name}`
                                                            : `Remove ${passkey.name}`}
                                                    >
                                                        {#if confirming}
                                                            <XIcon size={17} />
                                                        {:else}
                                                            <Trash2Icon size={16} />
                                                        {/if}
                                                    </button>
                                                </div>

                                                <!--
                                                    Confirmation lives inside the row it
                                                    acts on. A panel further down the sheet
                                                    would make the user re-check which
                                                    passkey they picked.
                                                -->
                                                {#if confirming}
                                                    <form
                                                        class="flex flex-col gap-3 border-t border-danger/15 bg-danger-soft px-4 py-4"
                                                        onsubmit={handleRevoke}
                                                        transition:collapse
                                                    >
                                                        <p
                                                            class="text-xs font-medium leading-5 text-ink-muted"
                                                        >
                                                            <span
                                                                class="font-bold text-danger"
                                                                >Remove this passkey?</span
                                                            >
                                                            You'll sign in with your password.
                                                        </p>

                                                        <div class="flex flex-col gap-1.5">
                                                            <label
                                                                for="revoke-passkey-password"
                                                                class="pl-1 text-[11px] font-semibold text-ink-muted"
                                                            >
                                                                Current password
                                                            </label>
                                                            <input
                                                                id="revoke-passkey-password"
                                                                type="password"
                                                                bind:value={revokePassword}
                                                                placeholder={isGuestAccount
                                                                    ? "Last 4 digits of your mobile number"
                                                                    : "Enter your current password"}
                                                                autocomplete="current-password"
                                                                class="field-input"
                                                                disabled={isLoading ||
                                                                    isRevoking}
                                                                bind:this={revokePasswordInput}
                                                                required
                                                            />
                                                        </div>

                                                        {#if revokeError}
                                                            <p
                                                                role="alert"
                                                                class="text-xs font-semibold leading-5 text-danger"
                                                                transition:collapse={{
                                                                    duration: EXIT_MS,
                                                                }}
                                                            >
                                                                {revokeError}
                                                            </p>
                                                        {/if}

                                                        <div class="grid grid-cols-2 gap-2">
                                                            <button
                                                                type="button"
                                                                class="btn-quiet h-11 text-xs"
                                                                onclick={cancelRevoke}
                                                                disabled={isRevoking}
                                                            >
                                                                Keep it
                                                            </button>
                                                            <button
                                                                type="submit"
                                                                class="btn-danger h-11 text-xs"
                                                                disabled={isLoading ||
                                                                    isRevoking}
                                                            >
                                                                {#if isRevoking}
                                                                    <Spinner size={15} /> Removing…
                                                                {:else}
                                                                    Remove
                                                                {/if}
                                                            </button>
                                                        </div>
                                                    </form>
                                                {/if}
                                            </div>
                                        {/each}
                                    </div>
                                {/if}

                            </section>
                        {/if}
                    </div>
                </div>
            {:else}
                <div class="step" in:fly={stepEnter} out:fly={stepExit}>
                    <form
                        id="passkey-add-form"
                        class="flex flex-col gap-4 pb-1"
                        onsubmit={handleRegistration}
                    >
                        <!--
                            Setup is its own step with its own back control, so
                            the sheet's own title never has to change and the
                            two screens stay the same size.
                        -->
                        <div class="flex items-start gap-3">
                            <button
                                type="button"
                                class="icon-btn h-9 w-9"
                                onclick={cancelRegistration}
                                disabled={isRegistering}
                                aria-label="Back to saved passkeys"
                            >
                                <ArrowLeftIcon size={17} />
                            </button>
                            <h3 class="min-w-0 flex-1 pt-1.5 text-[15px] font-bold tracking-tight text-ink">
                                Add a passkey
                            </h3>
                        </div>

                        {#if isRegistering}
                            <div
                                class="flex items-center gap-4 rounded-3xl border border-line bg-canvas px-4 py-4"
                                in:fade={{ duration: 200, delay: 80 }}
                            >
                                <span class="pulse grid h-12 w-12 shrink-0 place-items-center">
                                    <FingerprintPatternIcon
                                        size={24}
                                        strokeWidth={1.8}
                                        class="text-primary-ink"
                                    />
                                </span>
                                <p class="text-sm font-bold tracking-tight text-ink">
                                    Follow your device's prompt
                                </p>
                            </div>
                        {:else}
                            <!--
                                No exit transition: the fields and the waiting
                                panel would otherwise occupy the step at the same
                                time and its scroll extent would lurch.
                            -->
                            <div class="flex flex-col gap-3.5">
                                <div class="flex flex-col gap-1.5">
                                    <label
                                        for="passkey-name"
                                        class="pl-1 text-[11px] font-semibold text-ink-muted"
                                    >
                                        Passkey name
                                    </label>
                                    <input
                                        id="passkey-name"
                                        type="text"
                                        bind:value={passkeyName}
                                        placeholder="e.g. My iPhone"
                                        autocomplete="off"
                                        maxlength={64}
                                        class="field-input"
                                        disabled={isLoading || isRegistering}
                                        bind:this={passkeyNameInput}
                                        required
                                    />
                                </div>

                                <div class="flex flex-col gap-1.5">
                                    <label
                                        for="register-passkey-password"
                                        class="pl-1 text-[11px] font-semibold text-ink-muted"
                                    >
                                        Current password
                                    </label>
                                    <input
                                        id="register-passkey-password"
                                        type="password"
                                        bind:value={registrationPassword}
                                        placeholder={isGuestAccount
                                            ? "Last 4 digits of your mobile number"
                                            : "Enter your current password"}
                                        autocomplete="current-password"
                                        class="field-input"
                                        disabled={isLoading || isRegistering}
                                        required
                                    />
                                </div>

                                {#if registrationError}
                                    <p
                                        role="alert"
                                        class="rounded-2xl border border-danger/15 bg-danger-soft px-3.5 py-2.5 text-xs font-semibold leading-5 text-danger"
                                        transition:collapse={{ duration: EXIT_MS }}
                                    >
                                        {registrationError}
                                    </p>
                                {/if}
                            </div>
                        {/if}
                    </form>
                </div>
            {/if}
        </div>
    </div>

    <!--
        One decisive action per step, always in the same place. Cancelling is the
        back control at the top of the setup step, so the footer never has to
        offer two competing choices.
    -->
    {#snippet footer()}
        <div class="relative h-12">
            {#if step === "add"}
                <button
                    type="submit"
                    form="passkey-add-form"
                    class="btn-primary absolute inset-0 h-12 w-full text-sm"
                    disabled={isLoading || isRegistering}
                    in:fade={{ duration: reduced ? 0 : 180 }}
                >
                    {#if isRegistering}
                        <Spinner size={16} /> Setting up…
                    {:else}
                        Create passkey
                    {/if}
                </button>
            {:else if atPasskeyLimit}
                <!-- At the limit a greyed-out button is a dead end; say what to do instead. -->
                <p
                    class="absolute inset-0 flex items-center px-1 text-xs font-medium leading-4 text-ink-faint"
                    in:fade={{ duration: reduced ? 0 : 180 }}
                >
                    One passkey per account.
                </p>
            {:else}
                <button
                    type="button"
                    class="btn-primary absolute inset-0 h-12 w-full text-sm"
                    onclick={beginRegistration}
                    disabled={mutationDisabled || !canAddPasskey}
                    bind:this={addPasskeyButton}
                    in:fade={{ duration: reduced ? 0 : 180 }}
                >
                    <PlusIcon size={17} />
                    Add a passkey
                </button>
            {/if}
        </div>
    {/snippet}
</Sheet>

<style>
    /*
     * Both steps share one grid cell so the outgoing and incoming screens
     * overlap during the push instead of stacking and doubling the height.
     */
    .status-card {
        background: var(--color-primary-soft);
        transition: background-color 300ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .status-card.is-on {
        background: color-mix(in srgb, var(--color-success-soft) 70%, var(--color-surface));
    }

    .steps {
        display: grid;
        min-height: 100%;
    }

    .steps > .step {
        grid-area: 1 / 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
        /* Opaque, so a step in transit never shows the other one through it. */
        background: var(--color-surface);
    }

    /*
     * Rows press with a background fill rather than a scale so a tapped row
     * never detaches from the group it shares a card with.
     */
    .row-group {
        background: var(--color-surface);
        transition: background-color 240ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .row-group.is-confirming {
        background: color-mix(in srgb, var(--color-danger-soft) 45%, transparent);
    }

    /* One-shot wash marking the passkey that was just created. */
    .row-group.is-new {
        animation: row-arrive 1600ms cubic-bezier(0.32, 0.72, 0, 1) both;
    }

    @keyframes row-arrive {
        0%,
        30% {
            background: var(--color-primary-soft);
        }
        100% {
            background: var(--color-surface);
        }
    }

    .row-chip {
        display: grid;
        place-items: center;
        width: 2.5rem;
        height: 2.5rem;
        flex-shrink: 0;
        border-radius: 0.75rem;
        border: 1px solid color-mix(in srgb, var(--color-primary) 10%, transparent);
        background: var(--color-primary-soft);
        color: var(--color-primary-ink);
        transition:
            background-color 240ms cubic-bezier(0.32, 0.72, 0, 1),
            border-color 240ms cubic-bezier(0.32, 0.72, 0, 1),
            color 240ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .is-confirming .row-chip {
        border-color: color-mix(in srgb, var(--color-danger) 18%, transparent);
        background: color-mix(in srgb, var(--color-danger) 10%, transparent);
        color: var(--color-danger);
    }

    /* Feedback on press, not on release. */
    .row-action {
        transition:
            background-color 160ms ease,
            color 160ms ease,
            transform 160ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .row-action:hover:not(:disabled) {
        background: var(--color-danger-soft);
        color: var(--color-danger);
    }

    .row-action:active:not(:disabled) {
        transform: scale(0.9);
    }

    .row-action:focus-visible {
        outline: 2px solid var(--color-danger);
        outline-offset: 2px;
    }

    .row-action:disabled {
        pointer-events: none;
        opacity: 0.45;
    }

    .is-confirming .row-action {
        color: var(--color-danger);
        background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    }

    .btn-danger {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        border-radius: 1rem;
        background: var(--color-danger);
        font-weight: 600;
        color: #fff;
        transition:
            filter 160ms ease,
            transform 160ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .btn-danger:hover:not(:disabled) {
        filter: brightness(0.95);
    }

    .btn-danger:active:not(:disabled) {
        transform: scale(0.98);
    }

    .btn-danger:disabled {
        pointer-events: none;
        opacity: 0.45;
    }

    .pulse {
        position: relative;
        border-radius: 9999px;
        background: var(--color-primary-soft);
    }

    .pulse::before,
    .pulse::after {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 9999px;
        border: 1.5px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
        animation: ripple 2200ms cubic-bezier(0.32, 0.72, 0, 1) infinite;
    }

    .pulse::after {
        animation-delay: 1100ms;
    }

    @keyframes ripple {
        0% {
            transform: scale(1);
            opacity: 0.9;
        }
        100% {
            transform: scale(1.75);
            opacity: 0;
        }
    }

    /* Skeleton rows hold the list's real geometry so nothing jumps on arrival. */
    .skeleton {
        position: relative;
        overflow: hidden;
        background: color-mix(in srgb, var(--color-line) 70%, transparent);
    }

    .skeleton::after {
        content: "";
        position: absolute;
        inset: 0;
        transform: translateX(-100%);
        background: linear-gradient(
            90deg,
            transparent,
            color-mix(in srgb, #fff 75%, transparent),
            transparent
        );
        animation: shimmer 1500ms ease-in-out infinite;
        animation-delay: var(--skeleton-delay, 0ms);
    }

    @keyframes shimmer {
        to {
            transform: translateX(100%);
        }
    }

    /*
     * Reduced motion keeps every state change and every colour cue — it only
     * drops the parts that move, loop, or pulse.
     */
    @media (prefers-reduced-motion: reduce) {
        .row-group.is-new {
            animation-duration: 1200ms;
        }

        .pulse::before,
        .pulse::after,
        .skeleton::after {
            animation: none;
        }

        .pulse::before,
        .pulse::after {
            display: none;
        }

        .row-action:active:not(:disabled),
        .btn-danger:active:not(:disabled) {
            transform: none;
        }
    }
</style>
