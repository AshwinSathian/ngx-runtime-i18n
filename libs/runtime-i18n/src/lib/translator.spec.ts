/**
 * @jest-environment node
 */
// Runs in plain Node with no DOM and no Angular import: this is how a NestJS
// server renders payslips and emails from the same catalogs as the UI.
import { createTranslator } from './translator';
import { mergeCatalogs } from './merge-catalogs';

const FSI = '⁨';
const PDI = '⁩';

const en = {
  payslip: {
    title: 'Payslip for {name}',
    days: '{n, plural, one {# day} other {# days}}',
    net: 'Net pay: {amount, number, ::currency/AED .00}',
    deduction:
      'Deduction {amount, number, ::currency/AED sign-accounting unit-width-iso-code .00}',
    punch: 'Clocked in at {at, time, short}',
  },
  onlyEnglish: 'English only',
};
const ar = {
  payslip: {
    title: 'كشف راتب {name}',
    days: '{n, plural, zero {لا أيام} one {يوم واحد} two {يومان} few {# أيام} many {# يومًا} other {# يوم}}',
    net: 'صافي الراتب: {amount, number, ::currency/AED .00}',
  },
};

describe('createTranslator (Node, no Angular)', () => {
  it('has no DOM', () => {
    expect(typeof document).toBe('undefined');
  });

  const i18n = createTranslator({
    catalogs: { en, ar },
    defaultLang: 'en',
    supported: ['en', 'ar'],
    timeZone: 'Asia/Dubai',
    numberingSystem: 'latn',
  });

  it('renders Arabic with six plural categories', () => {
    expect(
      [0, 1, 2, 3, 11, 100].map((n) => i18n.t('payslip.days', { n }, 'ar')),
    ).toEqual([
      'لا أيام',
      'يوم واحد',
      'يومان',
      '3 أيام',
      '11 يومًا',
      '100 يوم',
    ]);
    expect(i18n.t('payslip.title', { name: 'Lina' }, 'ar')).toBe(
      'كشف راتب Lina',
    );
  });

  it('falls back to defaultLang per key, and resolves regional tags', () => {
    expect(i18n.t('onlyEnglish', {}, 'ar')).toBe('English only');
    expect(i18n.t('payslip.title', { name: 'Lina' }, 'ar-AE')).toBe(
      'كشف راتب Lina',
    );
    expect(i18n.fallbackChain('ar-AE')).toEqual(['ar', 'en']);
  });

  it('formats money strings exactly and times in the configured zone', () => {
    expect(
      i18n
        .t('payslip.net', { amount: '12345678901234567.89' })
        .replace(/[\u00a0\u202f]/g, ' '),
    ).toBe('Net pay: AED 12,345,678,901,234,567.89');
    const punch = new Date(Date.UTC(2026, 2, 1, 4, 30));
    expect(
      i18n.t('payslip.punch', { at: punch }).replace(/[\u00a0\u202f]/g, ' '),
    ).toBe('Clocked in at 8:30 AM');
  });

  it('takes per-call overrides', () => {
    const punch = new Date(Date.UTC(2026, 2, 1, 4, 30));
    const out = i18n.t('payslip.punch', { at: punch }, { timeZone: 'UTC' });
    expect(out.replace(/[\u00a0\u202f]/g, ' ')).toBe('Clocked in at 4:30 AM');
    expect(
      i18n.t(
        'payslip.title',
        { name: 'EA-0001' },
        { lang: 'ar', isolateParams: true },
      ),
    ).toBe(`كشف راتب ${FSI}EA-0001${PDI}`);
  });

  it('searches scopes first, most recent first, and reports missing keys with context', () => {
    const seen: unknown[] = [];
    const t = createTranslator({
      catalogs: { en: { a: 'base' } },
      defaultLang: 'en',
      onMissingKey: (k, ctx) => {
        seen.push([k, ctx]);
        return `?${k}`;
      },
    });
    const scopes = [
      { name: 'payroll', catalogs: { en: { a: 'payroll' } } },
      {
        name: 'admin',
        catalogs: new Map([['en', { a: 'admin', b: 'admin-b' }]]),
      },
    ];
    expect(t.t('a', {}, { scopes })).toBe('payroll');
    expect(t.t('b', {}, { scopes })).toBe('admin-b');
    expect(t.t('a')).toBe('base');
    expect(t.t('zzz', { x: 1 }, { lang: 'ar', scopes })).toBe('?zzz');
    expect(seen).toEqual([
      ['zzz', { lang: 'ar', scope: 'payroll', params: { x: 1 } }],
    ]);
  });

  it('reads a Map live', () => {
    const catalogs = new Map<string, Record<string, unknown>>();
    const t = createTranslator({ catalogs, defaultLang: 'en' });
    expect(t.t('k')).toBe('k');
    catalogs.set('en', { k: 'v' });
    expect(t.t('k')).toBe('v');
    expect(t.has('k')).toBe(true);
  });

  it('reports direction', () => {
    expect(i18n.dir('ar')).toBe('rtl');
    expect(i18n.dir('en')).toBe('ltr');
    expect(
      createTranslator({
        catalogs: {},
        defaultLang: 'en',
        directions: { ar: 'ltr' },
      }).dir('ar-AE'),
    ).toBe('ltr');
  });
});

describe('pseudo-locales (G12)', () => {
  const t = createTranslator({
    catalogs: {
      en: { hi: 'Hello {name}, {n, plural, one {# day} other {# days}}' },
    },
    defaultLang: 'en',
    supported: ['en'],
    pseudoLocales: true,
  });

  it('accents and lengthens en-XA from the default catalog, keeping values', () => {
    const out = t.t('hi', { name: 'Sam', n: 2 }, 'en-XA');
    expect(out.startsWith('[Ĥéļļö Sam, 2 ðàýš')).toBe(true);
    expect(out.endsWith(']')).toBe(true);
    const plain = 'Hello Sam, 2 days';
    expect(out.length).toBeGreaterThanOrEqual(
      Math.ceil(plain.length * 1.4) + 2,
    );
  });

  it('forces ar-XB right to left', () => {
    const out = t.t('hi', { name: 'Sam', n: 1 }, 'ar-XB');
    expect(out.startsWith('‮[')).toBe(true);
    expect(out.endsWith(']‬') || out.endsWith('~]‬')).toBe(true);
    expect(t.dir('ar-XB')).toBe('rtl');
    expect(t.dir('en-XA')).toBe('ltr');
    expect(t.isPseudo('EN-xa')).toBe(true);
  });

  it('is off unless enabled', () => {
    const off = createTranslator({
      catalogs: { en: { hi: 'Hello' } },
      defaultLang: 'en',
    });
    expect(off.isPseudo('en-XA')).toBe(false);
    expect(off.t('hi', {}, 'en-XA')).toBe('Hello');
  });
});

describe('mergeCatalogs (G10)', () => {
  it('deep merges, later wins, without mutating inputs', () => {
    const base = {
      nav: { employee: 'Employee', payroll: 'Payroll' },
      app: 'HR',
    };
    const tenant = { nav: { employee: 'Staff' } };
    const brand = { app: 'Acme HR' };
    const snapshot = JSON.stringify([base, tenant, brand]);
    expect(mergeCatalogs(base, tenant, null, brand)).toEqual({
      nav: { employee: 'Staff', payroll: 'Payroll' },
      app: 'Acme HR',
    });
    expect(JSON.stringify([base, tenant, brand])).toBe(snapshot);
  });

  it.each(['__proto__', 'constructor', 'prototype'])(
    'rejects %s anywhere',
    (key) => {
      const evil = JSON.parse(`{"nav": {"${key}": {"polluted": true}}}`);
      expect(() => mergeCatalogs({}, evil)).toThrow(TypeError);
      expect(() => mergeCatalogs(JSON.parse(`{"${key}": {}}`))).toThrow(
        TypeError,
      );
      expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    },
  );
});

describe('review regressions (translator)', () => {
  it('does not treat Object.prototype names as pseudo-locales', () => {
    const t = createTranslator({
      catalogs: {},
      defaultLang: 'en',
      pseudoLocales: true,
    });
    expect(t.isPseudo('constructor')).toBe(false);
    expect(t.isPseudo('__proto__')).toBe(false);
  });
});
