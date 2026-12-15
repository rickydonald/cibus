export function isWalletRefund(remarks: string): boolean {
    return /\bre[\s-]?fund\b/i.test(remarks);
}

// The backend may put the category in `type` or `remarks`, so check both.
export function isWalletCashTopup(type: string, remarks: string): boolean {
    return /\bcash[\s_-]?top[\s_-]?up\b/i.test(`${type} ${remarks}`);
}

export type WalletTransaction = {
    date: string;
    amount: number;
    balance: number;
    sort_time?: number;
    type: string;
    remarks: string;
};

export type WalletPage = {
    transactions?: WalletTransaction[];
    pagination?: { page?: number; hasMore?: boolean };
};

export function walletPage(data: WalletPage, page: number, previous: WalletTransaction[] = []) {
    const existingKeys = new Set(previous.map(transactionKey));
    const incoming = Array.isArray(data.transactions) ? data.transactions : [];
    return {
        transactions: previous.concat(incoming.filter(tx => !existingKeys.has(transactionKey(tx)))),
        transactionPage: Number(data.pagination?.page) || page,
        hasMoreTransactions: data.pagination?.hasMore === true,
    };
}

// Backend sends "20-06-2026 12:00 PM" (DD-MM-YYYY, IST): group by the day part, show the time part.
const DAY_PATTERN = /^(\d{2})-(\d{2})-(\d{4})\s*(.*)$/;

function dayLabel(date: Date, today: Date): string {
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return "Today";
    if (date.toDateString() === yesterday.toDateString())
        return "Yesterday";
    return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        ...(date.getFullYear() !== today.getFullYear() && {
            year: "numeric",
        }),
    }).format(date);
}

// Unparseable dates land in "Earlier" and keep their full text.
export function transactionTime(tx: WalletTransaction): string {
    return DAY_PATTERN.exec(tx.date ?? "")?.[4] || tx.date;
}

export function groupTransactions(transactions: WalletTransaction[], groupByDay: boolean, today = new Date()) {
    if (!groupByDay) return [{ label: "", items: transactions }];
    const groups: { label: string; items: WalletTransaction[] }[] = [];
    for (const tx of transactions) {
        const match = DAY_PATTERN.exec(tx.date ?? "");
        const label = match
            ? dayLabel(
                  new Date(
                      Number(match[3]),
                      Number(match[2]) - 1,
                      Number(match[1]),
                  ),
                  today,
              )
            : "Earlier";
        const last = groups[groups.length - 1];
        if (last?.label === label) last.items.push(tx);
        else groups.push({ label, items: [tx] });
    }
    return groups;
}

export function transactionKey(transaction: WalletTransaction): string {
    return [
        transaction.sort_time,
        transaction.date,
        transaction.amount,
        transaction.balance,
        transaction.type,
        transaction.remarks,
    ].join("|");
}
