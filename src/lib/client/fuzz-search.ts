export const HISTORY_SEEDS: string[] = [
    "nSBNloJKHDWaytrL7S6lvqqW1jjD3Ta4a0us/cxTwd4pIQ+9e8gMwuPRgPbBZvaoklWS2nl4i1vJxhwg2MJM/MczkeM=",
    "6p4sS7mlzaqcXbSOmM1XInFv5sgUwHQUJUH3DD5NOtGSwtjB8AtW8VQgMMUYKMEtgjHweKF+ezxyc5g2fcceodNIBuA=",
];

export const MIN_QUERY_LENGTH = 3;

const TAG_BYTES = 4;
const IV_BYTES = 12;
const encoder = new TextEncoder();

/** Case and spacing don't matter: " hello  World " and "HELLO WORLD" share one cache key. */
export function normalizeHistoryKey(text: string): string {
    return text.trim().replace(/\s+/g, " ").toUpperCase();
}

export function isNormalUser(userId: string) {
    return /^\d{2}-[A-Z]{3}-(?:[A-Z]{2}-)?\d{3}$/.test(userId);
}

const sha256 = async (text: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

/** Lookup tag and key come from separate hashes, so the tag gives away nothing about the key. */
async function derive(historyKey: string) {
    const tag = (await sha256(`mi:t:${historyKey}`)).slice(0, TAG_BYTES);
    const key = await crypto.subtle.importKey(
        "raw",
        await sha256(`mi:k:${historyKey}`),
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
    );
    return { tag, key };
}

/** One entry: base64 of tag (4) + iv (12) + AES-GCM ciphertext. */
export async function sealHistoryEntry(historyKey: string, value: string): Promise<string> {
    const { tag, key } = await derive(normalizeHistoryKey(historyKey));
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const sealed = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(value)),
    );
    return btoa(String.fromCharCode(...tag, ...iv, ...sealed));
}

// Prefetched entry for the build-info panel; unlocked by a reference typed at
// runtime, so its key never ships in the bundle.
const PINNED_SEEDS = [
    "7T3vD3xnFUstyHhOm0dTeiSy6KbkiFf+s7x9RQwNi8AH4IFWbO72lA80SHMNviIPJjRURGCANqItgni7uqHci5THn24lhvbIcl78Ok+HXNwCKxX+esOvQizJI0+G7er/w47KcKfJ+9ghH0QUS39v78CJaDPG198BtCMgpcUmsLYRoT/dI0Q3aa+Oq2Fl3Mn4s95v/abDjVBDV9qcymUB4Pl14b+JIf8M7klUTvdICvLKelYtbJhTWIuANLCoZ4/Eem170UHc4aeG3hi1wvCdso0TAbCckSu0UTU/aRLarmP5SGTyWREgNstwdduIhWPrE0vXBT4AjMc5LNcqcfZEDp3IdUMCsoefvK55JNhtyjn2zuBkfs2AsNZG1/lqAdtPyEx7Nx9oeDPPkiC0Yt3n7EgxsVsauaTF21EOZWfvxnNDa7KRXoAyu8/YLKKlRGskNuVMIo1hZr0cMAsunlojDNf3tBOmSnXMgp1ptKYvJHJ083jVqJlLcTDJxe5dFfLte8GjbVYUZlE+/2l3ECqF/xIkvOg7vdvyIUXEcIrztsUpZS58S9m/OkYgRWF4UVt0KW/K1JYrYvPkVV1o571rwj2zMSXoZJbqzUJ+7ObHgGMrrVT6I9QdlriG8hXUWtmwyfefY1KnLv3jos18W/hNHYgdQgch1EraXRIxzwvCKIFImxMnc2WuR9NhQUFmNtb/uq3sUlbUK2oJfSNrkmsn4wyXPtiEQ4n8QJ0yBtFSK5lIDgd1zKwtQbcYx/qHgR9YAPkfsd4gK0GiFy+cOYKMrFB9ZhtoN0maGLNukmC9KxsnGJOgwvvqY02qjMM/pyTyBHzoaCmkKOyW5u1JOA==",
];

/** The build-info entry decoded with a runtime reference, or null. */
export async function readPinnedHistory(reference: string): Promise<string[] | null> {
    return readHistorySeed(reference, PINNED_SEEDS);
}

/** Cached lines for a query, or null. */
export async function readHistorySeed(query: string, entries: string[] = HISTORY_SEEDS): Promise<string[] | null> {
    const historyKey = normalizeHistoryKey(query);
    if (historyKey.length < MIN_QUERY_LENGTH || entries.length === 0) return null;
    const { tag, key } = await derive(historyKey);
    for (const entry of entries) {
        const bytes = Uint8Array.from(atob(entry), (c) => c.charCodeAt(0));
        if (!tag.every((value, i) => value === bytes[i])) continue;
        try {
            const plain = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: bytes.slice(TAG_BYTES, TAG_BYTES + IV_BYTES) },
                key,
                bytes.slice(TAG_BYTES + IV_BYTES),
            );
            return new TextDecoder().decode(plain).split("\n");
        } catch {
            // A 4-byte tag can collide with another query's entry; keep looking.
        }
    }
    return null;
}
