import { TestBed } from '@angular/core/testing';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { TaxSettingsPage } from './tax-settings.page';

describe('TaxSettingsPage', () => {
  const defaultSettings = {
    vatEnabled: false,
    vatRate: 7,
    sellerName: '',
    sellerTaxId: '',
    sellerAddress: '',
    sellerPhone: '',
    sellerBranchCode: '00000',
  };

  it('loads shop settings and saves VAT changes', async () => {
    const api = {
      taxSettings: vi.fn().mockResolvedValue(defaultSettings),
      updateTaxSettings: vi.fn().mockResolvedValue({ ...defaultSettings, vatEnabled: true }),
    };
    const store = {
      busy: false,
      errorMessage: '',
      run: vi.fn(async (action: () => Promise<void>) => {
        await action();
        return null;
      }),
    };
    TestBed.configureTestingModule({
      imports: [TaxSettingsPage],
      providers: [
        { provide: MassageApi, useValue: api },
        { provide: WorkspaceStore, useValue: store },
      ],
    });

    const fixture = TestBed.createComponent(TaxSettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance['settings']).toEqual(defaultSettings);

    fixture.componentInstance['settings'].vatEnabled = true;
    await fixture.componentInstance['save']();
    expect(api.updateTaxSettings).toHaveBeenCalledWith({ ...defaultSettings, vatEnabled: true });
    expect(fixture.componentInstance['settings']).toEqual({ ...defaultSettings, vatEnabled: true });
  });
});
