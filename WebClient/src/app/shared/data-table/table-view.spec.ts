import { pageWindow, PAGE_GAP } from './page-window';
import { TableView } from './table-view';

interface Row { id: number; name: string; price: number | null }

const rows: Row[] = [
  { id: 1, name: 'นวดไทย', price: 300 },
  { id: 2, name: 'นวดเท้า', price: null },
  { id: 3, name: 'อโรมา', price: 900 },
  { id: 4, name: 'นวดคอ', price: 150 },
];

describe('TableView', () => {
  const view = () => new TableView<Row>({ name: (row) => row.name, price: (row) => row.price }, { pageSize: 2 });

  it('keeps the original order until a column is sorted', () => {
    expect(view().rows(rows).map((row) => row.id)).toEqual([1, 2]);
  });

  it('sorts ascending, then descending, with empty values last both ways', () => {
    const table = view();
    table.setPageSize(10);

    table.sort('price');
    expect(table.rows(rows).map((row) => row.id)).toEqual([4, 1, 3, 2]);
    expect(table.sortIcon('price')).toBe('↑');
    expect(table.ariaSort('price')).toBe('ascending');

    table.sort('price');
    expect(table.rows(rows).map((row) => row.id)).toEqual([3, 1, 4, 2]);
    expect(table.sortIcon('price')).toBe('↓');
    expect(table.sortIcon('name')).toBe('⇅');
  });

  it('sorts Thai text with the Thai collation', () => {
    const table = view();
    table.setPageSize(10);
    table.sort('name');
    expect(table.rows(rows).map((row) => row.name)).toEqual(['นวดคอ', 'นวดเท้า', 'นวดไทย', 'อโรมา']);
  });

  it('pages the rows and pulls the page back when rows disappear', () => {
    const table = view();
    table.goPage(2);
    expect(table.rows(rows).map((row) => row.id)).toEqual([3, 4]);

    expect(table.pageFor(2)).toBe(1);
    expect(table.rows(rows.slice(0, 2)).map((row) => row.id)).toEqual([1, 2]);
  });

  it('returns to page 1 when sorting or changing the page size', () => {
    const table = view();
    table.goPage(2);
    table.sort('name');
    expect(table.page).toBe(1);

    table.goPage(2);
    table.setPageSize(25);
    expect(table.page).toBe(1);
  });

  it('ignores columns it has no sort value for', () => {
    const table = view();
    table.sort('unknown');
    expect(table.sortKey).toBe('');
  });
});

describe('pageWindow', () => {
  it('shows every page when there are few', () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('collapses long runs into a gap but never hides a single page', () => {
    expect(pageWindow(10, 20)).toEqual([1, PAGE_GAP, 8, 9, 10, 11, 12, PAGE_GAP, 20]);
    expect(pageWindow(4, 20)).toEqual([1, 2, 3, 4, 5, 6, PAGE_GAP, 20]);
  });
});
