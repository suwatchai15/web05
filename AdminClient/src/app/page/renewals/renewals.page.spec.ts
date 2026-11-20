import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PlatformRenewal } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { RenewalsPage } from './renewals.page';

describe('RenewalsPage', () => {
  const pending: PlatformRenewal = {
    tenantId: 't1',
    tenantName: 'บ้านสบาย',
    tenantSlug: 'baan-sabai',
    currentEndsAt: '2026-12-14T17:00:00Z',
    renewal: {
      id: 'r1', planId: 'pro', planName: 'โปร', unitPrice: 9900, cycles: 1, months: 12, amount: 9900,
      paymentMethod: 'BankTransfer', paymentReference: 'TX-1', status: 'Pending', rejectionReason: null,
      requestedBy: 'owner@example.com', createdAt: '2026-11-21T03:00:00Z', reviewedAt: null, newEndsAt: null, hasSlip: true,
    },
  };

  let api: Record<string, ReturnType<typeof vi.fn>>;
  let store: {
    busy: boolean;
    todayLabel: string;
    reloadTenants: ReturnType<typeof vi.fn>;
    reloadPendingRenewals: ReturnType<typeof vi.fn>;
    run: ReturnType<typeof vi.fn>;
  };

  function create() {
    api = {
      renewals: vi.fn().mockResolvedValue([pending]),
      confirmRenewal: vi.fn().mockResolvedValue({ ...pending.renewal, status: 'Confirmed' }),
      rejectRenewal: vi.fn().mockResolvedValue({ ...pending.renewal, status: 'Rejected' }),
      renewalSlip: vi.fn().mockResolvedValue(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })),
    };
    store = {
      busy: false,
      todayLabel: '',
      reloadTenants: vi.fn().mockResolvedValue(undefined),
      reloadPendingRenewals: vi.fn().mockResolvedValue(undefined),
      run: vi.fn(async (action: () => Promise<void>) => {
        await action();
        return true;
      }),
    };
    TestBed.configureTestingModule({
      imports: [RenewalsPage],
      providers: [
        provideRouter([]),
        { provide: PlatformApi, useValue: api },
        { provide: AdminStore, useValue: store },
      ],
    });
    const fixture = TestBed.createComponent(RenewalsPage);
    fixture.detectChanges();
    return fixture;
  }

  it('lists pending requests first and shows the payment details', async () => {
    const fixture = create();
    await store.run.mock.results[0].value;
    fixture.detectChanges();
    expect(api['renewals']).toHaveBeenCalledWith('Pending');
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('บ้านสบาย');
    expect(text).toContain('TX-1');
    expect(text).toContain('รอยืนยัน');
  });

  it('confirms a request and refreshes the queue and the tenant list', async () => {
    const page = create().componentInstance as any;
    page.confirmTarget = pending;
    await page.confirm();
    expect(api['confirmRenewal']).toHaveBeenCalledWith('r1');
    expect(store.reloadTenants).toHaveBeenCalled();
    expect(store.reloadPendingRenewals).toHaveBeenCalled();
    expect(page.confirmTarget).toBeNull();
  });

  it('rejects with the typed reason, or none when left blank', async () => {
    const page = create().componentInstance as any;
    page.openReject(pending);
    page.rejectReason = '  ไม่พบยอดเงินเข้า ';
    await page.reject();
    expect(api['rejectRenewal']).toHaveBeenCalledWith('r1', 'ไม่พบยอดเงินเข้า');
    expect(store.reloadPendingRenewals).toHaveBeenCalled();

    page.openReject(pending);
    await page.reject();
    expect(api['rejectRenewal']).toHaveBeenLastCalledWith('r1', null);
  });

  it('asks for all statuses when the filter is "all"', async () => {
    const page = create().componentInstance as any;
    page.statusFilter = 'all';
    await page.load();
    expect(api['renewals']).toHaveBeenLastCalledWith(undefined);
  });

  it('downloads the slip and shows it in the viewer', async () => {
    const fixture = create();
    await store.run.mock.results[0].value;
    const page = fixture.componentInstance as any;
    await page.openSlip(pending);
    fixture.detectChanges();
    expect(api['renewalSlip']).toHaveBeenCalledWith('r1');
    expect(page.slip.isPdf).toBe(false);
    expect(document.querySelector('.slip-view img')).not.toBeNull();
    page.closeSlip();
    expect(page.slip).toBeNull();
  });

  /** Renders state a test set directly: outside an event nothing marks the zoneless view dirty. */
  function render(fixture: ReturnType<typeof create>): void {
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  }

  it('links each request to the shop and shows the end date confirming would set', async () => {
    const fixture = create();
    await store.run.mock.results[0].value;
    const page = fixture.componentInstance as any;
    render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('tbody a.cell-link')?.getAttribute('href')).toBe('/organizations/t1/subscription');

    page.confirmTarget = { ...pending, confirmEndsAt: '2027-12-14T17:00:00Z' };
    render(fixture);
    expect(document.querySelector('app-modal .renewal-facts')?.textContent).toContain('หมดอายุหลังยืนยัน');
    expect(document.querySelector('app-modal .modal-warning')).toBeNull();

    // A shop with no end date gets one by confirming; the admin is told before confirming.
    page.confirmTarget = { ...pending, currentEndsAt: null, confirmEndsAt: '2027-11-21T17:00:00Z' };
    render(fixture);
    expect(document.querySelector('app-modal .modal-warning')?.textContent).toContain('ไม่มีวันหมดอายุ');
  });

  it('closes only the slip on Escape when it was opened from the confirm dialog, then unlocks the page', async () => {
    const fixture = create();
    await store.run.mock.results[0].value;
    const page = fixture.componentInstance as any;
    page.confirmTarget = pending;
    render(fixture);
    await page.openSlip(pending);
    render(fixture);
    expect(document.querySelectorAll('app-modal')).toHaveLength(2);
    expect(document.body.style.overflow).toBe('hidden');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    render(fixture);
    expect(page.slip).toBeNull();
    expect(page.confirmTarget).toBe(pending);
    expect(document.body.style.overflow).toBe('hidden');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    render(fixture);
    expect(page.confirmTarget).toBeNull();
    expect(document.querySelectorAll('app-modal')).toHaveLength(0);
    expect(document.body.style.overflow).toBe('');
  });
});
