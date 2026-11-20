import { Component, input, output } from '@angular/core';
import { PAGE_GAP, pageWindow } from './page-window';

/** Table footer: "แสดง x–y จาก n รายการ", rows-per-page select and page buttons. */
@Component({
  selector: 'app-pager',
  template: `
    @if (totalCount() > 0) {
      <div class="pager">
        <div class="pager-summary">
          <span>แสดง {{ pageStart }}–{{ pageEnd }} จาก {{ totalCount() }} รายการ</span>
          <select aria-label="จำนวนแถวต่อหน้า" [value]="pageSize()" (change)="changePageSize($event)">
            @for (size of pageSizeOptions(); track size) {
              <option [value]="size" [selected]="size === pageSize()">{{ size }} / หน้า</option>
            }
          </select>
        </div>
        @if (totalPages > 1) {
          <nav class="pager-nav" aria-label="เปลี่ยนหน้า">
            <button type="button" class="pager-button" aria-label="หน้าก่อนหน้า" (click)="goPage(page() - 1)" [disabled]="page() === 1">‹</button>
            @for (item of pageItems; track $index) {
              @if (item === PAGE_GAP) {
                <span class="pager-gap" aria-hidden="true">…</span>
              } @else {
                <button type="button" class="pager-button" [class.current]="item === page()" [attr.aria-current]="item === page() ? 'page' : null"
                        [attr.aria-label]="'หน้า ' + item" (click)="goPage(+item)">{{ item }}</button>
              }
            }
            <button type="button" class="pager-button" aria-label="หน้าถัดไป" (click)="goPage(page() + 1)" [disabled]="page() === totalPages">›</button>
          </nav>
        }
      </div>
    }
  `,
  styles: `
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 20px;
      border-top: 1px solid #edf0ed;
    }
    .pager-summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      color: #8b948d;
      font-size: 14px;
    }
    select {
      min-height: 32px;
      padding: 0 8px;
      border: 1px solid #dfe5df;
      border-radius: 8px;
      background: #fff;
      color: #344a3f;
      font: inherit;
      font-size: 14px;
    }
    .pager-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
    .pager-button {
      display: grid;
      min-width: 32px;
      height: 32px;
      min-height: 0;
      place-items: center;
      padding: 0 8px;
      border: 1px solid #dfe5df;
      border-radius: 999px;
      background: #fff;
      box-shadow: none;
      color: #52675b;
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    .pager-button:hover:not(:disabled) { border-color: #23513f; color: #23513f; }
    .pager-button.current { border-color: #23513f; background: #23513f; color: #fff; }
    .pager-button:disabled { cursor: default; opacity: 0.45; }
    .pager-button:focus-visible, select:focus-visible { outline: 2px solid #d8b97f; outline-offset: 2px; }
    .pager-gap { padding: 0 4px; color: #8b948d; }
  `,
})
export class Pager {
  readonly page = input(1);
  readonly pageSize = input(10);
  readonly totalCount = input(0);
  readonly pageSizeOptions = input([10, 25, 50, 100]);
  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();

  protected readonly PAGE_GAP = PAGE_GAP;

  protected get totalPages(): number {
    return Math.ceil(this.totalCount() / this.pageSize());
  }

  protected get pageStart(): number {
    return this.totalCount() === 0 ? 0 : (this.page() - 1) * this.pageSize() + 1;
  }

  protected get pageEnd(): number {
    return Math.min(this.page() * this.pageSize(), this.totalCount());
  }

  protected get pageItems() {
    return pageWindow(this.page(), this.totalPages);
  }

  protected goPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.page()) return;
    this.pageChange.emit(page);
  }

  protected changePageSize(event: Event): void {
    this.pageSizeChange.emit(Number((event.target as HTMLSelectElement).value));
  }
}
