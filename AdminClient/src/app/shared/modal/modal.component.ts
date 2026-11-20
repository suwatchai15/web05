import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  inject,
  input,
  output,
} from '@angular/core';
import { AdminStore } from '../../services/admin-store';

let nextId = 0;

/**
 * Open modals, oldest first. A modal can open another (the renewal confirm opens the slip viewer), so Esc
 * closes only the top one, and the page scroll lock is released only when the last one closes — releasing
 * it per modal would leave the page locked when they close out of order.
 */
const openModals: ModalComponent[] = [];
let overflowBeforeFirstModal = '';

/**
 * Add/edit dialog: render it inside `@if` and close it from `closed`.
 * Projected content keeps the parent's styles; the store's error is repeated here because the page banner sits behind the backdrop.
 */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './modal.component.html',
  styleUrl: './modal.component.scss',
  host: { '(document:keydown.escape)': 'closeIfTop()' },
})
export class ModalComponent implements OnDestroy {
  readonly title = input.required<string>();
  readonly kicker = input('');
  readonly description = input('');
  readonly closed = output<void>();

  protected readonly store = inject(AdminStore);
  protected readonly titleId = `modal-title-${++nextId}`;
  private readonly previousFocus = document.activeElement as HTMLElement | null;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    if (!openModals.length) overflowBeforeFirstModal = document.body.style.overflow;
    openModals.push(this);
    document.body.style.overflow = 'hidden';
    this.store.errorMessage = '';
    afterNextRender(() => {
      const field = host.querySelector<HTMLElement>('.modal-body input:not([type=hidden]), .modal-body ng-select input');
      (field ?? host.querySelector<HTMLElement>('.modal-close'))?.focus();
    });
  }

  protected closeIfTop(): void {
    if (openModals.at(-1) === this) this.closed.emit();
  }

  ngOnDestroy(): void {
    const index = openModals.indexOf(this);
    if (index >= 0) openModals.splice(index, 1);
    if (!openModals.length) document.body.style.overflow = overflowBeforeFirstModal;
    this.previousFocus?.focus?.();
  }
}
