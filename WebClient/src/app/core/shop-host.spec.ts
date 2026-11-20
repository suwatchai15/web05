import { mainSiteUrl, shopSlugPattern, shopUrl, takeHandoffCode } from './shop-host';

describe('shop-host', () => {
  it('builds shop and main-site addresses that keep the scheme and port', () => {
    expect(shopUrl('localhost', 'baan-sabai', { protocol: 'http:', port: '4200' })).toBe('http://baan-sabai.localhost:4200/');
    expect(shopUrl('massageflow.co.th', 'baan-sabai', { protocol: 'https:', port: '' })).toBe('https://baan-sabai.massageflow.co.th/');
    expect(mainSiteUrl('massageflow.co.th', { protocol: 'https:', port: '' })).toBe('https://massageflow.co.th/');
  });

  it('accepts only DNS-safe shop codes', () => {
    expect(shopSlugPattern.test('baan-sabai')).toBe(true);
    expect(shopSlugPattern.test('Baan')).toBe(false);
    expect(shopSlugPattern.test('a.b')).toBe(false);
    expect(shopSlugPattern.test('-shop')).toBe(false);
  });

  it('takes the handoff code and removes it from the address bar', () => {
    const replaceState = vi.fn();
    const win = {
      location: { hash: '#handoff=abc_123-x', pathname: '/', search: '' },
      history: { state: null, replaceState },
    } as unknown as Window;

    expect(takeHandoffCode(win)).toBe('abc_123-x');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
  });

  it('leaves the address alone when there is no handoff code', () => {
    const replaceState = vi.fn();
    const win = { location: { hash: '', pathname: '/', search: '' }, history: { state: null, replaceState } } as unknown as Window;

    expect(takeHandoffCode(win)).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});
