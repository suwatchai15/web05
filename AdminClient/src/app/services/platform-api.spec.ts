import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PlatformApi } from './platform-api';

describe('PlatformApi', () => {
  let api: PlatformApi;
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [PlatformApi, provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(PlatformApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('authenticates as platform admin and creates a tenant with a bearer token', async () => {
    const login = api.login('platform-admin', 'a-strong-password');
    const loginRequest = http.expectOne('/api/platform/auth/login');
    expect(loginRequest.request.body).toEqual({ username: 'platform-admin', password: 'a-strong-password' });
    loginRequest.flush({ accessToken: 'platform-token' });
    await login;
    expect(api.hasSession).toBe(true);

    const create = api.createTenant({
      name: 'บ้านสบาย',
      slug: 'baan-sabai',
      ownerEmail: 'owner@example.com',
      ownerPassword: 'very-strong-owner-password',
      planId: 'plan-id',
      startsAt: '2026-11-17T17:00:00.000Z',
      endsAt: null,
    });
    const createRequest = http.expectOne('/api/platform/tenants');
    expect(createRequest.request.headers.get('Authorization')).toBe('Bearer platform-token');
    expect(createRequest.request.body.slug).toBe('baan-sabai');
    expect(createRequest.request.body.planId).toBe('plan-id');
    createRequest.flush({ id: 'tenant-id', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true });
    await create;
  });

  it('creates plans and assigns a plan to a tenant with platform authorization', async () => {
    const login = api.login('platform-admin', 'a-strong-password');
    http.expectOne('/api/platform/auth/login').flush({ accessToken: 'platform-token' });
    await login;

    const createPlan = api.createPlan({
      code: 'GROWTH',
      name: 'Growth',
      description: 'For growing shops',
      price: 999, billingCycleMonths: 1, maxBranches: 3, maxUsers: 10, maxBillsPerDay: null,
      isActive: true,
    });
    const planRequest = http.expectOne('/api/platform/plans');
    expect(planRequest.request.method).toBe('POST');
    expect(planRequest.request.headers.get('Authorization')).toBe('Bearer platform-token');
    planRequest.flush({
      id: 'plan-id',
      code: 'GROWTH',
      name: 'Growth',
      description: 'For growing shops',
      price: 999, billingCycleMonths: 1, maxBranches: 3, maxUsers: 10, maxBillsPerDay: null,
      isActive: true,
    });
    await createPlan;

    const assign = api.assignSubscription('tenant-id', {
      planId: 'plan-id',
      startsAt: '2026-11-13T00:00:00Z',
      endsAt: null,
      status: 'Active',
    });
    const assignRequest = http.expectOne('/api/platform/tenants/tenant-id/subscription');
    expect(assignRequest.request.method).toBe('PUT');
    expect(assignRequest.request.body.planId).toBe('plan-id');
    expect(assignRequest.request.headers.get('Authorization')).toBe('Bearer platform-token');
    assignRequest.flush({
      tenantId: 'tenant-id',
      planId: 'plan-id',
      planCode: 'GROWTH',
      planName: 'Growth',
      price: 999, billingCycleMonths: 1, maxBranches: 3, maxUsers: 10, maxBillsPerDay: null,
      startsAt: '2026-11-13T00:00:00Z',
      endsAt: null,
      status: 'Active',
    });
    await assign;
  });
});
