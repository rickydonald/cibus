// Cibus Catch: catch falling food on a thali, dodge chillies. Pure rules, so they can be tested.

export type DropKind = "food" | "chilli" | "gold";

export const MAX_LIVES = 3;
const FOODS = ["🥟", "🍛", "🍩", "☕", "🍪", "🍚"];

/** What falls next. Chillies get more common the longer the run lasts. */
export function pickDrop(random: () => number, elapsedSec: number): { kind: DropKind; emoji: string } {
    const roll = random();
    const chilliChance = Math.min(0.12 + elapsedSec * 0.004, 0.3);
    if (roll < 0.03) return { kind: "gold", emoji: "🥭" };
    if (roll < 0.03 + chilliChance) return { kind: "chilli", emoji: "🌶️" };
    return { kind: "food", emoji: FOODS[Math.floor(random() * FOODS.length)] };
}

/** Every 5 catches in a row adds ×1, up to ×5. */
export function comboMultiplier(combo: number): number {
    return Math.min(1 + Math.floor(combo / 5), 5);
}

export function catchPoints(kind: DropKind, combo: number): number {
    if (kind === "gold") return 50;
    if (kind === "chilli") return 0;
    return 10 * comboMultiplier(combo);
}

/**
 * Seconds a drop takes to fall to the plate. Time, not px/s, so every screen
 * height plays the same: a calm 2.4s at the start, ramping to 0.8s (after 40s).
 */
export function fallTime(elapsedSec: number): number {
    return Math.max(0.8, 2.4 - elapsedSec * 0.04);
}

/**
 * Milliseconds until the next drop. Never under 320ms: at full speed that keeps
 * drops 40% of the screen apart, so two never land together.
 */
export function spawnGap(elapsedSec: number): number {
    return Math.max(320, 900 - elapsedSec * 14);
}
