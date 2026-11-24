// DEV_MODE only: in-memory feedback store, reset on server restart.
export type DevFeedback = {
    id: number;
    userid: string;
    category: "shop" | "app";
    outletid: number | null;
    outlet_name: string | null;
    rating: number | null;
    topic: "suggestion" | "bug" | "general" | null;
    comments: string;
    createdat: string;
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

export const devFeedback: DevFeedback[] = [
    { id: 6, userid: "DEVUSER", category: "app", outletid: null, outlet_name: null, rating: null, topic: "bug", comments: "Cart badge does not update after removing the last item.", createdat: hoursAgo(1) },
    { id: 5, userid: "21CS042", category: "shop", outletid: 1, outlet_name: "Momo's Kitchen", rating: 5, topic: null, comments: "Steamed momos were hot and served quickly. Great job!", createdat: hoursAgo(3) },
    { id: 4, userid: "22EC117", category: "shop", outletid: 2, outlet_name: "Fish Fry Center", rating: 2, topic: null, comments: "Waited almost 25 minutes even though the order showed ready.", createdat: hoursAgo(8) },
    { id: 3, userid: "20ME009", category: "app", outletid: null, outlet_name: null, rating: null, topic: "suggestion", comments: "Please add a reorder button on past orders.", createdat: hoursAgo(26) },
    { id: 2, userid: "23BA051", category: "shop", outletid: 1, outlet_name: "Momo's Kitchen", rating: 4, topic: null, comments: "Tasty, but the chutney portion was a bit small.", createdat: hoursAgo(50) },
    { id: 1, userid: "21CS042", category: "app", outletid: null, outlet_name: null, rating: null, topic: "general", comments: "Wallet top-up was smooth, love the new design.", createdat: hoursAgo(72) },
];
