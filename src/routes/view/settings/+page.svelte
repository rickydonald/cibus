<script lang="ts">
    import { onMount } from "svelte";
    import { ArrowLeftIcon } from "@untitled-theme/icons-svelte";
    import {
        CheckIcon,
        ChevronRightIcon,
        DownloadIcon,
        EyeIcon,
        EyeOffIcon,
        InfoIcon,
        KeyRoundIcon,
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
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { UserKeyIcon } from "@lucide/svelte";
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

    const displayName = $derived(
        normalizePersonName(profile?.name, {
            casing: "title",
            part: "full",
            includeHonorifics: true,
        }),
    );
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

<SafeTopBar tone="canvas" />

<div class="min-h-screen pt-(--safe-area-inset-top) text-ink antialiased">
    <div class="mx-auto max-w-md px-safe pb-[calc(var(--safe-area-inset-bottom)+2rem)] pt-5 lg:max-w-lg">
        <div class="flex items-center justify-between">
            <a href="/view/home" class="icon-btn" aria-label="Go back">
                <ArrowLeftIcon class="h-5 w-5 text-ink-muted" />
            </a>
            <h1 class="text-[17px] font-semibold tracking-tight text-ink">
                Eat Right <span class="text-ink-faint/70">Settings</span>
            </h1>
            <span class="w-10 shrink-0" aria-hidden="true"></span>
        </div>

        <section aria-label="Your account" class="card mt-4 flex items-center gap-3.5 p-4">
            <div
                class="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-circle border border-line bg-primary-soft text-[19px] font-bold text-primary-ink"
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
            <div class="flex min-w-0 flex-col gap-1">
                <p class="line-clamp-2 text-[19px] font-semibold leading-tight tracking-[-0.02em] wrap-anywhere">
                    {displayName || "--"}
                </p>
                <p class="flex items-center gap-2 text-[13px] font-medium text-ink-muted">
                    <span>{accountKind}</span>
                    <span class="h-0.75 w-0.75 rounded-circle bg-ink-faint/60" aria-hidden="true"></span>
                    <span class="truncate font-mono tracking-[0.04em] text-ink-faint">
                        {profile?.userid || "--"}
                    </span>
                </p>
            </div>
        </section>

        {#if profileLoaded}
            <h2 class="mb-2 ml-4.25 mt-7 text-[13px] font-semibold text-ink-faint">
                Sign-in &amp; security
            </h2>

            <!-- Only once the list says there are none; a failed load keeps the plain row. -->
            {#if passkeyCount === 0}
                <div class="mb-2.5 flex items-center gap-3 rounded-3xl bg-primary-soft py-3.5 pl-4 pr-3.5">
                    <UserKeyIcon size={26} strokeWidth={1.6} class="shrink-0 text-primary" />
                    <div class="min-w-0 flex-1">
                        <p class="text-[15px] font-semibold text-ink">Use a passkey</p>
                        <p class="text-[13px] font-medium text-ink-muted">Face, fingerprint or PIN</p>
                    </div>
                    <button
                        type="button"
                        class="h-11 shrink-0 rounded-circle bg-primary px-4.5 text-sm font-bold text-white transition-transform active:scale-[0.97]"
                        onclick={() => (passkeySheetOpen = true)}
                    >
                        Set up
                    </button>
                </div>
            {/if}

            <MenuList>
                {#if passkeyCount !== 0}
                    <MenuRow
                        title="Passkeys"
                        hint="Face, fingerprint or PIN"
                        icon={UserKeyIcon}
                        onclick={() => (passkeySheetOpen = true)}
                    >
                        {#snippet trailing()}
                            {#if passkeyCount}
                                <span
                                    class="flex h-6 shrink-0 items-center gap-1 rounded-circle bg-success-soft pl-2 pr-2.5 text-xs font-bold text-success"
                                >
                                    <CheckIcon size={12} strokeWidth={3} />
                                    On
                                </span>
                            {/if}
                            <ChevronRightIcon size={17} class="menu-row-chevron" />
                        {/snippet}
                    </MenuRow>
                {/if}
                <MenuRow
                    title="Change Password"
                    icon={KeyRoundIcon}
                    onclick={() => (changePasswordBottomSheetController = true)}
                />
            </MenuList>

            <h2 class="mb-2 ml-4.25 mt-7 text-[13px] font-semibold text-ink-faint">App</h2>
            <MenuList>
                <MenuRow
                    title="Send feedback"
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
            </MenuList>

            <button
                type="button"
                class="mt-7 flex h-13 w-full items-center justify-center gap-2 rounded-circle border border-line bg-surface text-[15px] font-bold text-danger transition-transform active:scale-[0.97] disabled:opacity-45"
                onclick={signOut}
                disabled={isSigningOut}
            >
                {#if isSigningOut}
                    <Spinner size={17} />
                {:else}
                    <LogOutIcon size={17} />
                {/if}
                Log out
            </button>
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
                    class="select-none pt-6 text-center font-mono text-[11px] uppercase tracking-[0.06em] text-gray-400"
                    style="-webkit-touch-callout: none; -webkit-user-select: none;"
                >
                    Eat Right · v3.1 · 2-14511
                </p>
            </button>
        {/if}
    </div>
</div>

<!-- Bottom Sheet: Change Password -->
<Sheet bind:open={changePasswordBottomSheetController} showClose>
    <section>
        <h2 class="text-[22px] font-semibold tracking-[-0.02em] text-ink">
            Change password
        </h2>
        <p class="mt-1 text-sm font-medium leading-snug text-ink-muted">
            At least 6 characters. You'll be signed out and sign back in with
            the new one.
        </p>

        <form class="mt-5 flex flex-col gap-4" onsubmit={handleChangePassword}>
            <div class="flex flex-col gap-1.5">
                <label
                    for="current-password"
                    class="pl-1 text-sm font-semibold text-ink-muted"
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
                    class="pl-1 text-sm font-semibold text-ink-muted"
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
                    class="pl-1 text-sm font-semibold text-ink-muted"
                >
                    Confirm new password
                </label>
                <input
                    id="confirm-password"
                    type={showNew ? "text" : "password"}
                    bind:value={confirmPassword}
                    placeholder="Type it again"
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
                class="btn-primary mt-1 h-13 rounded-circle text-base font-bold"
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
