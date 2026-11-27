<script lang="ts">
    import { Sheet } from "@ricky-donald/hades";
    import { readPinnedHistory } from "#lib/client/fuzz-search.ts";

    let { open = $bindable(false) }: { open?: boolean } = $props();

    let code = $state("");
    let lines = $state<string[] | null>(null);

    async function resolve(value: string) {
        lines = await readPinnedHistory(value);
    }

    $effect(() => {
        if (!open) {
            code = "";
            lines = null;
        }
    });
</script>

<Sheet bind:open showClose>
    {#if lines && lines.length}
        <section class="flex flex-col items-center px-1 pb-2 text-center">
            <h2
                class="font-display text-xl font-semibold tracking-tight text-ink"
            >
                {lines[0]}
            </h2>
            <div class="mt-3 flex flex-col gap-2.5">
                {#each lines.slice(1) as line}
                    {#if line.startsWith("> ")}
                        <p
                            class="text-xs font-medium italic leading-5 text-ink-faint"
                        >
                            {line.slice(2)}
                        </p>
                    {:else if line.trim()}
                        <p class="text-sm leading-6 text-ink-muted">{line}</p>
                    {:else}
                        <div class="h-1"></div>
                    {/if}
                {/each}
            </div>
        </section>
    {:else}
        <section
            class="flex flex-col items-center gap-2.5 px-6 py-6 text-center"
        >
            <input
                bind:value={code}
                oninput={(e) => resolve(e.currentTarget.value)}
                onchange={(e) => resolve(e.currentTarget.value)}
                placeholder="— — — —"
                autocomplete="off"
                autocapitalize="characters"
                autocorrect="off"
                spellcheck="false"
                class="w-44 rounded-xl border border-line bg-surface px-3 py-2.5 text-center font-mono text-sm tracking-widest text-ink outline-none placeholder:text-ink-faint/50 focus:border-primary"
            />
        </section>
    {/if}
</Sheet>
