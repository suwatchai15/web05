import { EmptyData } from './empty-data';
import { Pager } from './pager';
import { SortHeader } from './sort-header';

export { EmptyData } from './empty-data';
export { Pager } from './pager';
export { SortHeader } from './sort-header';
export { TableView } from './table-view';

/**
 * Everything a page needs for a data table; add to the page's `imports`. Markup (styles in workspace.scss):
 * `.data-table-card` > `.data-table-scroll` > `table.data-table`, then `<app-pager>` inside the card.
 */
export const DATA_TABLE = [SortHeader, Pager, EmptyData] as const;
