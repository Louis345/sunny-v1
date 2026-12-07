/**
 * SANDBOX ONLY. The season book's two barriers (owner and family, 2026-12-07): the Studio adds an item to the book, it
 * drops at random when she finishes nodes on her board, and only then does the store sell it for coins.
 */
export type BookState = "waiting" | "in-store" | "owned";
export type BookPage = { id: string; name: string; icon: string; colours: [string, string]; items: string[] };

export const inBook = (id: string, pages: BookPage[]) => pages.some((page) => page.items.includes(id));

/** Items outside the book are always in the store; a book item only once it has dropped. */
export const releasedToStore = (id: string, pages: BookPage[], dropped: ReadonlySet<string>) => !inBook(id, pages) || dropped.has(id);

export const bookState = (id: string, owned: ReadonlySet<string>, dropped: ReadonlySet<string>): BookState =>
  owned.has(id) ? "owned" : dropped.has(id) ? "in-store" : "waiting";

/** Two pages to a spread. */
export function spreadOf(pages: BookPage[], itemId: string): number {
  const index = pages.findIndex((page) => page.items.includes(itemId));
  return index < 0 ? 0 : Math.floor(index / 2);
}
