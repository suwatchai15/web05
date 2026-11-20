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
 * Add/edit dialog: render it inside `@if` and close it from `closed`.
 * Projected content keeps the parent's styles; the store's error is repeated here because the page banner sits behind the backdrop.
 */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './modal.component.html',
  styleUrl: './modal.component.scss',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class ModalComponent implements OnDestroy {
  readonly title = input.required<string>();
  readonly kicker = input('');
  readonly description = input('');
  readonly closed = output<void>();

  protected readonly store = inject(AdminStore);
  protected readonly titleId = `modal-title-${++nextId}`;
  private readonly previousFocus = document.activeElement as HTMLElement | null;
  private readonly previousOverflow = document.body.style.overflow;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    document.body.style.overflow = 'hidden';
    this.store.errorMessage = '';
    afterNextRender(() => {
      const field = host.querySelector<HTMLElement>('.modal-body input:not([type=hidden]), .modal-body ng-select input');
      (field ?? host.querySelector<HTMLElement>('.modal-close'))?.focus();
    });
  }

  ngOnDestroy(): void {
    document.body.style.overflow = this.previousOverflow;
    this.previousFocus?.focus?.();
  }
}
