import { TestBed } from '@angular/core/testing';
import { Pager } from './pager';

describe('Pager', () => {
  function render(inputs: { page: number; pageSize: number; totalCount: number }) {
    const fixture = TestBed.createComponent(Pager);
    fixture.componentRef.setInput('page', inputs.page);
    fixture.componentRef.setInput('pageSize', inputs.pageSize);
    fixture.componentRef.setInput('totalCount', inputs.totalCount);
    fixture.detectChanges();
    return fixture;
  }

  it('summarizes the visible range and marks the current page', () => {
    const element = render({ page: 2, pageSize: 10, totalCount: 35 }).nativeElement as HTMLElement;
    expect(element.textContent).toContain('แสดง 11–20 จาก 35 รายการ');
    expect(element.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
  });

  it('renders nothing when there are no rows', () => {
    const element = render({ page: 1, pageSize: 10, totalCount: 0 }).nativeElement as HTMLElement;
    expect(element.querySelector('.pager')).toBeNull();
  });

  it('hides the page buttons when everything fits on one page', () => {
    const element = render({ page: 1, pageSize: 10, totalCount: 8 }).nativeElement as HTMLElement;
    expect(element.textContent).toContain('แสดง 1–8 จาก 8 รายการ');
    expect(element.querySelector('.pager-nav')).toBeNull();
  });

  it('emits page and page-size changes', () => {
    const fixture = render({ page: 1, pageSize: 10, totalCount: 35 });
    const pages: number[] = [];
    const sizes: number[] = [];
    fixture.componentInstance.pageChange.subscribe((page) => pages.push(page));
    fixture.componentInstance.pageSizeChange.subscribe((size) => sizes.push(size));
    const element = fixture.nativeElement as HTMLElement;

    (element.querySelector('[aria-label="หน้าถัดไป"]') as HTMLButtonElement).click();
    (element.querySelector('[aria-label="หน้า 4"]') as HTMLButtonElement).click();
    const select = element.querySelector('select') as HTMLSelectElement;
    select.value = '25';
    select.dispatchEvent(new Event('change'));

    expect(pages).toEqual([2, 4]);
    expect(sizes).toEqual([25]);
  });
});
