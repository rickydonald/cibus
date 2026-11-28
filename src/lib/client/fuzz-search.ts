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
    "FmEErZIDHsQFcFYL6stv+eymywPWM6Ez8zSxXB70GTNGaM4ak0ZKinuJ8EcydRu1pbN8H7DrzjH8R1VBIzFF33DXiQWV7QzqdOD93dYbHW2pgOSiQZGf/qfFYpQaqXVX6KafI31On/nnqXBJcthf9iO9GdBu2V62k0D53eWR8IokmoljzmbgwCAKBUUY6+RPZXmoxpjsk6QG9X2gBIhnnYzmUcC+yuGy5htZX4kX/t3/rEeVWnglq3avlWDhtRNCUiKa4aVO0Aaxta7zVGrW2/iX2MXju8bkWZpMF8vf1jy3rc5LVe0SwgdLdyb5U2vtVoji3ICoSHKkmaI6TJqy2kvCNb4nOeEA9sjmCzpL+qz81p0T6/Hj8vmGIW2JWIv2PzRi9uC5FK6Ep56cfSEXl7rfRBJu3vbo4ypvPnz4fmPU24i4EzCx5WG4ydNxa25hdMMsCZsNXK9WSnnISMaZBmXsCYKg/QHRpjbdE4/g/s4wdUFOwmSZ9jkbDAYTN+Gd/U+J8icm6NiwXADnb9gJmMRljQ5AWUFWGuXq/bdIdGY663XgxQ1n8TCdSJ6h272MPsh9gHhNS8PzJlFsMSu5mxL2I+/ofc1+WNXU6AwqMwB+WnXERVMFGq4Qrsl2laFob+SOrJKsUod4evuChKDKdnMCGIme8+D9sDI9n3E+Xp75X2pnFhbHqEZFegyPjL4fZK20j6WrBMQ/ZZwKEEN7eSaIM86QjtI+daK8IwnOjHv9t/OxS/VvomnchxrjoSTeKNK2sEbVPD48+RxzsMJRNr4HrE56ZLpbHzNW+bq/t4ARMOhzqWFhaeVVJqDjWejg6iiz5ekd1caDm6I5wt4o8FOUDF0BlxA4+wbE8t6pXp5/Bt7yc/8rTojH0iQslWR8noa9Rjl5Er1X//U1kqrv8e93fhfvMllUgCMgILMg04bciFzSLtbJfBn8kTW3DXhlhFkz0irClXpjN2zbKDqtxU8pnWKNpJBR41NMJUKbNg==",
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
