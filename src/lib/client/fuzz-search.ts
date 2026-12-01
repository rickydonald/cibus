export const HISTORY_SEEDS: string[] = [
    "nSBNloJKHDWaytrL7S6lvqqW1jjD3Ta4a0us/cxTwd4pIQ+9e8gMwuPRgPbBZvaoklWS2nl4i1vJxhwg2MJM/MczkeM=",
    "6p4sS7mlzaqcXbSOmM1XInFv5sgUwHQUJUH3DD5NOtGSwtjB8AtW8VQgMMUYKMEtgjHweKF+ezxyc5g2fcceodNIBuA=",
];

export const MIN_QUERY_LENGTH = 3;

const TAG_BYTES = 4;
const IV_BYTES = 12;
const encoder = new TextEncoder();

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

export async function sealHistoryEntry(historyKey: string, value: string): Promise<string> {
    const { tag, key } = await derive(normalizeHistoryKey(historyKey));
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const sealed = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(value)),
    );
    return btoa(String.fromCharCode(...tag, ...iv, ...sealed));
}

const PINNED_SEEDS = [
    "FmEErXrp+k1yYl4864qW8PThlNBVXHqbOOwICnovGxjzN3Iw+aD2GCFsJuWuKRXHLkCPgqV6SQe1B9aHojmWddHkEeW4iBEX2zCfeCHNlfHMz8JW0u6Q2Ommv4EkR1iCERynmFIQQGTNJcUu5RQqmfvjv2tMCDQq/59KWjYbwySFDMnQVJBV3/l4KxKogKXL9mQeMWuSg39X8/P6oB5oiuJ+ooVvwHwo5tyn8nOIScEgmJJ7P7ezoVwYYf8ViS76jfMux0NXb7ES220zSJyCjEE6ned4KKER3sOMjW44tZK2J5/68K3MDGQ1uSLhqtE9X8O7Q4YHyxOHsbrHlvy0vCOm0VLeh5u56Wk/Gk4kjFm3EfPeXDgHBzlJnfn8jz3aEQR0DkngQq4KCsT0uvqNz4MpevLQPnXnholWN6lAcXuCZVZo3P1sefknEA10ppERYu/rKp9BfMjQljPTDIMJmONEoKlnPQqoeYoQBGYZavp6cEx6M94VeTd2C+85yKuocumOyHnWsYeMpIbOicy5kynU9DSYsr1fpgsMsZfu6GecPXPuMajJQRd0G1y8hjShIAGBu0yj1kAKlsKUFzmt49yZYB+XACDceFdomhxxIABgcoHHHl/1hDMAPH4fI5ZpKjIeAr/znYMladXzmsp4QjioSNGtrB9qv1LkeGCkbjOAhb3l8F+jcTvAhooa6R+5A3T1rf0SmY0luywz2KS/BcpeeHZQWFMooW2wDCAKfSadj9FMt3G6mgjdJH5opNaWNuz8JHHJD/izy6JjL3Qg71L7iOaqivJk9ybaYk3seA2ldTkE8vud89QolTkM78givph3X+KaB9U+uWxtgYC3pIoF2OqdM4jwEJDlE2guTFW16vgrVpj5nQ0BzBdEog5He9BtaKLdQJjS6O9UuMlM9ZPRtZKjsUSdGgZd4EhqmFsPnlid4gbP2L9kSch8iCaAUSZvd3t4Kg+TGwTX6KA6p6100Dq5",
];

export async function readPinnedHistory(reference: string): Promise<string[] | null> {
    return readHistorySeed(reference, PINNED_SEEDS);
}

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
