import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { MassageApi } from '../../core/massage-api';
import { Branch } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

const emptyBranchForm = () => ({ name: '', address: '', timeZone: 'Asia/Bangkok' });

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-branches-page',
  styles: ':host { display: contents; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './branches.page.html',
})
export class BranchesPage implements OnInit {
  /** Sort + paging for the branch table. */
  protected readonly branchView = new TableView<Branch>({
    name: (branch) => branch.name,
    address: (branch) => branch.address,
    timeZone: (branch) => branch.timeZone,
  });
  protected branchForm = emptyBranchForm();
  protected editingBranchId = '';
  protected branchFormDialogOpen = false;
  protected branchDeleteTarget: Branch | null = null;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
  ) {}

  protected openBranchCreate(): void {
    this.store.errorMessage = '';
    this.editingBranchId = '';
    this.branchForm = emptyBranchForm();
    this.branchFormDialogOpen = true;
  }

  /** The branch ceiling may have changed since login (a renewal to a bigger or smaller plan), so re-read it. */
  ngOnInit(): void {
    void this.store.run(() => this.store.reloadPlanLimits());
  }


  protected editBranch(branch: Branch): void {
    this.editingBranchId = branch.id;
    this.branchForm = { name: branch.name, address: branch.address ?? '', timeZone: branch.timeZone };
    this.branchFormDialogOpen = true;
  }

  protected closeBranchForm(): void {
    this.branchFormDialogOpen = false;
    this.editingBranchId = '';
    this.branchForm = emptyBranchForm();
    this.store.errorMessage = '';
  }

  protected async createBranch(): Promise<void> {
    await this.store.run(async () => {
      const createdBranch = this.editingBranchId ? null : await this.api.createBranch(this.branchForm);
      if (this.editingBranchId) await this.api.updateBranch(this.editingBranchId, this.branchForm);
      this.editingBranchId = '';
      this.branchForm = emptyBranchForm();
      this.branchFormDialogOpen = false;
      await this.store.loadWorkspace();
      // Offer to switch to the branch that was just created.
      if (createdBranch) this.store.openBranchDialog(createdBranch.id);
    });
  }

  protected openBranchDeleteConfirm(branch: Branch): void {
    this.store.errorMessage = '';
    this.branchDeleteTarget = branch;
  }

  protected cancelBranchDelete(): void {
    if (!this.store.busy) this.branchDeleteTarget = null;
  }

  /**
   * A branch that ever had staff, rooms or sales can't be deleted, so closing it is how a shop gets
   * back under a smaller plan's branch limit. The API refuses the last active branch and one with open bookings.
   */
  protected async toggleBranchActive(branch: Branch): Promise<void> {
    const opening = !branch.isActive;
    if (!opening && !confirm(`ปิดใช้งานสาขา “${branch.name}”? สาขาที่ปิดจะไม่แสดงให้เลือกใช้งาน`)) return;
    await this.store.run(async () => {
      await this.api.setBranchActive(branch.id, opening);
      await this.store.loadWorkspace();
    });
  }

  protected async confirmDeleteBranch(): Promise<void> {
    const branch = this.branchDeleteTarget;
    if (!branch) return;
    const error = await this.store.run(async () => {
      await this.api.deleteBranch(branch.id);
      await this.store.loadWorkspace();
    });
    if (error === null) this.branchDeleteTarget = null;
  }
}
