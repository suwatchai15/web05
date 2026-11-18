import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { SignupPage } from './signup.page';

describe('SignupPage', () => {
  let api: { trialSignup: ReturnType<typeof vi.fn> };
  let store: { restoreSession: ReturnType<typeof vi.fn>; isAuthenticated: boolean; errorMessage: string };
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let page: SignupPage;

  beforeEach(() => {
    api = { trialSignup: vi.fn().mockResolvedValue({ businessName: 'ร้านนวด', tenantSlug: 'shop-abc123', ownerEmail: 'owner@example.com', accessToken: 't', trialEndsAt: null }) };
    store = { restoreSession: vi.fn().mockResolvedValue(undefined), isAuthenticated: true, errorMessage: '' };
    navigateByUrl = vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [SignupPage],
      providers: [
        { provide: MassageApi, useValue: api },
        { provide: WorkspaceStore, useValue: store },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });
    page = TestBed.createComponent(SignupPage).componentInstance;
  });

  it('creates the account, shows the shop code, then opens the shop app', async () => {
    const form = (page as any).form;
    Object.assign(form, {
      businessName: 'ร้านนวด',
      ownerName: 'เจ้าของร้าน',
      email: 'owner@example.com',
      phoneNumber: '0812345678',
      password: 'a-long-passphrase',
      confirmPassword: 'a-long-passphrase',
    });

    await (page as any).submit();

    expect(api.trialSignup).toHaveBeenCalledWith({
      businessName: 'ร้านนวด',
      ownerName: 'เจ้าของร้าน',
      email: 'owner@example.com',
      phoneNumber: '0812345678',
      password: 'a-long-passphrase',
    });
    expect((page as any).created.tenantSlug).toBe('shop-abc123');
    expect(store.restoreSession).not.toHaveBeenCalled();

    await (page as any).enterShop();

    expect(store.restoreSession).toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('rejects mismatched passwords before making a signup request', async () => {
    const form = (page as any).form;
    form.password = 'first-password';
    form.confirmPassword = 'different-password';

    await (page as any).submit();

    expect(api.trialSignup).not.toHaveBeenCalled();
  });
});
