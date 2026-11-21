import { Branch } from '../../core/models';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { dateTimeLabel, dayRange, paymentMethodLabel } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import {
  FinancialDocument,
  FinancialDocumentStatus,
  FinancialDocumentType,
  TenantTaxSettings,
} from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

type FinanceDialog = 'preview' | 'issue' | 'cancel' | 'reissue' | null;

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule, RouterLink, ...DATA_TABLE],
  selector: 'app-finance-page',
  styleUrls: ['./finance.page.scss', '../../workspace.scss'],
  templateUrl: './finance.page.html',
})
export class FinancePage implements OnInit {
  /** Sort + paging for the document table. */
  protected readonly documentView = new TableView<FinancialDocument>({
    number: (document) => document.documentNumber,
    type: (document) => this.typeLabel(document.documentType),
    issuedAt: (document) => document.issuedAt,
    branch: (document) => this.branchName(document.sale.branchId),
    buyer: (document) => document.buyerName,
    order: (document) => document.sale.saleNumber,
    total: (document) => document.sale.total,
    status: (document) => document.status,
  });
  protected documents: FinancialDocument[] = [];
  protected settings: TenantTaxSettings | null = null;
  protected fromDate = '';
  protected toDate = '';
  protected searchText = '';
  protected typeFilter: FinancialDocumentType | null = null;
  protected statusFilter: FinancialDocumentStatus | null = null;
  protected selectedDocument: FinancialDocument | null = null;
  protected dialog: FinanceDialog = null;
  protected reason = '';
  protected issueForm = {
    documentType: 'TaxInvoice' as 'TaxInvoice' | 'ReceiptTaxInvoice',
    buyerType: 'Individual' as 'Individual' | 'Juristic',
    buyerName: '',
    buyerTaxId: '',
    buyerAddress: '',
    buyerBranchCode: '00000',
  };
  protected reissueForm = {
    buyerType: 'Individual' as 'Individual' | 'Juristic',
    buyerName: '',
    buyerTaxId: '',
    buyerAddress: '',
    buyerBranchCode: '',
  };
  protected readonly typeOptions: { value: FinancialDocumentType | null; label: string }[] = [
    { value: null, label: 'ทุกประเภท' },
    { value: 'Receipt', label: 'ใบเสร็จรับเงิน' },
    { value: 'TaxInvoice', label: 'ใบกำกับภาษี' },
    { value: 'ReceiptTaxInvoice', label: 'ใบเสร็จรับเงิน/ใบกำกับภาษี' },
  ];
  protected readonly statusOptions: { value: FinancialDocumentStatus | null; label: string }[] = [
    { value: null, label: 'ทุกสถานะ' },
    { value: 'Issued', label: 'ออกเอกสารแล้ว' },
    { value: 'Cancelled', label: 'ยกเลิกแล้ว' },
  ];
  protected readonly issueTypeOptions = [
    { value: 'TaxInvoice' as const, label: 'ใบกำกับภาษี' },
    { value: 'ReceiptTaxInvoice' as const, label: 'ใบเสร็จรับเงิน/ใบกำกับภาษี' },
  ];
  protected readonly buyerTypeOptions = [
    { value: 'Individual' as const, label: 'บุคคลธรรมดา' },
    { value: 'Juristic' as const, label: 'นิติบุคคล' },
  ];
  protected readonly paymentMethodLabel = paymentMethodLabel;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly destroyRef: DestroyRef,
  ) {}

  ngOnInit(): void {
    this.fromDate = this.store.selectedDate;
    this.toDate = this.store.selectedDate;
    void this.loadDocuments(true);
    this.store.branchChanged.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.branchFilter = '';
        void this.loadDocuments();
      });
  }

  protected get issuedCount(): number {
    return this.documents.filter((document) => document.status === 'Issued').length;
  }

  protected get receiptCount(): number {
    return this.documents.filter((document) => document.documentType === 'Receipt').length;
  }

  protected get taxInvoiceCount(): number {
    return this.documents.filter((document) =>
      document.documentType === 'TaxInvoice' || document.documentType === 'ReceiptTaxInvoice',
    ).length;
  }

  protected get cancelledCount(): number {
    return this.documents.filter((document) => document.status === 'Cancelled').length;
  }

  protected async loadDocuments(loadSettings = false): Promise<void> {
    await this.store.run(async () => {
      if (loadSettings) this.settings = await this.api.taxSettings();
      this.documents = await this.requestDocuments();
    });
  }

  protected async applyFilters(): Promise<void> {
    if (!this.fromDate || !this.toDate) return;
    if (this.fromDate > this.toDate) {
      this.store.errorMessage = 'วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด';
      return;
    }
    this.documentView.firstPage();
    await this.loadDocuments();
  }

  protected openPreview(document: FinancialDocument): void {
    this.selectedDocument = document;
    this.dialog = 'preview';
  }

  protected openIssue(document: FinancialDocument): void {
    this.selectedDocument = document;
    this.issueForm = {
      documentType: 'TaxInvoice',
      buyerType: 'Individual',
      buyerName: document.sale.customerId
        ? this.store.customerName(document.sale.customerId)
        : 'ลูกค้าทั่วไป',
      buyerTaxId: '',
      buyerAddress: '',
      buyerBranchCode: '00000',
    };
    this.dialog = 'issue';
  }

  protected openCancel(document: FinancialDocument): void {
    if (document.status !== 'Issued') return;
    this.selectedDocument = document;
    this.reason = '';
    this.dialog = 'cancel';
  }

  protected openReissue(document: FinancialDocument): void {
    if (document.status !== 'Issued') return;
    this.selectedDocument = document;
    this.reason = '';
    this.reissueForm = {
      buyerType: document.buyerType,
      buyerName: document.buyerName,
      buyerTaxId: document.buyerTaxId ?? '',
      buyerAddress: document.buyerAddress ?? '',
      buyerBranchCode: document.buyerBranchCode ?? '',
    };
    this.dialog = 'reissue';
  }

  protected closeDialog(): void {
    this.dialog = null;
    this.selectedDocument = null;
  }

  protected printDocument(): void {
    window.print();
  }

  protected async issueDocument(): Promise<void> {
    const document = this.selectedDocument;
    if (!document) return;
    await this.store.run(async () => {
      await this.api.issueFinancialDocument(document.saleId, {
        ...this.issueForm,
        buyerName: this.issueForm.buyerName.trim(),
        buyerTaxId: this.issueForm.buyerTaxId.trim(),
        buyerAddress: this.issueForm.buyerAddress.trim(),
        buyerBranchCode: this.issueForm.buyerType === 'Juristic' ? this.issueForm.buyerBranchCode : '',
      });
      this.closeDialog();
      this.documents = await this.requestDocuments();
    });
  }

  protected async cancelDocument(): Promise<void> {
    if (!this.selectedDocument) return;
    await this.store.run(async () => {
      await this.api.cancelFinancialDocument(this.selectedDocument!.id, this.reason.trim());
      this.closeDialog();
      this.documents = await this.requestDocuments();
    });
  }

  protected async reissueDocument(): Promise<void> {
    const document = this.selectedDocument;
    if (!document || document.status !== 'Issued') return;
    const reason = this.reason.trim();
    const buyerName = this.reissueForm.buyerName.trim();
    const buyerAddress = this.reissueForm.buyerAddress.trim();
    const buyerTaxId = this.reissueForm.buyerTaxId.replace(/\D/g, '');
    const buyerBranchCode = this.reissueForm.buyerBranchCode.replace(/\D/g, '');
    const isTaxDocument = document.documentType !== 'Receipt';

    if (reason.length < 3) {
      this.store.errorMessage = 'กรุณาระบุเหตุผลในการแก้ไขอย่างน้อย 3 ตัวอักษร';
      return;
    }
    if (!buyerName) {
      this.store.errorMessage = 'กรุณาระบุชื่อผู้ซื้อ';
      return;
    }
    if (isTaxDocument && !buyerAddress) {
      this.store.errorMessage = 'กรุณาระบุที่อยู่ผู้ซื้อสำหรับใบกำกับภาษี';
      return;
    }
    if (buyerTaxId && buyerTaxId.length !== 13) {
      this.store.errorMessage = 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
      return;
    }
    if (isTaxDocument && this.reissueForm.buyerType === 'Juristic' && buyerTaxId.length !== 13) {
      this.store.errorMessage = 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
      return;
    }
    if (isTaxDocument && this.reissueForm.buyerType === 'Juristic' && buyerBranchCode.length !== 5) {
      this.store.errorMessage = 'กรุณาระบุรหัสสาขา 5 หลัก';
      return;
    }

    await this.store.run(async () => {
      const replacement = await this.api.reissueFinancialDocument(document.id, {
        reason,
        buyerType: this.reissueForm.buyerType,
        buyerName,
        buyerTaxId,
        buyerAddress,
        buyerBranchCode: this.reissueForm.buyerType === 'Juristic' ? buyerBranchCode : '',
      });
      this.documents = await this.requestDocuments();
      this.selectedDocument = replacement;
      this.dialog = 'preview';
    });
  }

  protected typeLabel(type: FinancialDocumentType): string {
    return this.typeOptions.find((option) => option.value === type)?.label ?? type;
  }

  /** Shown in the issuing branch's time zone, matching the date printed on the document. */
  protected dateTimeLabel(value: string, branchId: string): string {
    return dateTimeLabel(value, this.store.timeZoneOf(branchId));
  }

  protected branchName(branchId: string): string {
    return this.store.branchName(branchId);
  }

  /**
   * A closed branch can't be picked as the working branch any more, but its bills (and their tax documents)
   * may still need voiding or issuing; this filter reaches them. '' = the working branch.
   */
  protected branchFilter = '';

  /** The working branch plus closed ones; only offered when the shop has closed branches. */
  protected get closedBranches(): Branch[] {
    return this.store.branches.filter((branch) => !branch.isActive);
  }

  private get viewBranchId(): string {
    return this.branchFilter || this.store.selectedBranchId;
  }

  protected setBranchFilter(branchId: string | null): void {
    this.branchFilter = branchId ?? '';
    void this.loadDocuments();
  }

  private requestDocuments(): Promise<FinancialDocument[]> {
    const timeZone = this.store.timeZoneOf(this.viewBranchId);
    const { from } = dayRange(this.fromDate, timeZone);
    const { to } = dayRange(this.toDate, timeZone);
    return this.api.financialDocuments(from, to, {
      branchId: this.viewBranchId || undefined,
      type: this.typeFilter ?? undefined,
      status: this.statusFilter ?? undefined,
      search: this.searchText.trim() || undefined,
    });
  }
}
