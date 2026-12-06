import {
  ApplicationRef,
  makeStateKey,
  PLATFORM_ID,
  TransferState,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import type { Catalog, RuntimeI18nConfig } from '@ngx-runtime-i18n/core';
import { I18nService } from './i18n.service';
import { provideRuntimeI18n } from './provide-runtime-i18n';
import type { RuntimeI18nOptions } from './tokens';
import {
  DEFAULT_RUNTIME_I18N_STATE_KEY_PREFIX,
  getRuntimeI18nBootstrapStateKey,
} from './transfer-state-keys';

const FSI = '⁨';
const PDI = '⁩';

const catalogs: Record<string, Catalog> = {
  en: {
    hello: 'Hello {name}',
    days: '{n, plural, one {# day} other {# days}}',
    rank: '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
    punch: '{at, time, short}',
  },
  ar: {
    hello: 'مرحبا {name}',
    days: '{n, plural, zero {لا أيام} one {يوم واحد} two {يومان} few {# أيام} many {# يومًا} other {# يوم}}',
  },
};

interface Setup {
  config?: Partial<RuntimeI18nConfig>;
  options?: Partial<RuntimeI18nOptions>;
  platform?: 'browser' | 'server';
  isStable?: BehaviorSubject<boolean>;
  bootstrapLang?: string;
}

async function setup(s: Setup = {}) {
  TestBed.resetTestingModule();
  const fetchCatalog = jest.fn(async (lang: string) => {
    const c = catalogs[lang];
    if (!c) throw new Error(`404 ${lang}`);
    return c;
  });
  const cfg: RuntimeI18nConfig = {
    defaultLang: 'en',
    supported: ['en', 'ar'],
    fetchCatalog,
    ...s.config,
  };
  await TestBed.configureTestingModule({
    providers: [
      provideRuntimeI18n(cfg, {
        options: { autoDetect: false, storageKey: null, ...s.options },
      }),
      TransferState,
      ...(s.platform === 'server'
        ? [{ provide: PLATFORM_ID, useValue: 'server' }]
        : []),
    ],
  }).compileComponents();
  if (s.isStable)
    Object.defineProperty(TestBed.inject(ApplicationRef), 'isStable', {
      value: s.isStable,
    });
  if (s.bootstrapLang) {
    const key = makeStateKey<{
      lang: string;
      catalogs: Record<string, Catalog>;
    }>(getRuntimeI18nBootstrapStateKey(DEFAULT_RUNTIME_I18N_STATE_KEY_PREFIX));
    TestBed.inject(TransferState).set(key, {
      lang: s.bootstrapLang,
      catalogs: { [s.bootstrapLang]: catalogs[s.bootstrapLang] },
    });
  }
  const svc = TestBed.inject(I18nService);
  // Let startup finish (it sets the initial language once the app is stable).
  if (!s.isStable)
    for (let i = 0; i < 20 && !svc.ready(); i++)
      await new Promise((r) => setTimeout(r, 0));
  return { svc, fetchCatalog };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const html = () => document.documentElement;

beforeEach(() => {
  html().setAttribute('lang', 'xx');
  html().removeAttribute('dir');
  localStorage.clear();
});

describe('document lang and dir (G1)', () => {
  it('does not touch <html> in the browser before the app is stable, then writes lang and dir', async () => {
    const isStable = new BehaviorSubject(false);
    const { svc } = await setup({ isStable });
    expect(html().getAttribute('lang')).toBe('xx');
    isStable.next(true);
    await tick();
    expect(html().getAttribute('lang')).toBe('en');
    expect(html().getAttribute('dir')).toBe('ltr');

    await svc.setLang('ar');
    expect(svc.dir()).toBe('rtl');
    expect(html().getAttribute('lang')).toBe('ar');
    expect(html().getAttribute('dir')).toBe('rtl');
  });

  it('writes the SSR language synchronously on the server, so the rendered HTML carries it', async () => {
    await setup({
      platform: 'server',
      bootstrapLang: 'ar',
      isStable: new BehaviorSubject(false),
    });
    expect(html().getAttribute('lang')).toBe('ar');
    expect(html().getAttribute('dir')).toBe('rtl');
  });

  it('leaves <html> alone with syncDocumentLang: false', async () => {
    const { svc } = await setup({ options: { syncDocumentLang: false } });
    await tick();
    await svc.setLang('ar');
    expect(html().getAttribute('lang')).toBe('xx');
    expect(html().hasAttribute('dir')).toBe(false);
    expect(svc.dir()).toBe('rtl');
  });

  it('honours direction overrides', async () => {
    const { svc } = await setup({ config: { directions: { ar: 'ltr' } } });
    await svc.setLang('ar');
    expect(svc.dir()).toBe('ltr');
  });
});

describe('formatting through the service', () => {
  it('pluralizes Arabic without Angular locale data, and English ordinals correctly (G7)', async () => {
    const { svc } = await setup({ config: { numberingSystem: 'latn' } });
    expect(
      [1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map((n) => svc.t('rank', { n })),
    ).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
    ]);
    await svc.setLang('ar');
    expect([0, 1, 2, 3, 11, 100].map((n) => svc.t('days', { n }))).toEqual([
      'لا أيام',
      'يوم واحد',
      'يومان',
      '3 أيام',
      '11 يومًا',
      '100 يوم',
    ]);
  });

  it('isolates params from config and per call (G2)', async () => {
    const { svc } = await setup({ config: { isolateParams: true } });
    await svc.setLang('ar');
    expect(svc.t('hello', { name: 'EA-0001' })).toBe(
      `مرحبا ${FSI}EA-0001${PDI}`,
    );
    expect(svc.t('hello', { name: 'EA-0001' }, { isolateParams: false })).toBe(
      'مرحبا EA-0001',
    );
  });

  it('uses the config time zone and per-call overrides (G3)', async () => {
    const { svc } = await setup({ config: { timeZone: 'Asia/Dubai' } });
    const at = new Date(Date.UTC(2026, 2, 1, 4, 30));
    const ws = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
    expect(ws(svc.t('punch', { at }))).toBe('8:30 AM');
    expect(ws(svc.t('punch', { at }, { timeZone: 'UTC' }))).toBe('4:30 AM');
    expect(ws(svc.formatDate(at, '::Hm'))).toBe('08:30');
  });

  it('formats numbers, money and dates for the active language (G9)', async () => {
    const { svc } = await setup({
      config: { numberingSystem: { ar: 'arab' } },
    });
    expect(svc.formatNumber('1234.50', '::.00')).toBe('1,234.50');
    expect(
      svc
        .formatMoney('-625', 'AED', {
          currencySign: 'accounting',
          currencyDisplay: 'code',
        })
        .replace(/\u00a0/g, ' '),
    ).toBe('(AED 625.00)');
    await svc.setLang('ar');
    expect(svc.formatNumber(12)).toBe('١٢');
  });

  it('tells onMissingKey the language and scope (G13)', async () => {
    const onMissingKey = jest.fn((k: string) => `!${k}`);
    const { svc } = await setup({ config: { onMissingKey } });
    await svc.setLang('ar');
    expect(svc.t('nope', { a: 1 })).toBe('!nope');
    expect(onMissingKey).toHaveBeenCalledWith('nope', {
      lang: 'ar',
      scope: undefined,
      params: { a: 1 },
    });
  });
});

describe('pseudo-locales (G12)', () => {
  it('switches to en-XA and ar-XB without fetching a catalog for them', async () => {
    const { svc, fetchCatalog } = await setup({
      options: { pseudoLocales: true },
    });
    await tick();
    await svc.setLang('ar-XB');
    expect(svc.lang()).toBe('ar-XB');
    expect(svc.dir()).toBe('rtl');
    expect(html().getAttribute('dir')).toBe('rtl');
    expect(svc.t('hello', { name: 'Sam' })).toMatch(/^‮\[Ĥéļļö Sam~+\]‬$/);
    expect(fetchCatalog).not.toHaveBeenCalledWith('ar-XB', expect.anything());
    await svc.setLang('en-XA');
    expect(svc.dir()).toBe('ltr');
  });

  it('treats them as ordinary regional tags unless enabled', async () => {
    const { svc } = await setup();
    await svc.setLang('ar-XB');
    expect(svc.lang()).toBe('ar');
    expect(svc.t('hello', { name: 'x' })).toBe('مرحبا x');
  });
});

describe('catalogVersion (G11)', () => {
  const opts = { cacheMode: 'storage' as const, cacheKeyPrefix: 'acme:' };

  it('never serves a catalog stored under another version', async () => {
    localStorage.setItem(
      'acme:ar',
      JSON.stringify({ v: 'old', c: { hello: 'STALE {name}' } }),
    );
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { svc } = await setup({
      options: { ...opts, catalogVersion: 'new' },
      config: {
        fetchCatalog: async (lang: string) => {
          if (lang === 'ar') await gate;
          return catalogs[lang];
        },
      },
    });
    const switching = svc.setLang('ar');
    await tick();
    // While the network fetch is pending, the stale entry is gone and was not used.
    expect(localStorage.getItem('acme:ar')).toBeNull();
    release();
    await switching;
    expect(svc.t('hello', { name: 'x' })).toBe('مرحبا x');
    expect(JSON.parse(localStorage.getItem('acme:ar') ?? '{}')).toEqual({
      v: 'new',
      c: catalogs['ar'],
    });
  });

  it('treats a 3.0 raw entry as stale once a version is set, and serves a matching one', async () => {
    localStorage.setItem('acme:ar', JSON.stringify({ hello: 'RAW {name}' }));
    const first = await setup({ options: { ...opts, catalogVersion: 'v1' } });
    await first.svc.setLang('ar');
    expect(first.svc.t('hello', { name: 'x' })).toBe('مرحبا x');

    localStorage.setItem(
      'acme:ar',
      JSON.stringify({ v: 'v1', c: { hello: 'CACHED {name}' } }),
    );
    // Hold the background refresh so the assertion sees what storage served.
    const never = new Promise<Catalog>(() => undefined);
    const second = await setup({
      options: { ...opts, catalogVersion: 'v1' },
      config: {
        fetchCatalog: async (lang: string) =>
          lang === 'ar' ? never : catalogs[lang],
      },
    });
    await second.svc.setLang('ar');
    expect(second.svc.t('hello', { name: 'x' })).toBe('CACHED x');
  });
});

describe('review regressions (service)', () => {
  const at = new Date(Date.UTC(2026, 2, 1, 4, 30));
  const ws = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

  it('keeps the config zone and active language when a per-call option is explicitly undefined', async () => {
    const { svc } = await setup({ config: { timeZone: 'Asia/Dubai' } });
    expect(ws(svc.formatDate(at, '::Hm', { timeZone: undefined }))).toBe(
      '08:30',
    );
    await svc.setLang('ar');
    expect(svc.t('hello', { name: 'x' }, { lang: undefined })).toBe('مرحبا x');
  });

  it('lets a switch back to the current language win over one still in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { svc } = await setup({
      config: {
        fetchCatalog: async (lang: string) => {
          if (lang === 'ar') await gate;
          return catalogs[lang];
        },
      },
    });
    const toArabic = svc.setLang('ar');
    await svc.setLang('en');
    release();
    await toArabic;
    expect(svc.lang()).toBe('en');
    expect(svc.switching()).toBe(false);
  });

  it('does not write <html> from setLang() before the app is first stable', async () => {
    const isStable = new BehaviorSubject(false);
    const { svc } = await setup({ isStable });
    await svc.setLang('ar');
    expect(html().getAttribute('lang')).toBe('xx');
    isStable.next(true);
    await tick();
    // Startup then writes whatever language it settled on.
    expect(html().getAttribute('lang')).toBe(svc.lang());
  });

  it('drops a versioned entry once catalogVersion is removed, instead of serving it as a catalog', async () => {
    localStorage.setItem(
      'acme:ar',
      JSON.stringify({ v: '2', c: { hello: 'OLD {name}' } }),
    );
    const { svc } = await setup({
      options: { cacheMode: 'storage', cacheKeyPrefix: 'acme:' },
    });
    await svc.setLang('ar');
    expect(svc.t('hello', { name: 'x' })).toBe('مرحبا x');
  });
});
