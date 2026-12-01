<script lang="ts">
    import { onMount } from "svelte";
    import { ArrowLeftIcon } from "@untitled-theme/icons-svelte";
    import {
        CheckIcon,
        DownloadIcon,
        EyeIcon,
        EyeOffIcon,
        FingerprintPatternIcon,
        InfoIcon,
        LogOutIcon,
        MessageSquareTextIcon,
    } from "@lucide/svelte";
    import { listPasskeys } from "#lib/client/passkeys.ts";
    import MenuList from "#lib/components/custom/MenuList.svelte";
    import MenuRow from "#lib/components/custom/MenuRow.svelte";
    import InstallSheet from "#lib/components/custom/InstallSheet.svelte";
    import PasskeySheet from "#lib/components/custom/PasskeySheet.svelte";
    import BuildInfoSheet from "#lib/components/custom/BuildInfoSheet.svelte";
    import { install } from "#lib/client/install.svelte.ts";
    import { toast } from "svelte-sonner";
    import {
        clearCachedEatRightProfile,
        getCachedEatRightProfile,
        type CachedEatRightProfile,
    } from "#lib/client/eatright-profile.ts";
    import { clearPendingPayment } from "#lib/client/pending-payment.ts";
    import { clearPendingOrderCheckout } from "#lib/client/pending-order-checkout.ts";
    import { cart } from "#lib/store/cart.svelte.ts";
    import { goto } from "$app/navigation";
    import {
        normalizePersonName,
        avatarUrl,
        personInitials,
    } from "#lib/utils/person-name.ts";
    import {
        isGeneralUserId,
        isGuestUserId,
        isStudentUserId,
    } from "#lib/password-reset.ts";
    import { Sheet } from "@ricky-donald/hades";
    import SafeTopBar from "#lib/components/custom/SafeTopBar.svelte";
    import { isNormalUser } from "#lib/client/fuzz-search.ts";

    let profile = $state<CachedEatRightProfile | null>(null);
    let profileLoaded = $state(false);

    let currentPassword = $state("");
    let newPassword = $state("");
    let confirmPassword = $state("");
    let showCurrent = $state(false);
    let showNew = $state(false);
    let formError = $state("");
    let formMessage = $state("");
    let isUpdatingPassword = $state(false);

    const BUILD_PANEL_TAPS = 7;
    const BUILD_PANEL_HOLD_MS = 7_000;
    let buildTaps = 0;
    let lastTapAt = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let buildInfoOpen = $state(false);

    let openOnRelease = false;

    // Arm now, open after the finger lifts: opening under the finger lets the
    // lift's click land on the sheet's backdrop and close it straight away.
    function armBuildPanel() {
        buildTaps = 0;
        openOnRelease = true;
        navigator.vibrate?.(20);
    }

    // Either gesture opens it: 7 quick taps, or one continuous 7s hold.
    function onBuildPressStart() {
        const now = Date.now();
        buildTaps = now - lastTapAt > 600 ? 1 : buildTaps + 1;
        lastTapAt = now;
        clearTimeout(holdTimer);
        if (buildTaps >= BUILD_PANEL_TAPS) {
            armBuildPanel();
            return;
        }
        holdTimer = setTimeout(armBuildPanel, BUILD_PANEL_HOLD_MS);
    }

    function onBuildPressEnd() {
        clearTimeout(holdTimer);
        if (!openOnRelease) return;
        openOnRelease = false;
        setTimeout(() => (buildInfoOpen = true), 250);
    }

    // null until known; the passkey tile only claims "On" once the list has loaded.
    let passkeyCount = $state<number | null>(null);

    async function loadPasskeyCount() {
        try {
            passkeyCount = (await listPasskeys()).length;
        } catch {
            passkeyCount = null;
        }
    }

    onMount(() => {
        profile = getCachedEatRightProfile();
        profileLoaded = true;
        loadPasskeyCount();
    });

    const isGuestAccount = $derived(isGuestUserId(profile?.userid));

    const initials = $derived(personInitials(profile?.name) || "?");

    // Hero name: title + first name bright ("Dr. Priya"), the rest faded, sized down for long words.
    const nameWords = $derived(
        normalizePersonName(profile?.name, {
            casing: "title",
            part: "full",
            includeHonorifics: true,
        })
            .split(/\s+/)
            .filter(Boolean),
    );
    const honorificCount = $derived(
        nameWords.length -
            normalizePersonName(profile?.name, { casing: "title", part: "full" })
                .split(/\s+/)
                .filter(Boolean).length,
    );
    const firstName = $derived(nameWords.slice(0, honorificCount + 1).join(" "));
    const restName = $derived(nameWords.slice(honorificCount + 1).join(" "));
    // ~215px sits beside the avatar on a 375px phone; a light glyph is about 0.56em wide.
    const heroNameSize = $derived.by(() => {
        const longest = Math.max(1, ...nameWords.map((word) => word.length));
        return `${Math.min(58, Math.max(26, Math.floor(215 / (longest * 0.56))))}px`;
    });
    const avatar = $derived(avatarUrl(profile?.userid));

    function validatePasswordForm(): string | null {
        if (!currentPassword) return "Enter your current password.";
        if (newPassword.length < 6) {
            return "New password must be at least 6 characters.";
        }
        if (newPassword.length > 128) {
            return "New password must be 128 characters or fewer.";
        }
        if (newPassword === currentPassword) {
            return "New password must be different from the current one.";
        }
        if (newPassword !== confirmPassword) {
            return "New passwords don't match.";
        }
        return null;
    }

    async function handleChangePassword(event: SubmitEvent) {
        event.preventDefault();
        if (isUpdatingPassword) return;

        formError = "";
        formMessage = "";

        const validationError = validatePasswordForm();
        if (validationError) {
            formError = validationError;
            return;
        }

        isUpdatingPassword = true;
        try {
            const response = await fetch("/api/v1/account/password", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ currentPassword, newPassword }),
            });
            const data = (await response.json().catch(() => null)) as {
                error?: string;
                message?: string;
            } | null;

            if (!response.ok) {
                formError = data?.error ?? "Unable to update your password.";
                return;
            }

            currentPassword = "";
            newPassword = "";
            confirmPassword = "";
            showCurrent = false;
            showNew = false;
            formMessage = data?.message ?? "Password updated successfully.";
            toast.success(formMessage);
            clearPendingOrderCheckout(cart.userId);
            clearPendingPayment();
            cart.disconnect();
            clearCachedEatRightProfile();
            await goto("/login");
        } catch {
            formError =
                "Unable to update your password. Check your connection and try again.";
        } finally {
            isUpdatingPassword = false;
        }
    }

    let isSigningOut = $state(false);

    async function signOut() {
        if (isSigningOut) return;
        isSigningOut = true;
        try {
            await fetch("/api/v1/disconnect", { method: "POST" });
            clearPendingOrderCheckout(cart.userId);
            clearPendingPayment();
            cart.disconnect();
            clearCachedEatRightProfile();
            await goto("/login");
        } catch {
            toast.error("Unable to sign out. Please try again.");
            isSigningOut = false;
        }
    }

    // Change Password Bottom Sheet Controller
    let changePasswordBottomSheetController = $state<boolean>(false);

    let installSheetOpen = $state<boolean>(false);
    let passkeySheetOpen = $state<boolean>(false);

    // Re-read the count when the passkey sheet closes, so On/Set up stays true.
    let passkeySheetWasOpen = false;
    $effect(() => {
        if (passkeySheetOpen) {
            passkeySheetWasOpen = true;
        } else if (passkeySheetWasOpen) {
            passkeySheetWasOpen = false;
            loadPasskeyCount();
        }
    });

    const accountKind = $derived(
        isGuestAccount
            ? "Guest"
            : isStudentUserId(profile?.userid)
              ? "Student"
              : isGeneralUserId(profile?.userid)
                ? "Account"
                : "Staff",
    );
</script>

<SafeTopBar />

<div class="min-h-screen text-ink antialiased">
    <!-- Red top that melts into the page; it holds the back button, who you are and the first heading. -->
    <div class="page-hero relative overflow-hidden">
        <div
            class="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_70%_at_0%_0%,rgba(255,255,255,0.16),transparent_60%),radial-gradient(80%_45%_at_100%_25%,rgba(120,26,4,0.28),transparent_70%)]"
            aria-hidden="true"
        ></div>

        <div
            class="relative mx-auto max-w-md px-safe pt-[calc(var(--safe-area-inset-top)+1rem)] lg:max-w-lg"
        >
            <div class="flex items-center justify-between">
                <button
                    onclick={() => goto("/view/home")}
                    class="grid h-10 w-10 place-items-center rounded-circle bg-white/16 text-white ring-1 ring-inset ring-white/22 transition-transform active:scale-95"
                    aria-label="Go back"
                >
                    <ArrowLeftIcon class="h-4 w-4" />
                </button>
                <h1 class="text-[17px] font-semibold text-white">
                    Eat Right <span class="text-white/62">Settings</span>
                </h1>
                <span class="w-10" aria-hidden="true"></span>
            </div>

            <section class="mt-8 flex items-end justify-between gap-3">
                <div class="min-w-0">
                    <p class="text-sm font-medium text-white/78">Signed in as</p>
                    <p
                        class="mt-1.5 font-light leading-[1.02] tracking-[-0.035em] wrap-anywhere"
                        style:font-size={heroNameSize}
                    >
                        <span class="block text-white">{firstName || "--"}</span>
                        {#if restName}
                            <span class="block text-white/55">{restName}</span>
                        {/if}
                    </p>
                </div>
                <div
                    class="relative mb-1 grid h-26 w-26 shrink-0 -rotate-6 place-items-center overflow-hidden rounded-circle bg-[#ececed] text-2xl font-bold text-primary-ink shadow-[0_0_0_4px_rgba(255,255,255,0.9),0_18px_40px_-12px_rgba(80,16,2,0.55)]"
                    aria-hidden="true"
                >
                    {initials}
                    {#if avatar}
                        <!-- Initials stay underneath if the image can't load. -->
                        <img
                            src={avatar}
                            alt=""
                            class="absolute inset-0 h-full w-full"
                            onerror={(event) => event.currentTarget.remove()}
                        />
                    {/if}
                </div>
            </section>

            <p class="mt-4 flex items-center gap-2.5 text-[15px] font-medium text-white">
                <span>{accountKind}</span>
                <span class="h-1 w-1 rounded-circle bg-white/50" aria-hidden="true"></span>
                <span class="font-mono text-sm tracking-[0.08em] text-white/72">
                    {profile?.userid || "--"}
                </span>
            </p>

            <h2 class="pb-3.5 pt-11 text-2xl font-medium tracking-[-0.02em] text-ink">
                Sign-in <span class="text-ink-faint/70">&amp; security</span>
            </h2>
        </div>
    </div>

    <div class="mx-auto max-w-md px-safe pb-[calc(var(--safe-area-inset-bottom)+3rem)] lg:max-w-lg">
        {#if profileLoaded}
            <!-- Side-scrolling tiles; the second one peeks past the edge. -->
            <div
                class="no-scrollbar -mx-5 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto scroll-px-5 px-5 pb-4"
            >
                <div class="slide-tile">
                    <div
                        class="relative grid h-26 place-items-center rounded-[20px] bg-primary-soft text-primary"
                    >
                        {#if passkeyCount}
                            <span
                                class="absolute left-2.5 top-2.5 flex h-6 items-center gap-1 rounded-circle bg-success-soft pl-2 pr-2.5 text-xs font-bold text-success"
                            >
                                <CheckIcon size={12} strokeWidth={3} />
                                On
                            </span>
                        {/if}
                        <FingerprintPatternIcon size={54} strokeWidth={1.5} />
                    </div>
                    <div class="px-1.5 pb-4 pt-3.5">
                        <h3 class="text-[22px] font-medium tracking-[-0.02em]">Passkey</h3>
                        <p class="mt-0.5 text-[13px] font-medium text-ink-faint">
                            Face, fingerprint or PIN
                        </p>
                    </div>
                    <button
                        type="button"
                        class="btn-primary mt-auto h-11.5 w-full rounded-circle text-[15px] font-bold"
                        onclick={() => (passkeySheetOpen = true)}
                    >
                        {passkeyCount === 0 ? "Set up" : "Manage"}
                    </button>
                </div>

                <div class="slide-tile">
                    <div
                        class="flex h-26 items-center justify-center gap-2 rounded-[20px] bg-canvas"
                        aria-hidden="true"
                    >
                        {#each Array(4) as _}
                            <span class="h-3 w-3 rounded-circle bg-ink"></span>
                        {/each}
                        <span class="h-6.5 w-0.5 rounded-sm bg-primary"></span>
                    </div>
                    <div class="px-1.5 pb-4 pt-3.5">
                        <h3 class="text-[22px] font-medium tracking-[-0.02em]">Password</h3>
                        <p class="mt-0.5 text-[13px] font-medium text-ink-faint">
                            Your sign-in password
                        </p>
                    </div>
                    <button
                        type="button"
                        class="mt-auto h-11.5 w-full rounded-circle bg-ink text-[15px] font-bold text-white transition-transform active:scale-[0.98]"
                        onclick={() => (changePasswordBottomSheetController = true)}
                    >
                        Change
                    </button>
                </div>
            </div>

            <h2 class="pb-3.5 pt-4 text-2xl font-medium tracking-[-0.02em] text-ink">
                Everything <span class="text-ink-faint/70">else</span>
            </h2>
            <MenuList>
                <MenuRow
                    title="Feedback"
                    icon={MessageSquareTextIcon}
                    href="/view/feedback"
                />
                {#if install.isOfferable}
                    <MenuRow
                        title="Add to Home Screen"
                        icon={DownloadIcon}
                        onclick={() => (installSheetOpen = true)}
                    />
                {/if}
                <MenuRow
                    title="Log out"
                    icon={LogOutIcon}
                    tone="danger"
                    chevron={false}
                    loading={isSigningOut}
                    onclick={signOut}
                    disabled={isSigningOut}
                />
            </MenuList>
        {/if}
        {#if isNormalUser(profile?.userid ?? "")}
            <button
            class="w-full"
                onpointerdown={onBuildPressStart}
                onpointerup={onBuildPressEnd}
                onpointerleave={onBuildPressEnd}
                onpointercancel={onBuildPressEnd}
            >
                <p
                    class="font-mono text-[10px] text-center text-gray-400 uppercase pt-4 select-none"
                    style="-webkit-touch-callout: none; -webkit-user-select: none;"
                >
                    v3.1 | BUILD REF: 2-14511
                </p>
            </button>
        {/if}
    </div>
</div>

<!-- Bottom Sheet: Change Password -->
<Sheet bind:open={changePasswordBottomSheetController} showClose>
    <section>
        <h2 class="text-lg font-bold tracking-tight text-ink">
            Change password
        </h2>
        <p class="mt-1 text-xs font-medium text-ink-muted">
            Use at least 6 characters. You'll sign in with the new password next
            time.
        </p>

        <form class="mt-5 flex flex-col gap-4" onsubmit={handleChangePassword}>
            <div class="flex flex-col gap-1.5">
                <label
                    for="current-password"
                    class="pl-1 text-sm font-medium text-ink-muted"
                >
                    Current password
                </label>
                <div class="relative">
                    <input
                        id="current-password"
                        type={showCurrent ? "text" : "password"}
                        bind:value={currentPassword}
                        placeholder="Enter your current password"
                        autocomplete="current-password"
                        class="field-input pr-12"
                        disabled={isUpdatingPassword}
                    />
                    <button
                        type="button"
                        class="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-ink-faint transition-colors hover:text-ink"
                        onclick={() => (showCurrent = !showCurrent)}
                        aria-label={showCurrent
                            ? "Hide current password"
                            : "Show current password"}
                    >
                        {#if showCurrent}
                            <EyeOffIcon size={16} />
                        {:else}
                            <EyeIcon size={16} />
                        {/if}
                    </button>
                </div>
            </div>

            <div class="flex flex-col gap-1.5">
                <label
                    for="new-password"
                    class="pl-1 text-sm font-medium text-ink-muted"
                >
                    New password
                </label>
                <div class="relative">
                    <input
                        id="new-password"
                        type={showNew ? "text" : "password"}
                        bind:value={newPassword}
                        placeholder="At least 6 characters"
                        autocomplete="new-password"
                        maxlength={128}
                        class="field-input pr-12"
                        disabled={isUpdatingPassword}
                    />
                    <button
                        type="button"
                        class="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-ink-faint transition-colors hover:text-ink"
                        onclick={() => (showNew = !showNew)}
                        aria-label={showNew
                            ? "Hide new password"
                            : "Show new password"}
                    >
                        {#if showNew}
                            <EyeOffIcon size={16} />
                        {:else}
                            <EyeIcon size={16} />
                        {/if}
                    </button>
                </div>
            </div>

            <div class="flex flex-col gap-1.5">
                <label
                    for="confirm-password"
                    class="pl-1 text-sm font-medium text-ink-muted"
                >
                    Confirm new password
                </label>
                <input
                    id="confirm-password"
                    type={showNew ? "text" : "password"}
                    bind:value={confirmPassword}
                    placeholder="Re-enter the new password"
                    autocomplete="new-password"
                    maxlength={128}
                    class="field-input"
                    disabled={isUpdatingPassword}
                />
            </div>

            {#if formError}
                <div
                    class="rounded-xl border border-danger/10 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
                >
                    {formError}
                </div>
            {/if}

            {#if formMessage}
                <div
                    class="flex items-start gap-2.5 rounded-xl border border-primary/10 bg-primary-soft px-4 py-3 text-sm font-medium text-primary-ink"
                >
                    <InfoIcon size={16} class="mt-0.5 shrink-0" />
                    <span>{formMessage}</span>
                </div>
            {/if}

            <button
                type="submit"
                class="btn-primary mt-1 h-12 text-sm"
                disabled={isUpdatingPassword}
            >
                {isUpdatingPassword
                    ? "Updating password..."
                    : "Update password"}
            </button>
        </form>
    </section>
</Sheet>

<InstallSheet bind:open={installSheetOpen} />
<PasskeySheet bind:open={passkeySheetOpen} />
<BuildInfoSheet bind:open={buildInfoOpen} />
