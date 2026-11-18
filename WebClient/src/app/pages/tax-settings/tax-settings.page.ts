import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MassageApi } from '../../core/massage-api';
import { TenantTaxSettings } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule],
  selector: 'app-tax-settings-page',
  styles: ':host { display: contents; } .tax-enable-field { display: flex; align-items: center; gap: 10px; } .tax-enable-field input { width: auto; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './tax-settings.page.html',
})
export class TaxSettingsPage implements OnInit {
  protected settings: TenantTaxSettings = {
    vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
    sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
  };

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
  ) {}

  ngOnInit(): void {
    void this.store.run(async () => {
      this.settings = await this.api.taxSettings();
    });
  }

  protected async save(): Promise<void> {
    await this.store.run(async () => {
      this.settings = await this.api.updateTaxSettings(this.settings);
    });
  }

  protected get sampleTax(): number {
    return Math.round((1_000 * this.settings.vatRate / 100 + Number.EPSILON) * 100) / 100;
  }
}
