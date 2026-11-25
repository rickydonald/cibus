<script lang="ts">
    import { fade } from "svelte/transition";
    import { HeartIcon, WifiOffIcon, XIcon } from "@lucide/svelte";
    import {
        MAX_LIVES,
        catchPoints,
        comboMultiplier,
        fallTime,
        pickDrop,
        spawnGap,
        type DropKind,
    } from "#lib/cibus-catch.ts";

    import { connection } from "#lib/client/connection.svelte.ts";

    let { open = $bindable(false) }: { open?: boolean } = $props();

    type Drop = { kind: DropKind; emoji: string; x: number; y: number; speed: number };
    type Pop = { x: number; y: number; text: string; color: string; age: number };

    const BEST_KEY = "eatright:cibus-catch-best";
    const SIZE = 34;
    const PLATE_W = 96;
    /** Strip under the plate where the thumb slides, so it never covers the plate or the food. */
    const THUMB_ZONE = 108;
    const KEY_SPEED = 420;

    const reduceMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let phase = $state<"ready" | "playing" | "over">("ready");
    let score = $state(0);
    let lives = $state(MAX_LIVES);
    let combo = $state(0);
    let best = $state(readBest());
    let newBest = $state(false);
    let width = $state(360);
    let height = $state(640);
    let canvas = $state<HTMLCanvasElement>();
    const plateY = $derived(height - THUMB_ZONE);
    const multiplier = $derived(comboMultiplier(combo));
    /** The multiplier just lost, shown struck out for a moment; 0 when none. */
    let comboLost = $state(0);
    let comboLostTimer: ReturnType<typeof setTimeout> | undefined;

    // Per-frame values stay plain: 60 updates a second don't need reactivity.
    let plateX = 180;
    let keyDir = 0;
    let drops: Drop[] = [];
    let pops: Pop[] = [];
    let elapsed = 0;
    let nextSpawn = 0;
    let shakeUntil = 0;
    let bumpUntil = 0;
    let last = 0;
    let frame = 0;

    function readBest(): number {
        try {
            return Number(localStorage.getItem(BEST_KEY)) || 0;
        } catch {
            return 0;
        }
    }

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
    const clampPlate = (x: number) => clamp(x, PLATE_W / 2, width - PLATE_W / 2);

    function start() {
        score = 0;
        lives = MAX_LIVES;
        combo = 0;
        comboLost = 0;
        clearTimeout(comboLostTimer);
        newBest = false;
        drops = [];
        pops = [];
        elapsed = 0;
        nextSpawn = 500;
        plateX = width / 2;
        phase = "playing";
        last = performance.now();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(loop);
        canvas?.focus();
    }

    function loop(now: number) {
        // Clamp so a backgrounded tab doesn't teleport everything on return.
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        elapsed += dt;
        plateX = clampPlate(plateX + keyDir * KEY_SPEED * dt);

        nextSpawn -= dt * 1000;
        if (nextSpawn <= 0) {
            drops.push({
                ...pickDrop(Math.random, elapsed),
                x: SIZE / 2 + Math.random() * (width - SIZE),
                y: -SIZE,
                // Same speed for every drop at a given moment, so a later drop never catches up with an earlier one.
                speed: (plateY + SIZE) / fallTime(elapsed),
            });
            nextSpawn = spawnGap(elapsed);
        }

        drops = drops.filter((drop) => {
            drop.y += drop.speed * dt;
            const onPlate =
                drop.y >= plateY - SIZE / 2 &&
                drop.y <= plateY + 16 &&
                Math.abs(drop.x - plateX) <= PLATE_W / 2 + SIZE / 3;
            if (onPlate) {
                land(drop, now);
                return false;
            }
            if (drop.y > plateY + 30) {
                if (drop.kind === "food") {
                    breakCombo();
                    pops.push({ x: drop.x, y: plateY - 6, text: "Miss", color: "#a8a29e", age: 0 });
                }
                return false;
            }
            return true;
        });
        pops = pops.filter((pop) => (pop.age += dt) < 0.7);

        draw(now);
        if (lives <= 0) return endRun();
        frame = requestAnimationFrame(loop);
    }

    function land(drop: Drop, now: number) {
        if (drop.kind === "chilli") {
            lives--;
            breakCombo();
            if (!reduceMotion) shakeUntil = now + 220;
            navigator.vibrate?.(80);
            pops.push({ x: drop.x, y: plateY - 34, text: "Spicy!", color: "#e1320e", age: 0 });
            return;
        }
        if (drop.kind === "gold") lives = Math.min(lives + 1, MAX_LIVES);
        else combo++;
        if (!reduceMotion) bumpUntil = now + 90;
        const points = catchPoints(drop.kind, combo);
        score += points;
        pops.push({
            x: drop.x,
            y: plateY - 34,
            text: drop.kind === "gold" ? "+50 ♥" : `+${points}`,
            color: drop.kind === "gold" ? "#d98a00" : "#1c1917",
            age: 0,
        });
    }

    /** Resets the combo; a lost ×2 or more stays on screen briefly so the player sees what went. */
    function breakCombo() {
        const lost = comboMultiplier(combo);
        combo = 0;
        if (lost < 2) return;
        comboLost = lost;
        clearTimeout(comboLostTimer);
        comboLostTimer = setTimeout(() => (comboLost = 0), 700);
    }

    function endRun() {
        cancelAnimationFrame(frame);
        keyDir = 0;
        phase = "over";
        draw();
        if (score > best) {
            best = score;
            newBest = true;
            try {
                localStorage.setItem(BEST_KEY, String(best));
            } catch {
                // Private mode: the best score just won't stick.
            }
        }
    }

    function draw(now = performance.now()) {
        const ctx = canvas?.getContext("2d");
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        if (now < shakeUntil) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

        // Counter top: the thumb strip. A track with a grip under the plate shows where to slide.
        const counterTop = plateY + 18;
        const trackY = counterTop + (height - counterTop) / 2;
        ctx.fillStyle = "#efe9df";
        ctx.fillRect(-10, counterTop, width + 20, height - counterTop + 10);
        ctx.fillStyle = "#e3dccf";
        ctx.fillRect(-10, counterTop, width + 20, 2);
        ctx.strokeStyle = "#ddd4c6";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(28, trackY);
        ctx.lineTo(width - 28, trackY);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#1c1917";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(plateX - 26, trackY - 15, 52, 30, 15);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#736c65";
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("‹  ›", plateX, trackY + 1);

        ctx.font = `${SIZE - 4}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        for (const drop of drops) {
            if (drop.kind === "gold") {
                ctx.fillStyle = "rgba(255, 176, 32, 0.35)";
                ctx.beginPath();
                ctx.arc(drop.x, drop.y, SIZE * 0.72, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillText(drop.emoji, drop.x, drop.y);
        }

        // Thali: a steel plate seen from the side; it dips a little on each catch.
        const y = plateY + (now < bumpUntil ? 3 : 0);
        ctx.fillStyle = "#d9d6d0";
        ctx.strokeStyle = "#1c1917";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(plateX, y, PLATE_W / 2, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f4f2ee";
        ctx.beginPath();
        ctx.ellipse(plateX, y - 2, PLATE_W / 2 - 10, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = "700 16px system-ui, sans-serif";
        for (const pop of pops) {
            ctx.globalAlpha = 1 - pop.age / 0.7;
            ctx.fillStyle = pop.color;
            ctx.fillText(pop.text, pop.x, pop.y - pop.age * 56);
        }
        ctx.restore();
    }

    function movePlate(event: PointerEvent) {
        if (phase !== "playing") return;
        plateX = clampPlate(event.offsetX);
        if (event.type === "pointerdown") canvas?.setPointerCapture(event.pointerId);
    }

    function onKey(event: KeyboardEvent, down: boolean) {
        if (!open) return;
        if (down && event.key === "Escape") return void (open = false);
        const dir = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!dir || phase !== "playing") return;
        event.preventDefault();
        if (down) keyDir = dir;
        else if (keyDir === dir) keyDir = 0;
    }

    // Size the canvas for sharp drawing on high-density screens.
    $effect(() => {
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        plateX = phase === "playing" ? clampPlate(plateX) : width / 2;
        draw();
    });

    // While open: no page scroll behind the game. On close: stop the frame loop.
    $effect(() => {
        if (!open) {
            cancelAnimationFrame(frame);
            keyDir = 0;
            if (phase === "playing") phase = "ready";
            return;
        }
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = overflow;
        };
    });
</script>

<svelte:window onkeydown={(event) => onKey(event, true)} onkeyup={(event) => onKey(event, false)} />

{#if open}
    <div
        class="fixed inset-0 z-[60] flex flex-col bg-canvas select-none"
        role="dialog"
        aria-modal="true"
        aria-label="Cibus Catch game"
        transition:fade={{ duration: reduceMotion ? 0 : 160 }}
    >
        <div class="mx-auto flex w-full max-w-md flex-1 flex-col">
            <header class="safe-top-offset flex items-center gap-3 px-5 pb-2 pt-3">
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
                        {#if connection.lost}
                            <WifiOffIcon class="h-3 w-3" /> Offline ·
                        {/if}
                        Cibus Catch
                    </span>
                    <span class="flex items-baseline gap-2">
                        <span class="font-mono text-2xl font-bold tabular-nums text-ink">{score}</span>
                        {#if comboLost}
                            <span
                                class="combo-lost rounded-circle bg-primary-soft px-2.5 py-0.5 font-mono text-sm font-bold text-primary line-through"
                                aria-hidden="true"
                            >
                                ×{comboLost}
                            </span>
                        {:else if multiplier > 1}
                            {#key multiplier}
                                <span
                                    class="combo-up rounded-circle bg-accent px-2.5 py-0.5 font-mono text-sm font-bold text-ink"
                                    aria-label="Combo times {multiplier}"
                                >
                                    ×{multiplier}
                                </span>
                            {/key}
                        {/if}
                    </span>
                </div>
                <span
                    class="flex items-center gap-1.5 rounded-circle border border-line bg-surface px-3 py-2"
                    role="img"
                    aria-label="{lives} of {MAX_LIVES} lives left"
                >
                    {#each { length: MAX_LIVES } as _, i}
                        {#key i < lives}
                            <HeartIcon
                                class="heart h-6 w-6 {i < lives ? 'fill-primary text-primary' : 'text-ink-faint/35'}"
                                strokeWidth={2.25}
                            />
                        {/key}
                    {/each}
                </span>
                <button type="button" class="icon-btn" aria-label="Close game" onclick={() => (open = false)}>
                    <XIcon class="h-4 w-4" />
                </button>
            </header>

            <div
                class="relative flex-1 overflow-hidden"
                bind:clientWidth={width}
                bind:clientHeight={height}
            >
                <canvas
                    bind:this={canvas}
                    class="absolute inset-0 block touch-none outline-none"
                    style:width="{width}px"
                    style:height="{height}px"
                    tabindex="0"
                    aria-label="Game area. Slide along the bottom strip or use the arrow keys to move the plate."
                    onpointerdown={movePlate}
                    onpointermove={movePlate}
                ></canvas>

                {#if phase !== "playing"}
                    <div
                        class="absolute inset-x-0 top-0 flex flex-col items-center justify-center gap-3 px-8 text-center"
                        style:bottom="{THUMB_ZONE}px"
                        transition:fade={{ duration: reduceMotion ? 0 : 120 }}
                    >
                        {#if phase === "over"}
                            <p class="text-sm font-semibold text-ink-muted" aria-live="polite">Too spicy!</p>
                            <p class="font-mono text-5xl font-bold tabular-nums text-ink">{score}</p>
                            <p class="text-sm font-medium text-ink-muted">
                                {newBest ? "New best! 🎉" : `Best ${best}`}
                            </p>
                        {:else}
                            <p class="text-4xl" aria-hidden="true">🥟 🍛 🌶️ 🥭</p>
                            <p class="text-base font-semibold text-ink">
                                Catch the food. Dodge the chillies.
                            </p>
                            <p class="text-sm text-ink-muted">
                                Golden mango gives a life back.<br />Slide your thumb along the bottom.
                            </p>
                            {#if best > 0}
                                <p class="font-mono text-xs font-semibold text-ink-faint">Best {best}</p>
                            {/if}
                        {/if}
                        <button type="button" class="btn-primary mt-2 min-h-13 px-10 text-base" onclick={start}>
                            {phase === "over" ? "Play again" : "Start"}
                        </button>
                    </div>
                {/if}
            </div>
        </div>
        <!-- Below the home indicator: same counter colour, no play. -->
        <div class="shrink-0 bg-[#efe9df]" style:height="var(--safe-area-inset-bottom)"></div>
    </div>
{/if}

<style>
    /* A heart pops when it is lost or won back, so the change is hard to miss. */
    @media (prefers-reduced-motion: no-preference) {
        :global(.heart) {
            animation: cibus-heart-pop 280ms ease-out;
        }
    }
    /* Combo badge: pops when the multiplier goes up, shakes and fades when it's lost. */
    .combo-up {
        display: inline-block;
    }
    .combo-lost {
        display: inline-block;
        animation: combo-fade 700ms ease-in forwards;
    }
    @media (prefers-reduced-motion: no-preference) {
        .combo-up {
            animation: cibus-heart-pop 280ms ease-out;
        }
        .combo-lost {
            animation:
                combo-shake 300ms ease-in-out,
                combo-fade 700ms ease-in forwards;
        }
    }
    @keyframes combo-shake {
        0%,
        100% {
            transform: translateX(0);
        }
        25% {
            transform: translateX(-4px);
        }
        75% {
            transform: translateX(4px);
        }
    }
    @keyframes combo-fade {
        0%,
        60% {
            opacity: 1;
        }
        100% {
            opacity: 0;
        }
    }
    @keyframes -global-cibus-heart-pop {
        0% {
            transform: scale(1.5);
        }
        100% {
            transform: scale(1);
        }
    }
</style>
