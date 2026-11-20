import { Component, input } from '@angular/core';
import { SortState } from './table-view';

/** Sortable column header: `<th appSortHeader="name" [view]="view">ชื่อ</th>`; click toggles ↑ / ↓. */
@Component({
  selector: 'th[appSortHeader]',
  host: { '[attr.aria-sort]': 'view().ariaSort(key())' },
  template: `
    <button type="button" class="sort-button" (click)="view().sort(key())">
      <ng-content /><span class="sort-icon" [class.active]="view().sortKey === key()" aria-hidden="true">{{ view().sortIcon(key()) }}</span>
    </button>
  `,
  styles: `
    .sort-button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 0;
      padding: 0;
      border: 0;
      background: none;
      box-shadow: none;
      color: inherit;
      font: inherit;
      text-align: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .sort-button:hover { color: #183e32; }
    .sort-button:focus-visible { border-radius: 4px; outline: 2px solid #d8b97f; outline-offset: 3px; }
    .sort-icon { color: #a3aea7; font-size: 13px; }
    .sort-icon.active { color: #23513f; }
  `,
})
export class SortHeader {
  readonly key = input.required<string>({ alias: 'appSortHeader' });
  readonly view = input.required<SortState>();
}
