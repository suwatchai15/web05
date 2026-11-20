export type SortValue = string | number | boolean | Date | null | undefined;
export type SortDirection = 'asc' | 'desc';

/** What a sortable header needs from its table's view. */
export interface SortState {
  readonly sortKey: string;
  sort(key: string): void;
  sortIcon(key: string): string;
  ariaSort(key: string): 'ascending' | 'descending' | 'none';
}

const thaiCollator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

/**
 * Client-side sort and paging state for one data table: the headers (`th[appSortHeader]`) call `sort()`,
 * the body renders `rows(items)`, and `<app-pager>` reads `pageFor()` / calls `goPage()` and `setPageSize()`.
 * `sortValues` maps each sortable column key to the value its rows sort by.
 */
export class TableView<T> implements SortState {
  page = 1;
  pageSize: number;
  sortKey: string;
  sortDir: SortDirection;

  constructor(
    private readonly sortValues: Record<string, (row: T) => SortValue>,
    options: { pageSize?: number; sortKey?: string; sortDir?: SortDirection } = {},
  ) {
    this.pageSize = options.pageSize ?? 10;
    this.sortKey = options.sortKey ?? '';
    this.sortDir = options.sortDir ?? 'asc';
  }

  /** Sorts by `key`, or flips the direction when it is already the sort column; goes back to page 1. */
  sort(key: string): void {
    if (!this.sortValues[key]) return;
    if (this.sortKey === key) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortKey = key;
      this.sortDir = 'asc';
    }
    this.page = 1;
  }

  sortIcon(key: string): string {
    if (this.sortKey !== key) return '⇅';
    return this.sortDir === 'asc' ? '↑' : '↓';
  }

  ariaSort(key: string): 'ascending' | 'descending' | 'none' {
    if (this.sortKey !== key) return 'none';
    return this.sortDir === 'asc' ? 'ascending' : 'descending';
  }

  /** The page actually shown for `total` rows: `page`, pulled back when rows were removed or filtered out. */
  pageFor(total: number): number {
    const lastPage = Math.max(1, Math.ceil(total / this.pageSize));
    return Math.min(Math.max(1, this.page), lastPage);
  }

  /** The sorted rows of the current page. */
  rows(items: readonly T[]): T[] {
    const value = this.sortValues[this.sortKey];
    const sorted = value ? [...items].sort((a, b) => this.compare(value(a), value(b))) : [...items];
    const start = (this.pageFor(items.length) - 1) * this.pageSize;
    return sorted.slice(start, start + this.pageSize);
  }

  goPage(page: number): void {
    this.page = page;
  }

  setPageSize(size: number): void {
    this.pageSize = size;
    this.page = 1;
  }

  /** Back to page 1, e.g. when a search box changes which rows match. */
  firstPage(): void {
    this.page = 1;
  }

  // Empty values always sort last, whichever the direction.
  private compare(a: SortValue, b: SortValue): number {
    const aEmpty = a === null || a === undefined || a === '';
    const bEmpty = b === null || b === undefined || b === '';
    if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
    const order = typeof a === 'string' && typeof b === 'string'
      ? thaiCollator.compare(a, b)
      : Number(a) - Number(b);
    return this.sortDir === 'asc' ? order : -order;
  }
}
