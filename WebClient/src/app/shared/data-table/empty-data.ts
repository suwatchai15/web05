import { Component, input } from '@angular/core';

/**
 * Empty state for a data table (illustration + message), used as the only body row:
 * `<tr class="data-table-empty-row"><td [attr.colspan]="n"><app-empty-data message="…" /></td></tr>`
 */
@Component({
  selector: 'app-empty-data',
  template: `
    <div class="empty-data">
      <svg width="72" height="72" viewBox="0 0 72 72" fill="none" aria-hidden="true">
        <rect x="6" y="26" width="60" height="38" rx="6" fill="#dce9df"/>
        <path d="M6 26 L6 20 Q6 16 10 16 L28 16 L33 26 Z" fill="#b9d2c0"/>
        <rect x="6" y="30" width="60" height="34" rx="6" fill="#e8f1ea"/>
        <circle cx="27" cy="44" r="3" fill="#23513f"/>
        <circle cx="45" cy="44" r="3" fill="#23513f"/>
        <path d="M27 55 Q36 51 45 55" stroke="#23513f" stroke-width="2.5" stroke-linecap="round" fill="none"/>
        <path d="M4 18 L5 14 L6 18 L10 19 L6 20 L5 24 L4 20 L0 19 Z" fill="#d8b97f" opacity="0.8"/>
        <path d="M62 12 L63 9 L64 12 L67 13 L64 14 L63 17 L62 14 L59 13 Z" fill="#d8b97f" opacity="0.8"/>
      </svg>
      <strong>{{ message() }}</strong>
      @if (hint()) { <span>{{ hint() }}</span> }
    </div>
  `,
  styles: `
    .empty-data { display: grid; justify-items: center; gap: 4px; padding: 36px 16px; text-align: center; }
    svg { display: block; margin-bottom: 8px; }
    strong { color: #23513f; font-size: 14px; font-weight: 600; }
    span { color: #8b948d; font-size: 14px; }
  `,
})
export class EmptyData {
  readonly message = input('ไม่พบข้อมูล');
  readonly hint = input('');
}
