<script lang="ts">
    import AuthShell from "#lib/components/custom/AuthShell.svelte";
    import RegistrationSwitch from "#lib/components/custom/RegistrationSwitch.svelte";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import { fade, slide } from "svelte/transition";
    import {
        ArrowRightIcon,
        CheckIcon,
        CopyIcon,
        MessageCircleIcon,
    } from "@lucide/svelte";
    import { goto } from "$app/navigation";

    type RegisterStep = "details" | "otp" | "done";

    let step = $state<RegisterStep>("details");
    let userType = $state<"student" | "staff" | "guest">("student");
    let otp = $state("");
    let identifier = $state("");
    let mobileNumber = $state("");
    let error = $state("");
    let otpError = $state("");
    let isSubmitting = $state(false);
    let isVerifying = $state(false);
    let resendSeconds = $state(0);
    let registeredUserId = $state("");
    let passwordHint = $state<string | null>(null);
    let activationRequired = $state(false);

    const otpLength = $derived(userType === "guest" ? 4 : 6);

    const identifierField = $derived.by(() => {
        if (userType === "staff")
            return {
                id: "staff-id",
                label: "Faculty / Staff ID",
                placeholder: "Your college-issued ID",
                uppercase: true,
            };
        if (userType === "guest")
            return {
                id: "guest-name",
                label: "Full name",
                placeholder: "e.g. Donald",
                uppercase: false,
            };
        return {
            id: "dept-no",
            label: "Department number",
            placeholder: "e.g. 25-PCS-018",
            uppercase: true,
        };
    });

    function selectUserType(value: "student" | "staff" | "guest") {
        userType = value;
        identifier = "";
        otp = "";
        error = "";
        otpError = "";
        activationRequired = false;
    }

    function validateForm(): string | null {
        const cleanIdentifier = identifier.trim();
        if (userType === "guest") {
            if (cleanIdentifier.length < 2) return "Enter your full name.";
        } else if (
            !/^[A-Za-z0-9][A-Za-z0-9._/-]{1,49}$/.test(cleanIdentifier)
        ) {
            return "Enter a valid college ID.";
        }
        if (!/^[6-9]\d{9}$/.test(mobileNumber)) {
            return "Enter a valid 10-digit Indian mobile number.";
        }
        return null;
    }

    async function handleRegister() {
        error = "";
        otpError = "";
        const validationError = validateForm();
        if (validationError) {
            error = validationError;
            return;
        }

        isSubmitting = true;
        try {
            const response = await fetch("/api/v1/register", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    userType,
                    identifier: identifier.trim(),
                    mobile: mobileNumber,
                }),
                cache: "no-store",
            });
            const data = await response.json();
            if (!response.ok || data.error) {
                error = data.error ?? "Unable to send the OTP.";
                return;
            }

            otp = "";
            resendSeconds = 30;
            if (step !== "otp") {
                step = "otp";
            }
        } catch {
            error = "Unable to reach the registration service.";
        } finally {
            isSubmitting = false;
        }
    }

    async function verifyNumber() {
        otpError = "";
        if (otp.length !== otpLength) {
            otpError = `Enter the ${otpLength}-digit OTP.`;
            return;
        }

        isVerifying = true;
        try {
            const response = await fetch("/api/v1/register/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    userType,
                    identifier: identifier.trim(),
                    mobile: mobileNumber,
                    otp,
                }),
                cache: "no-store",
            });
            const data = await response.json();
            if (!response.ok || data.error) {
                otpError = data.error ?? "Unable to verify the OTP.";
                return;
            }

            registeredUserId = data.userId ?? identifier.trim().toUpperCase();
            passwordHint = data.passwordHint ?? null;
            activationRequired = data.activationRequired === true;
            otp = "";
            step = "done";
        } catch {
            otpError = "Unable to reach the verification service.";
        } finally {
            isVerifying = false;
        }
    }

    async function resendOtp() {
        error = "";
        await handleRegister();
        if (error) {
            otpError = error;
            error = "";
        }
    }

    // "+91 98•••••210": enough to recognise the number without showing it all.
    const maskedMobile = $derived(
        mobileNumber.length === 10
            ? `${mobileNumber.slice(0, 2)}•••••${mobileNumber.slice(-3)}`
            : mobileNumber,
    );

    let otpFocused = $state(false);
    let idCopied = $state(false);

    async function copyUserId() {
        try {
            await navigator.clipboard.writeText(registeredUserId);
            idCopied = true;
            setTimeout(() => (idCopied = false), 1600);
        } catch {
            // Clipboard can be blocked; the ID is still on screen to read.
        }
    }

    function backToDetails() {
        step = "details";
        otp = "";
        otpError = "";
    }

    async function continueToLogin() {
        await goto(
            `/login?registered=1&userId=${encodeURIComponent(registeredUserId)}${activationRequired ? "&guestPending=1" : ""}`,
        );
    }

    $effect(() => {
        otp = otp.replace(/[^0-9]/g, "").slice(0, otpLength);
        mobileNumber = mobileNumber.replace(/[^0-9]/g, "").slice(0, 10);
    });

    $effect(() => {
        if (resendSeconds <= 0) return;
        const timer = window.setTimeout(() => (resendSeconds -= 1), 1000);
        return () => window.clearTimeout(timer);
    });
</script>

<AuthShell swapKey={step}>
    {#if step !== "done"}
        <!-- Step bars, like Forgot password. -->
        <div class="mb-5 flex items-center gap-1.5" aria-label="Step {step === 'otp' ? 2 : 1} of 2">
            {#each [0, 1] as i}
                <div
                    class="h-1 rounded-circle transition-all duration-300 {i === (step === 'otp' ? 1 : 0)
                        ? 'w-7 bg-primary'
                        : i < (step === 'otp' ? 1 : 0)
                          ? 'w-2.5 bg-primary/35'
                          : 'w-2.5 bg-line-strong'}"
                ></div>
            {/each}
        </div>
    {/if}
    {#if step === "details"}
        <h1 class="auth-title">
            <span class="block">Join</span>
            <span class="block text-ink-faint/70">Eat Right</span>
        </h1>

        <div class="mt-7">
            <RegistrationSwitch value={userType} onChange={selectUserType} />
        </div>

        <form
            class="mt-5 flex flex-col gap-5"
            onsubmit={(event) => {
                event.preventDefault();
                void handleRegister();
            }}
        >
            <div>
                <label class="auth-label" for={identifierField.id}
                    >{identifierField.label}</label
                >
                {#key identifierField.id}
                    <input
                        type="text"
                        placeholder={identifierField.placeholder}
                        id={identifierField.id}
                        autocomplete={userType === "guest" ? "name" : "off"}
                        autocapitalize={identifierField.uppercase
                            ? "characters"
                            : "words"}
                        bind:value={identifier}
                        disabled={isSubmitting}
                        required
                        in:fade={{ duration: 180 }}
                        class="auth-input {identifierField.uppercase
                            ? 'font-semibold uppercase'
                            : ''}"
                    />
                {/key}
            </div>

            <div>
                <label class="auth-label" for="mobile">Mobile number</label>
                <div class="relative">
                    <span
                        class="pointer-events-none absolute inset-y-4 left-4 flex items-center border-r border-line pr-2.5 font-mono text-[15px] font-semibold text-ink-faint"
                        >+91</span
                    >
                    <input
                        type="tel"
                        inputmode="numeric"
                        autocomplete="tel-national"
                        placeholder="10-digit mobile number"
                        id="mobile"
                        bind:value={mobileNumber}
                        disabled={isSubmitting}
                        minlength="10"
                        maxlength="10"
                        required
                        class="auth-input pl-16 font-mono font-semibold tabular-nums"
                    />
                </div>
            </div>

            <p class="-mt-2 flex items-center gap-2 px-1 text-xs font-medium text-ink-faint">
                <MessageCircleIcon size={14} strokeWidth={2} class="shrink-0" />
                We'll text a code to this number.
            </p>

            {#if error}
                <p
                    class="auth-alert-danger"
                    role="alert"
                    transition:slide={{ duration: 240 }}
                >
                    {error}
                </p>
            {/if}

            <button
                type="submit"
                disabled={isSubmitting}
                class="btn-auth group"
            >
                {#if isSubmitting}
                    <Spinner />
                    <span>Sending code…</span>
                {:else}
                    <span>Continue</span>
                    <ArrowRightIcon
                        size="18"
                        strokeWidth="2.2"
                        class="transition-transform duration-200 group-hover:translate-x-0.5"
                    />
                {/if}
            </button>
        </form>
    {:else if step === "otp"}
        <h1 class="auth-title">
            <span class="block">Verify</span>
            <span class="block text-ink-faint/70">your number</span>
        </h1>
        <p class="mt-3.5 text-sm font-medium text-ink-muted">
            Code sent to
            <span class="font-mono font-semibold text-ink">+91 {maskedMobile}</span>
            ·
            <button
                type="button"
                class="auth-link"
                disabled={isVerifying}
                onclick={backToDetails}>Change</button
            >
        </p>

        <form
            class="mt-7 flex flex-col gap-5"
            onsubmit={(event) => {
                event.preventDefault();
                void verifyNumber();
            }}
        >
            <div class="relative flex gap-2">
                {#each Array(otpLength) as _, i}
                    <span
                        class="otp-box"
                        class:filled={i < otp.length}
                        class:active={otpFocused && i === Math.min(otp.length, otpLength - 1)}
                        aria-hidden="true">{otp[i] ?? ""}</span
                    >
                {/each}
                <input
                    id="register-otp"
                    bind:value={otp}
                    type="text"
                    inputmode="numeric"
                    autocomplete="one-time-code"
                    maxlength={otpLength}
                    aria-label="{otpLength}-digit code"
                    disabled={isVerifying}
                    required
                    oninput={() => (otp = otp.replace(/\D/g, "").slice(0, otpLength))}
                    onfocus={() => (otpFocused = true)}
                    onblur={() => (otpFocused = false)}
                    class="absolute inset-0 h-full w-full cursor-text opacity-0"
                />
            </div>

            {#if otpError}
                <p
                    class="auth-alert-danger"
                    role="alert"
                    transition:slide={{ duration: 240 }}
                >
                    {otpError}
                </p>
            {/if}

            <button
                type="submit"
                class="btn-auth"
                disabled={otp.length !== otpLength || isVerifying}
            >
                {#if isVerifying}
                    <Spinner />
                    <span>Verifying…</span>
                {:else}
                    <span>Verify</span>
                    <CheckIcon size="18" strokeWidth="2.4" />
                {/if}
            </button>

            <button
                type="button"
                class="-mt-1 self-center text-[13px] font-semibold text-ink-faint transition-colors hover:text-primary-ink disabled:hover:text-ink-faint"
                disabled={resendSeconds > 0 || isSubmitting || isVerifying}
                onclick={() => void resendOtp()}
            >
                {#if resendSeconds > 0}
                    Resend code in <span class="font-mono text-ink"
                        >{Math.floor(resendSeconds / 60)}:{String(resendSeconds % 60).padStart(2, "0")}</span
                    >
                {:else}
                    {isSubmitting ? "Sending…" : "Resend code"}
                {/if}
            </button>
        </form>
    {:else}
        <div
            class="mx-auto grid h-19 w-19 place-items-center rounded-circle bg-success-soft text-success shadow-[0_0_0_8px_rgb(11_120_68/0.06)]"
        >
            <CheckIcon size="34" strokeWidth="2.6" />
        </div>
        <h1 class="auth-title mt-6 text-center">
            <span class="block">You're</span>
            <span class="block text-ink-faint/70">all set</span>
        </h1>
        {#if activationRequired}
            <p class="auth-subtitle text-center">
                Your guest account was created with the user ID below.
            </p>
        {/if}

        <div class="mt-7 rounded-3xl border border-line bg-canvas p-[18px]">
            <p class="text-xs font-semibold text-ink-faint">Your user ID</p>
            <div class="mt-1.5 flex items-center justify-between gap-3">
                <span class="min-w-0 truncate font-mono text-2xl font-semibold tracking-[0.06em] text-ink"
                    >{registeredUserId}</span
                >
                <button
                    type="button"
                    class="grid h-9 w-9 shrink-0 place-items-center rounded-circle border border-line bg-surface text-ink-muted transition-colors hover:text-ink"
                    aria-label={idCopied ? "Copied" : "Copy user ID"}
                    onclick={() => void copyUserId()}
                >
                    {#if idCopied}
                        <CheckIcon size={16} strokeWidth={2.6} class="text-success" />
                    {:else}
                        <CopyIcon size={16} strokeWidth={2} />
                    {/if}
                </button>
            </div>
            <p
                class="mt-3.5 border-t border-dashed border-line-strong pt-3.5 text-[13px] font-medium leading-5 text-ink-muted"
            >
                {#if passwordHint === "NAME_2_CHARS_MOBILE_LAST_4"}
                    Your password is the first two letters of your name, exactly as you typed
                    them, followed by the last 4 digits of your mobile number.
                {:else}
                    Your sign-in details have been sent to your mobile number.
                {/if}
            </p>
        </div>

        {#if activationRequired}
            <div class="auth-alert-warning mt-4">
                Visit the Foodcourt Manager to activate your account before
                signing in.
            </div>
        {/if}

        <button
            type="button"
            class="btn-auth group mt-6"
            onclick={() => void continueToLogin()}
        >
            <span
                >{activationRequired
                    ? "Back to sign in"
                    : "Continue to sign in"}</span
            >
            <ArrowRightIcon
                size="18"
                strokeWidth="2.2"
                class="transition-transform duration-200 group-hover:translate-x-0.5"
            />
        </button>
    {/if}

    {#snippet footer()}
        <p class="text-center text-sm text-ink-muted">
            Already have an account?
            <a href="/login" class="auth-link">Sign in</a>
        </p>
        <p
            class="mx-auto mt-3 max-w-xs text-center text-xs leading-5 text-ink-faint"
        >
            By continuing, you agree to use Eat Right responsibly on campus.
        </p>
    {/snippet}
</AuthShell>
