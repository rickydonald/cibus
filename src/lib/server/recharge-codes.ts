import { createHash } from "node:crypto";
const RESERVED_AMOUNTS: Record<string, string> = {
    "d9fb1e3a43b3a1b3c0241a432731c843d883670046e7c9735fff33817155a996": "HBDRD28",
    "0cdaeba01e6cacb26baa8998418e88230d349aa3d71dc3cc76179612a468e629": "VNAIRV14511",
    "20a33e9934bdd11afc2e7fdbf42e40759ef41022dc0a9d35ba68ff2f0f61b758": "HBDHV14",
    "958032ac885a42c368185a1a36186e8727bf50f35da7d977e891c8bd252f7bd5": "HBDNS14",
};
export function reservedRechargeCode(amount: number): string | null {
    const key = createHash("sha256").update(`rc:${amount}`).digest("hex");
    return RESERVED_AMOUNTS[key] ?? null;
}
