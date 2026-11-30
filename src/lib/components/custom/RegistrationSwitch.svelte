<script lang="ts">
    import { GraduationCapIcon, IdCardIcon, UserRoundIcon } from "@lucide/svelte";

    let { value = "student", onChange }: {
        value?: "student" | "staff" | "guest";
        onChange?: (value: "student" | "staff" | "guest") => void;
    } = $props();

    const options = [
        { key: "student", label: "Student", icon: GraduationCapIcon },
        { key: "staff", label: "Staff", icon: IdCardIcon },
        { key: "guest", label: "Guest", icon: UserRoundIcon },
    ] as const;

    const activeIndex = $derived.by(() =>
        options.findIndex((o) => o.key === value),
    );
</script>

<div class="segment-control" role="tablist" aria-label="Account type">
    <div
        class="indicator"
        style="transform: translateX(calc({activeIndex} * 100%));"
    ></div>

    {#each options as option}
        <button
            type="button"
            role="tab"
            aria-selected={value === option.key}
            class="segment-button"
            class:active={value === option.key}
            onclick={() => onChange?.(option.key)}
        >
            <option.icon size={17} strokeWidth={2} aria-hidden="true" />
            {option.label}
        </button>
    {/each}
</div>

<style>
    .segment-control {
        position: relative;
        display: flex;
        width: 100%;
        padding: 0.25rem;
        background: var(--color-canvas);
        box-shadow: inset 0 0 0 1px var(--color-line);
        border-radius: 9999px;
        box-sizing: border-box;
        overflow: hidden;
    }

    .indicator {
        position: absolute;
        top: 0.25rem;
        bottom: 0.25rem;
        left: 0.25rem;
        width: calc((100% - 0.5rem) / 3);
        background: var(--color-primary);
        border-radius: 9999px;
        box-shadow: 0 8px 18px -10px rgb(193 40 8 / 0.7);
        transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1);
        will-change: transform;
        z-index: 0;
    }

    .segment-button {
        flex: 1;
        display: flex;
        height: 2.75rem;
        align-items: center;
        justify-content: center;
        gap: 0.4rem;
        border: none;
        background: transparent;
        border-radius: 9999px;
        font-size: 0.875rem;
        font-weight: 700;
        color: var(--color-ink-faint);
        cursor: pointer;
        position: relative;
        z-index: 1;
        transition:
            color 250ms ease,
            transform 150ms ease;
        white-space: nowrap;
    }

    .segment-button.active {
        color: white;
    }

    .segment-button:active {
        transform: scale(0.98);
    }

    .segment-button:focus-visible {
        outline: 2px solid var(--color-primary);
        outline-offset: -3px;
    }

    @media (prefers-reduced-motion: reduce) {
        .indicator {
            transition: none;
        }
    }
</style>
