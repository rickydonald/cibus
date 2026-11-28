<script lang="ts">
    import { onMount } from "svelte";
    import {
        ArrowLeftIcon,
        PasscodeLockIcon,
    } from "@untitled-theme/icons-svelte";
    import {
        DownloadIcon,
        EyeIcon,
        EyeOffIcon,
        InfoIcon,
        KeyRoundIcon,
        LogOutIcon,
        MessageSquareTextIcon,
        UserIcon,
    } from "@lucide/svelte";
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
    import { cart } from "#lib/stores/cart.svelte";
    import { goto } from "$app/navigation";
    import {
        normalizePersonName,
        avatarUrl,
        personInitials,
    } from "#lib/utils/person-name.ts";
    import { isGuestUserId } from "#lib/password-reset.ts";
    import { Sheet } from "@ricky-donald/hades";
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

    function openBuildPanel() {
        clearTimeout(holdTimer);
        buildTaps = 0;
        buildInfoOpen = true;
    }

    // Either gesture opens it: 7 quick taps, or one continuous 7s hold.
    function onBuildPressStart() {
        // if (!isNormalUser(profile?.userid || "")) return;
        const now = Date.now();
        buildTaps = now - lastTapAt > 600 ? 1 : buildTaps + 1;
        lastTapAt = now;
        if (buildTaps >= BUILD_PANEL_TAPS) {
            openBuildPanel();
            return;
        }
        clearTimeout(holdTimer);
        holdTimer = setTimeout(openBuildPanel, BUILD_PANEL_HOLD_MS);
    }

    function onBuildPressEnd() {
        clearTimeout(holdTimer);
    }

    onMount(() => {
        profile = getCachedEatRightProfile();
        profileLoaded = true;
    });

    const displayName = $derived(
        normalizePersonName(profile?.name, {
            casing: "title",
            part: "full",
            includeHonorifics: true,
        }),
    );
    const isGuestAccount = $derived(isGuestUserId(profile?.userid));

    const initials = $derived(personInitials(profile?.name) || "?");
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

    const isStudent = $derived.by(() => {
        return /^\d{2}-[A-Z]{3}-(?:[A-Z]{2}-)?\d{3}$/.test(
            profile?.userid ?? "",
        );
    });
</script>

<div class="min-h-screen text-ink antialiased">
    <!-- Header -->
    <div class="page-header">
        <div
            class="safe-top-offset flex items-center gap-4 px-6 py-4 max-w-md mx-auto lg:max-w-lg"
        >
            <button
                onclick={() => goto("/view/home")}
                class="icon-btn"
                aria-label="Go back"
            >
                <ArrowLeftIcon class="h-4 w-4" />
            </button>

            <div>
                <h1 class="text-lg font-bold tracking-tight text-ink">
                    Settings
                </h1>
                <p class="text-xs font-medium text-ink-muted">
                    Your account details
                </p>
            </div>
        </div>
    </div>

    <div class="px-4 pb-12 pt-4 max-w-md mx-auto space-y-5 lg:max-w-lg">
        <!-- Profile -->
        <section class="card overflow-hidden">
            <div class="flex items-center gap-4 px-5 pt-5 pb-4">
                <div
                    class="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-circle bg-primary-soft text-lg font-bold text-primary-ink border border-gray-200"
                >
                    {initials}
                    {#if avatar && isStudent}
                        <!-- Initials stay underneath if the image can't load. -->
                        <img
                            src={avatar}
                            alt=""
                            class="absolute inset-0 h-full w-full"
                            onerror={(event) => event.currentTarget.remove()}
                        />
                    {/if}
                </div>
                <div class="min-w-0">
                    <h2
                        class="truncate text-lg font-bold tracking-tight text-ink"
                    >
                        {displayName || "--"}
                    </h2>
                    <p class="mt-0.5 text-xs font-medium text-ink-muted">
                        Eat Right account
                    </p>
                </div>
            </div>

            <div class="divide-y divide-line/70 border-t border-line">
                <div class="flex items-center gap-3 px-5 py-3.5">
                    <UserIcon size={16} class="shrink-0 text-ink-faint" />
                    <div class="min-w-0 flex-1">
                        <p class="section-label">User ID</p>
                        <p
                            class="mt-0.5 truncate font-mono text-sm font-semibold text-ink tracking-wider"
                        >
                            {profile?.userid || "--"}
                        </p>
                    </div>
                </div>
            </div>
        </section>

        {#if profileLoaded && isGuestAccount}
            <section class="card p-5">
                <h2 class="text-base font-bold tracking-tight text-ink">
                    Password
                </h2>
                <p class="mt-1 text-sm font-medium text-ink-muted">
                    Your password is the last 4 digits of your registered mobile
                    number.
                </p>
            </section>
        {/if}

        {#if profileLoaded}
            <MenuList
                label="Security"
                footnote="Passkeys are protected by your device and can be removed at any time."
            >
                <MenuRow
                    title="Passkeys"
                    hint="Sign in with your face, fingerprint, or device PIN"
                    icon={KeyRoundIcon}
                    onclick={() => (passkeySheetOpen = true)}
                />
                {#if !isGuestAccount}
                    <MenuRow
                        title="Change password"
                        hint="Update your sign-in password"
                        icon={PasscodeLockIcon}
                        onclick={() =>
                            (changePasswordBottomSheetController = true)}
                    />
                {/if}
            </MenuList>

            <MenuList label="Account">
                <MenuRow
                    title="Feedback"
                    hint="Rate a counter or report a bug"
                    icon={MessageSquareTextIcon}
                    href="/view/feedback"
                />

                {#if install.isOfferable}
                    <MenuRow
                        title="Add to Home Screen"
                        hint="Open Eat Right like an app"
                        icon={DownloadIcon}
                        onclick={() => (installSheetOpen = true)}
                    />
                {/if}
                <MenuRow
                    title="Logout"
                    hint="Sign out of your Eat Right account"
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
                    v3.0 | BUILD REF: 14511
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
<PasskeySheet bind:open={passkeySheetOpen} {isGuestAccount} />
<BuildInfoSheet bind:open={buildInfoOpen} />
