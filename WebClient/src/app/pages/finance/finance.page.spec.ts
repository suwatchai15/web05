import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { FinancialDocument } from '../../core/models';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { FinancePage } from './finance.page';

describe('FinancePage', () => {
  it('issues a tax document and reissues it with corrected buyer details', async () => {
    const receipt: FinancialDocument = {
      id: 'receipt-id',
      saleId: 'sale-id',
      replacesDocumentId: null,
      documentNumber: 'RCP-S-261114-0001',
      documentType: 'Receipt',
      status: 'Issued',
      issuedAt: '2026-11-14T04:00:00Z',
      sellerName: 'ร้านนวด',
      sellerTaxId: '1234567890123',
      sellerAddress: 'กรุงเทพฯ',
      sellerPhone: '',
      sellerBranchCode: '00000',
      buyerType: 'Individual',
      buyerName: 'สมใจ',
      buyerTaxId: null,
      buyerAddress: null,
      buyerBranchCode: null,
      cancellationReason: null,
      cancelledAt: null,
      reissueReason: null,
      sale: {
        id: 'sale-id',
        saleNumber: 'S-261114-0001',
        branchId: 'branch-id',
        customerId: 'customer-id',
        staffId: null,
        roomId: null,
        paymentMethod: 'Cash',
        status: 'Paid',
        subtotal: 1000,
        discount: 0,
        taxRate: 7,
        taxAmount: 70,
        total: 1070,
        redeemedPoints: 0,
        earnedPoints: 0,
        createdAt: '2026-11-14T04:00:00Z',
        items: [],
      },
    };
    const issuedTaxDocument: FinancialDocument = {
      ...receipt,
      id: 'tax-id',
      documentNumber: 'TI-S-261114-0001',
      documentType: 'TaxInvoice',
      buyerType: 'Juristic',
      buyerName: 'บริษัท ตัวอย่าง จำกัด',
      buyerTaxId: '1234567890123',
      buyerAddress: 'กรุงเทพฯ',
      buyerBranchCode: '00000',
      reissueReason: null,
    };
    const replacement: FinancialDocument = {
      ...issuedTaxDocument,
      id: 'replacement-id',
      replacesDocumentId: issuedTaxDocument.id,
      documentNumber: 'TI-S-261114-0001-R1',
      reissueReason: 'แก้ไขข้อมูลผู้ซื้อ',
    };
    const settings = {
      vatEnabled: true,
      vatRate: 7,
      sellerName: 'ร้านนวด',
      sellerTaxId: '1234567890123',
      sellerAddress: 'กรุงเทพฯ',
      sellerPhone: '',
      sellerBranchCode: '00000',
    };
    const api = {
      taxSettings: vi.fn().mockResolvedValue(settings),
      financialDocuments: vi.fn().mockResolvedValue([receipt]),
      issueFinancialDocument: vi.fn().mockResolvedValue(issuedTaxDocument),
      reissueFinancialDocument: vi.fn().mockResolvedValue(replacement),
    };
    const store = {
      selectedDate: '2026-11-14',
      selectedBranchId: 'branch-id',
      branches: [],
      timeZoneOf: () => 'Asia/Bangkok',
      canManage: true,
      busy: false,
      errorMessage: '',
      branchChanged: new Subject<string>(),
      branchName: () => 'สาขากรุงเทพฯ',
      customerName: () => 'สมใจ',
      run: vi.fn(async (action: () => Promise<void>) => {
        store.busy = true;
        try {
          await action();
          return null;
        } finally {
          store.busy = false;
        }
      }),
    };

    await TestBed.configureTestingModule({
      imports: [FinancePage],
      providers: [
        provideRouter([]),
        { provide: MassageApi, useValue: api },
        { provide: WorkspaceStore, useValue: store },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FinancePage);
    fixture.detectChanges();
    await fixture.whenStable();

    fixture.componentInstance['openIssue'](receipt);
    fixture.componentInstance['issueForm'].buyerAddress = 'กรุงเทพฯ';
    await fixture.componentInstance['issueDocument']();

    expect(api.issueFinancialDocument).toHaveBeenCalledWith('sale-id', {
      documentType: 'TaxInvoice',
      buyerType: 'Individual',
      buyerName: 'สมใจ',
      buyerTaxId: '',
      buyerAddress: 'กรุงเทพฯ',
      buyerBranchCode: '',
    });
    expect(api.financialDocuments).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance['dialog']).toBeNull();

    fixture.componentInstance['openReissue'](issuedTaxDocument);
    fixture.componentInstance['reissueForm'] = {
      buyerType: 'Juristic',
      buyerName: 'บริษัท ตัวอย่าง จำกัด',
      buyerTaxId: '1234567890123',
      buyerAddress: 'กรุงเทพฯ',
      buyerBranchCode: '00000',
    };
    fixture.componentInstance['reason'] = 'แก้ไขข้อมูลผู้ซื้อ';
    await fixture.componentInstance['reissueDocument']();

    expect(api.reissueFinancialDocument).toHaveBeenCalledWith(issuedTaxDocument.id, {
      reason: 'แก้ไขข้อมูลผู้ซื้อ',
      buyerType: 'Juristic',
      buyerName: 'บริษัท ตัวอย่าง จำกัด',
      buyerTaxId: '1234567890123',
      buyerAddress: 'กรุงเทพฯ',
      buyerBranchCode: '00000',
    });
    expect(fixture.componentInstance['dialog']).toBe('preview');
    expect(fixture.componentInstance['selectedDocument']).toEqual(replacement);
  });
});
