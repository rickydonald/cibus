export function isWalletRefund(remarks: string): boolean {
    return /\bre[\s-]?fund\b/i.test(remarks);
}

// The backend may put the category in `type` or `remarks`, so check both.
export function isWalletCashTopup(type: string, remarks: string): boolean {
    return /\bcash[\s_-]?top[\s_-]?up\b/i.test(`${type} ${remarks}`);
}

export function isValidRechargeAmount(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 1;
}
