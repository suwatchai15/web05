import { TestBed } from '@angular/core/testing';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { SignupPage, signupProblem } from './signup.page';

describe('SignupPage', () => {
  let api: { trialSignup: ReturnType<typeof vi.fn>; site: ReturnType<typeof vi.fn> };
  let store: { site: { baseDomain: string; tenantSlug: null; shopName: null } };
  let page: SignupPage;

  beforeEach(() => {
    api = {
      trialSignup: vi.fn().mockResolvedValue({ businessName: 'ร้านนวด', tenantSlug: 'shop-abc123', ownerEmail: 'owner@example.com', handoffCode: 'one-time-code', trialEndsAt: null }),
      site: vi.fn(),
    };
    store = { site: { baseDomain: 'localhost', tenantSlug: null, shopName: null } };
    TestBed.configureTestingModule({
      imports: [SignupPage],
      providers: [
        { provide: MassageApi, useValue: api },
        { provide: WorkspaceStore, useValue: store },
      ],
    });
    page = TestBed.createComponent(SignupPage).componentInstance;
  });

  it('creates the account, shows the shop address, then opens it with the handoff code', async () => {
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
    const shopAddress = `${location.protocol}//shop-abc123.localhost${location.port ? `:${location.port}` : ''}/`;
    expect((page as any).created.shopUrl).toBe(shopAddress);

    const navigate = vi.fn();
    (page as any).navigate = navigate;
    (page as any).enterShop();

    expect(navigate).toHaveBeenCalledWith(`${shopAddress}#handoff=one-time-code`);
  });

  it('rejects mismatched passwords before making a signup request', async () => {
    const form = (page as any).form;
    form.password = 'first-password';
    form.confirmPassword = 'different-password';

    await (page as any).submit();

    expect(api.trialSignup).not.toHaveBeenCalled();
  });

  it('explains an incomplete form in Thai before sending it', () => {
    const valid = { businessName: 'บ้านสบาย', ownerName: 'สมชาย', email: 'owner@example.com', phoneNumber: '081 234 5678', password: 'a-long-password' };
    expect(signupProblem(valid)).toBe('');
    expect(signupProblem({ ...valid, businessName: ' ' })).toContain('ชื่อร้าน');
    expect(signupProblem({ ...valid, email: 'abc' })).toContain('อีเมล');
    expect(signupProblem({ ...valid, phoneNumber: 'call me' })).toContain('เบอร์โทร');
    expect(signupProblem({ ...valid, password: 'short' })).toContain('12');
  });
});
