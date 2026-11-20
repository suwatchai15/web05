export const PAGE_GAP = '…';
export type PageWindowItem = number | typeof PAGE_GAP;

/**
 * Page buttons to show: first, last, and `radius` pages either side of the current one.
 * Skipped runs become PAGE_GAP, unless the run is a single page (then the page itself is shown).
 */
export function pageWindow(page: number, totalPages: number, radius = 2): PageWindowItem[] {
  if (totalPages < 1) return [];

  const from = Math.max(1, page - radius);
  const to = Math.min(totalPages, page + radius);
  const items: PageWindowItem[] = [];

  if (from > 1) items.push(1);
  if (from === 3) items.push(2);
  else if (from > 3) items.push(PAGE_GAP);

  for (let p = from; p <= to; p++) items.push(p);

  if (to === totalPages - 2) items.push(totalPages - 1);
  else if (to < totalPages - 2) items.push(PAGE_GAP);
  if (to < totalPages) items.push(totalPages);

  return items;
}
