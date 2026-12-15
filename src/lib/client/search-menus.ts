import type { MenuItem, Outlet } from "#lib/server/eatright-data.ts";

export type SearchItem = MenuItem & { shopno: number };

export async function loadSearchMenus(
    outlets: Outlet[],
    request: (url: string) => Promise<Response>,
) {
    const menus = await Promise.all(outlets.map(async (outlet): Promise<SearchItem[] | null> => {
        try {
            const response = await request(`/api/v1/outlets/menu/${outlet.id}/${outlet.shopNo}`);
            if (!response.ok) return null;
            const data = await response.json();
            if (!Array.isArray(data)) return null;
            return data.map((item: MenuItem) => ({ ...item, shopno: outlet.shopNo }));
        } catch {
            return null;
        }
    }));

    const failed = outlets.filter((_, index) => menus[index] === null);
    const items = menus.reduce<SearchItem[]>((all, menu) => menu ? all.concat(menu) : all, []);
    return { items, failed };
}
