import {
  formatDate,
  formatIcu,
  formatMessage,
  formatNumber,
  getDirection,
  intlPluralResolver,
  resolveLang,
} from './icu';

// The jest config pins TZ to America/New_York so Dubai output can't pass by accident.
const LANGS = ['en', 'ar', 'ar-AE', 'hi', 'de'] as const;
const FSI = '⁨';
const PDI = '⁩';
// 2026-03-01 04:30 UTC = 08:30 in Dubai (UTC+4), 23:30 the day before in New York.
const PUNCH = new Date(Date.UTC(2026, 2, 1, 4, 30));

/** Oracle: the same options passed straight to Intl. Keeps tables honest across ICU versions. */
const nf = (lang: string, o: Intl.NumberFormatOptions, v: unknown) =>
  new Intl.NumberFormat(lang, o).format(v as number);
/** ICU versions differ on which no-break space they use; compare as plain spaces. */
const ws = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const df = (lang: string, o: Intl.DateTimeFormatOptions, v: Date) =>
  new Intl.DateTimeFormat(lang, o).format(v);

describe('runtime time zone', () => {
  it('is not Dubai', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).not.toBe(
      'Asia/Dubai',
    );
    expect(PUNCH.getHours()).not.toBe(8);
  });
});

describe('numbers given as strings (G5)', () => {
  it('formats a decimal string exactly, past 2^53', () => {
    const msg = '{n, number, ::.00}';
    expect(formatMessage('en', msg, { n: '12345678901234567.89' })).toBe(
      '12,345,678,901,234,567.89',
    );
    expect(formatMessage('en', msg, { n: '0.10' })).toBe('0.10');
    // As a JS number the same value has already lost its cents.
    // eslint-disable-next-line no-loss-of-precision -- the point of the test
    expect(formatMessage('en', msg, { n: 12345678901234567.89 })).toBe(
      '12,345,678,901,234,568.00',
    );
  });

  it.each(LANGS)('matches Intl for string input in %s', (lang) => {
    const o = {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      numberingSystem: 'latn',
    };
    expect(
      formatNumber('12345678901234567.89', lang, '::.00 numbering-system/latn'),
    ).toBe(nf(lang, o, '12345678901234567.89'));
    expect(formatNumber('0.10', lang, '::.00 numbering-system/latn')).toBe(
      nf(lang, o, '0.10'),
    );
  });

  it('keeps the blank, non-numeric and non-finite guards', () => {
    expect(formatNumber('', 'en')).toBe('');
    expect(formatNumber('  ', 'en')).toBe('  ');
    expect(formatNumber('abc', 'en')).toBe('abc');
    expect(formatNumber('Infinity', 'en')).toBe('Infinity');
    expect(formatNumber(NaN, 'en')).toBe('NaN');
    expect(formatNumber('-0', 'en')).toBe('0');
    expect(formatNumber(' 42 ', 'en')).toBe('42');
  });

  it('formats bigint', () => {
    expect(formatNumber(BigInt('12345678901234567890'), 'en')).toBe(
      '12,345,678,901,234,567,890',
    );
  });
});

describe('number skeletons (G6)', () => {
  const cases: Array<[string, Intl.NumberFormatOptions, unknown]> = [
    [
      '::currency/AED unit-width-iso-code',
      { style: 'currency', currency: 'AED', currencyDisplay: 'code' },
      625,
    ],
    [
      '::currency/AED unit-width-short',
      { style: 'currency', currency: 'AED', currencyDisplay: 'symbol' },
      625,
    ],
    [
      '::currency/AED unit-width-narrow',
      { style: 'currency', currency: 'AED', currencyDisplay: 'narrowSymbol' },
      625,
    ],
    [
      '::currency/AED sign-accounting .00',
      {
        style: 'currency',
        currency: 'AED',
        currencySign: 'accounting',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      },
      '-625',
    ],
    ['::.0#', { minimumFractionDigits: 1, maximumFractionDigits: 2 }, 3.14159],
    ['::group-off', { useGrouping: false }, 1234567],
    ['::numbering-system/latn', { numberingSystem: 'latn' }, 1234.5],
    ['::numbering-system/arab', { numberingSystem: 'arab' }, 1234.5],
    ['::sign-always', { signDisplay: 'always' }, 5],
    [
      '::percent .0',
      { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 },
      0.125,
    ],
    [
      '::measure-unit/duration-hour unit-width-full-name',
      { style: 'unit', unit: 'hour', unitDisplay: 'long' },
      8,
    ],
  ];
  for (const lang of LANGS) {
    it.each(cases)(`${lang}: %s`, (skeleton, opts, value) => {
      expect(
        formatMessage(lang, `{v, number, ${skeleton}}`, { v: value }),
      ).toBe(nf(lang, opts, value));
    });
  }

  it('renders a deduction in accounting format', () => {
    expect(
      ws(
        formatMessage(
          'en',
          '{d, number, ::currency/AED sign-accounting unit-width-iso-code .00}',
          { d: '-625' },
        ),
      ),
    ).toBe('(AED 625.00)');
  });

  it('applies scale/100 exactly to a decimal string', () => {
    expect(
      formatMessage('en', '{r, number, ::scale/100 .00}', { r: '0.0725' }),
    ).toBe('7.25');
    expect(formatMessage('en', '{r, number, ::scale/100}', { r: 0.5 })).toBe(
      '50',
    );
  });

  it('ignores unknown tokens and keeps 3.0 styles', () => {
    expect(formatMessage('en', '{n, number, ::bogus-token}', { n: 1234 })).toBe(
      '1,234',
    );
    expect(formatMessage('en', '{n, number, integer}', { n: 2.7 })).toBe('3');
    expect(formatMessage('en', '{n, number, percent}', { n: 0.5 })).toBe('50%');
    expect(formatMessage('en', '{p, number, ::currency/EUR}', { p: 9.5 })).toBe(
      '€9.50',
    );
  });

  it('uses the config numbering system, per language, for numbers, #, and dates', () => {
    const ns = { ar: 'arab', en: 'latn' };
    expect(
      formatMessage('ar', '{n, number}', { n: 12 }, { numberingSystem: ns }),
    ).toBe(nf('ar', { numberingSystem: 'arab' }, 12));
    expect(
      formatMessage(
        'ar-AE',
        '{n, plural, other {# أيام}}',
        { n: 12 },
        { numberingSystem: ns },
      ),
    ).toBe('١٢ أيام');
    expect(
      formatMessage('en', '{n, number}', { n: 12 }, { numberingSystem: ns }),
    ).toBe('12');
    expect(
      formatMessage(
        'ar',
        '{n, number}',
        { n: 12 },
        { numberingSystem: 'latn' },
      ),
    ).toBe('12');
    // A skeleton beats the default.
    expect(
      formatMessage(
        'ar',
        '{n, number, ::numbering-system/latn}',
        { n: 12 },
        { numberingSystem: 'arab' },
      ),
    ).toBe('12');
  });
});

describe('time zones (G3)', () => {
  it.each(LANGS)(
    'shows Dubai time in %s regardless of the runtime zone',
    (lang) => {
      const msg = '{t, date, ::Hm}';
      const out = formatMessage(
        lang,
        msg,
        { t: PUNCH },
        { timeZone: 'Asia/Dubai', numberingSystem: 'latn' },
      );
      expect(out).toBe(
        df(
          lang,
          {
            hour: 'numeric',
            minute: 'numeric',
            hourCycle: 'h23',
            timeZone: 'Asia/Dubai',
            numberingSystem: 'latn',
          },
          PUNCH,
        ),
      );
      expect(out).toContain('08');
      expect(out).toContain('30');
    },
  );

  it('applies to date and time styles', () => {
    const o = { timeZone: 'Asia/Dubai' };
    expect(formatMessage('en', '{d, date, short}', { d: PUNCH }, o)).toBe(
      '3/1/26',
    );
    expect(formatMessage('en', '{d, date, short}', { d: PUNCH })).toBe(
      '2/28/26',
    );
    expect(ws(formatMessage('en', '{d, time, short}', { d: PUNCH }, o))).toBe(
      '8:30 AM',
    );
  });

  it('does not share a formatter between two zones or two numbering systems', () => {
    const msg = '{d, time, short}';
    const dubai = formatMessage(
      'en',
      msg,
      { d: PUNCH },
      { timeZone: 'Asia/Dubai' },
    );
    const london = formatMessage(
      'en',
      msg,
      { d: PUNCH },
      { timeZone: 'Europe/London' },
    );
    const dubaiAgain = formatMessage(
      'en',
      msg,
      { d: PUNCH },
      { timeZone: 'Asia/Dubai' },
    );
    expect(ws(dubai)).toBe('8:30 AM');
    expect(ws(london)).toBe('4:30 AM');
    expect(dubaiAgain).toBe(dubai);
    const latn = formatMessage(
      'ar',
      '{n, number}',
      { n: 7 },
      { numberingSystem: 'latn' },
    );
    const arab = formatMessage(
      'ar',
      '{n, number}',
      { n: 7 },
      { numberingSystem: 'arab' },
    );
    expect(latn).toBe('7');
    expect(arab).toBe('٧');
    const code = formatMessage(
      'en',
      '{n, number, ::currency/AED unit-width-iso-code}',
      { n: 1 },
    );
    const narrow = formatMessage(
      'en',
      '{n, number, ::currency/AED unit-width-full-name}',
      { n: 1 },
    );
    expect(code).not.toBe(narrow);
  });

  it('falls back to String(value) for an invalid zone', () => {
    expect(formatDate(PUNCH, 'en', 'short', { timeZone: 'Mars/Olympus' })).toBe(
      String(PUNCH),
    );
  });
});

describe('date skeletons and calendars (G4)', () => {
  it.each(LANGS)('maps ::EEEdMMM in %s', (lang) => {
    const o = { timeZone: 'Asia/Dubai', numberingSystem: 'latn' };
    expect(formatMessage(lang, '{d, date, ::EEEdMMM}', { d: PUNCH }, o)).toBe(
      df(
        lang,
        { weekday: 'short', day: 'numeric', month: 'short', ...o },
        PUNCH,
      ),
    );
    expect(formatMessage(lang, '{d, date, ::yMMMd}', { d: PUNCH }, o)).toBe(
      df(
        lang,
        { year: 'numeric', month: 'short', day: 'numeric', ...o },
        PUNCH,
      ),
    );
  });

  it('formats a known date in the Umm al-Qura calendar', () => {
    const o = {
      timeZone: 'Asia/Dubai',
      calendar: 'islamic-umalqura',
      numberingSystem: 'latn',
    };
    // 1 March 2026 is 12 Ramadan 1447.
    expect(formatMessage('en', '{d, date, long}', { d: PUNCH }, o)).toBe(
      'Ramadan 12, 1447 AH',
    );
    const ar = formatMessage('ar-AE', '{d, date, long}', { d: PUNCH }, o);
    expect(ar).toContain('12');
    expect(ar).toContain('رمضان');
    expect(ar).toContain('1447');
  });

  it('accepts the calendar as a -u-ca- extension and per language', () => {
    expect(
      formatMessage(
        'en-u-ca-islamic-umalqura',
        '{d, date, long}',
        { d: PUNCH },
        { timeZone: 'Asia/Dubai' },
      ),
    ).toBe('Ramadan 12, 1447 AH');
    const cal = { ar: 'islamic-umalqura' };
    expect(
      formatMessage(
        'en',
        '{d, date, long}',
        { d: PUNCH },
        { timeZone: 'Asia/Dubai', calendar: cal },
      ),
    ).toBe('March 1, 2026');
  });
});

describe('plurals from Intl.PluralRules (G7)', () => {
  const ar =
    '{n, plural, zero {لا أيام} one {يوم واحد} two {يومان} few {# أيام} many {# يومًا} other {# يوم}}';
  it.each([
    [0, 'لا أيام'],
    [1, 'يوم واحد'],
    [2, 'يومان'],
    [3, '3 أيام'],
    [11, '11 يومًا'],
    [100, '100 يوم'],
  ])('Arabic %i -> %s', (n, expected) => {
    expect(formatMessage('ar', ar, { n }, { numberingSystem: 'latn' })).toBe(
      expected,
    );
  });

  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
  ])('English ordinal %i -> %s', (n, expected) => {
    expect(
      formatMessage(
        'en',
        '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
        { n },
      ),
    ).toBe(expected);
  });

  it('keeps the custom resolver hook, and tells it the plural type', () => {
    const calls: unknown[] = [];
    const resolver = (n: number, l: string, type?: string) => {
      calls.push(type);
      return 'other' as const;
    };
    formatMessage(
      'en',
      '{n, plural, one {a} other {b}} {n, selectordinal, one {c} other {d}}',
      { n: 1 },
      { pluralResolver: resolver },
    );
    expect(calls).toEqual(['cardinal', 'ordinal']);
  });

  it('falls back to one/other for an invalid locale', () => {
    expect(intlPluralResolver(1, '!!')).toBe('one');
    expect(intlPluralResolver(2, '!!')).toBe('other');
  });
});

describe('bidi isolation (G2)', () => {
  const msg = 'الموظف {code} ({name}) حوّل {amount, number, ::.00} إلى {iban}';
  const params = {
    code: 'EA-0001',
    name: 'John Smith',
    amount: '-625',
    iban: 'AE07 0331 2345 6789 0123 456',
  };

  it('wraps each interpolated value in FSI/PDI', () => {
    const out = formatMessage('ar', msg, params, {
      isolateParams: true,
      numberingSystem: 'latn',
    });
    expect(out).toBe(
      `الموظف ${FSI}EA-0001${PDI} (${FSI}John Smith${PDI}) حوّل ${FSI}${nf('ar', { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }, '-625')}${PDI} إلى ${FSI}AE07 0331 2345 6789 0123 456${PDI}`,
    );
    expect([...out].filter((c) => c === FSI)).toHaveLength(4);
    expect([...out].filter((c) => c === PDI)).toHaveLength(4);
  });

  it('is off by default', () => {
    expect(formatMessage('ar', msg, params)).not.toContain(FSI);
  });

  it('never wraps # or select keys', () => {
    const out = formatMessage(
      'en',
      '{g, select, f {She} other {They}} has {n, plural, one {# day} other {# days}} as {who}',
      { g: 'f', n: 3, who: 'Lina' },
      { isolateParams: true },
    );
    expect(out).toBe(`She has 3 days as ${FSI}Lina${PDI}`);
  });

  it('leaves a missing argument as written', () => {
    expect(formatMessage('en', 'Hi {name}', {}, { isolateParams: true })).toBe(
      'Hi {name}',
    );
  });
});

describe('missing-key context (G13)', () => {
  it('passes lang and params; one-argument handlers still work', () => {
    const seen: unknown[] = [];
    formatIcu('ar', 'nope', {}, { a: 1 }, (k, ctx) => {
      seen.push(k, ctx);
      return '';
    });
    expect(seen).toEqual(['nope', { lang: 'ar', params: { a: 1 } }]);
    expect(formatIcu('en', 'nope', {}, {}, (k) => `[${k}]`)).toBe('[nope]');
  });
});

describe('direction and language helpers', () => {
  it.each([
    ['en', 'ltr'],
    ['ar', 'rtl'],
    ['ar-AE', 'rtl'],
    ['hi', 'ltr'],
    ['de', 'ltr'],
    ['he', 'rtl'],
    ['fa', 'rtl'],
    ['ur', 'rtl'],
    ['ar_AE', 'rtl'],
  ])('%s is %s', (lang, dir) => {
    expect(getDirection(lang)).toBe(dir);
  });

  it('prefers overrides, exact then base', () => {
    expect(getDirection('ar-AE', { ar: 'ltr' })).toBe('ltr');
    expect(getDirection('ar-AE', { 'ar-AE': 'ltr', ar: 'rtl' })).toBe('ltr');
  });

  it('uses the fallback list when Intl.Locale has no text info', () => {
    const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
    const saved = Object.getOwnPropertyDescriptor(proto, 'getTextInfo');
    const savedProp = Object.getOwnPropertyDescriptor(proto, 'textInfo');
    delete proto['getTextInfo'];
    delete proto['textInfo'];
    try {
      expect(getDirection('ps')).toBe('rtl');
      expect(getDirection('yi')).toBe('rtl');
      expect(getDirection('az-Arab')).toBe('rtl');
      expect(getDirection('en')).toBe('ltr');
    } finally {
      if (saved) Object.defineProperty(proto, 'getTextInfo', saved);
      if (savedProp) Object.defineProperty(proto, 'textInfo', savedProp);
    }
  });

  it('resolveLang matches exact then base', () => {
    expect(resolveLang(['en', 'ar'], 'AR-ae')).toBe('ar');
    expect(resolveLang(['en', 'ar-AE'], 'ar-ae')).toBe('ar-AE');
    expect(resolveLang(['en'], 'en_GB')).toBe('en');
    expect(resolveLang(['en'], 'fr')).toBeNull();
    expect(resolveLang(['en'], 'en-GB', false)).toBeNull();
  });
});

describe('review regressions', () => {
  it('reads per-language options and direction overrides as own properties only', () => {
    expect(
      formatMessage(
        'constructor',
        '{n, number}',
        { n: 1 },
        { numberingSystem: { ar: 'arab' } },
      ),
    ).toBe('1');
    expect(getDirection('constructor', { ar: 'rtl' })).toBe('ltr');
    expect(getDirection('__proto__', { ar: 'rtl' })).toBe('ltr');
  });

  it('keeps a scaled bigint exact', () => {
    expect(formatNumber(BigInt('9007199254740993'), 'en', '::scale/100')).toBe(
      '900,719,925,474,099,300',
    );
  });

  it('does not let a non-finite option share a cache entry with null', () => {
    expect(
      formatNumber(1234.5678, 'en', { maximumFractionDigits: Infinity }),
    ).toBe('1234.5678');
    expect(
      formatNumber(1234.5678, 'en', {
        maximumFractionDigits: null as unknown as number,
      }),
    ).toBe('1,235');
  });
});
