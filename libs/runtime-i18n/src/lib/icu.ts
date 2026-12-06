/**
 * ICU-style formatter with interpolation, plural, select, selectordinal,
 * number/date/time arguments (styles and skeletons), and ICU apostrophe quoting.
 * Used by the translator, the Angular service and the pipe.
 * @experimental
 */
import type {
  Catalog,
  FormatOptions,
  MissingKeyHandler,
  PluralCategory,
  PluralResolver,
} from './types';

// Tokens may include dots or hyphens so nested object keys like "user.name" are practical.
// Every argument pattern below uses the same name class, so {user.age, number} and
// {item-count, plural, ...} work like {user.name}.
const INTERPOLATION_PATTERN = /\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}/g;
const ARGUMENT_PATTERN =
  /\{([a-zA-Z_][a-zA-Z0-9_.-]*),\s*(number|date|time)\s*(?:,\s*([^{}]*?))?\s*\}/g;

// Quoted syntax characters are swapped for Unicode noncharacters while the message
// is parsed, so they can't open blocks, close blocks, or become `#`. Noncharacters are
// reserved for internal use and never appear in real catalog text or user input.
const QUOTED: Record<string, string> = { '{': '﷐', '}': '﷑', '#': '﷒' };
const UNQUOTED: Record<string, string> = { '﷐': '{', '﷑': '}', '﷒': '#' };
// Same prefix shape as the block scanner in replaceMessageBlocks.
const PLURAL_BLOCK_START =
  /\{[a-zA-Z_][a-zA-Z0-9_.-]*,\s*(?:plural|selectordinal),/y;

/** U+2068 FIRST STRONG ISOLATE / U+2069 POP DIRECTIONAL ISOLATE. */
const FSI = '⁨';
const PDI = '⁩';

/**
 * Options for {@link formatMessage}: the formatting defaults plus the plural resolver.
 * @publicApi
 */
export interface MessageFormatOptions extends FormatOptions {
  /** Plural category resolver. Defaults to {@link intlPluralResolver}. */
  pluralResolver?: PluralResolver;
  /** @internal Pseudo-localize literal text (`en-XA` accents and expands; `ar-XB` also forces RTL). */
  pseudo?: 'en-XA' | 'ar-XB';
}

/**
 * Looks `key` up in `cat` and formats it. See {@link formatMessage}.
 * `onMissingKey` receives the key and `{ lang, params }`.
 */
export function formatIcu(
  lang: string,
  key: string,
  cat: Catalog,
  params: Record<string, unknown> | null = {},
  onMissingKey?: MissingKeyHandler,
  pluralResolver?: PluralResolver,
  options?: FormatOptions,
): string {
  const raw = lookup(key, cat);
  if (raw == null) {
    return onMissingKey
      ? onMissingKey(key, { lang, params: params ?? undefined })
      : key;
  }
  return formatMessage(lang, String(raw), params, {
    ...options,
    pluralResolver,
  });
}

/**
 * Formats one ICU message string for `lang`.
 * @publicApi
 */
export function formatMessage(
  lang: string,
  message: string,
  params: Record<string, unknown> | null = {},
  options: MessageFormatOptions = {},
): string {
  const p = params ?? {};
  const fo = resolveOptions(options, lang);
  const iso = (s: string) => (fo.isolateParams ? FSI + s + PDI : s);
  let out = protectQuoted(message);

  // 1) Resolve {x, plural, ...}, {x, select, ...}, {x, selectordinal, ...} with a brace-balanced scanner.
  out = replaceMessageBlocks(
    out,
    lang,
    p,
    options.pluralResolver ?? intlPluralResolver,
    fo,
  );

  // 1b) Pseudo-localize the literal text that is left; arguments are untouched.
  if (options.pseudo)
    out = out.replace(
      /([^{}]+)|(\{[^{}]*\})/g,
      (m, text: string | undefined) => (text ? accent(text) : m),
    );

  // 2) {x, number|date|time[, style]} arguments, including ones selected out of a block.
  //    Braces in the result are protected so step 3 never treats a param value as a placeholder.
  out = out.replace(
    ARGUMENT_PATTERN,
    (m: string, arg: string, type: string, style?: string) => {
      const v = own(p, arg);
      if (v == null) return m;
      const s =
        type === 'number'
          ? formatNumber(v, lang, style ?? '', fo)
          : formatDate(v, lang, style ?? '', fo, type as 'date' | 'time');
      return iso(s).replace(/[{}]/g, (c) => QUOTED[c]);
    },
  );

  // 3) Simple {name} interpolation AFTER message block selection.
  INTERPOLATION_PATTERN.lastIndex = 0;
  out = out.replace(INTERPOLATION_PATTERN, (m: string, p1: string) => {
    const v = own(p, p1);
    return v != null ? iso(String(v)) : m;
  });

  out = out.replace(/[﷐-﷒]/g, (c) => UNQUOTED[c]);
  if (options.pseudo) {
    out = `[${out}${'~'.repeat(Math.ceil(out.length * 0.4))}]`;
    // RIGHT-TO-LEFT OVERRIDE ... POP DIRECTIONAL FORMATTING: Latin text renders mirrored.
    if (options.pseudo === 'ar-XB') out = `‮${out}‬`;
  }
  return out;
}

/** Own-property read, so `{constructor}` or `{toString, date}` can't resolve to Object.prototype. */
function own(params: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(params, key)
    ? params[key]
    : undefined;
}

/** Per-language option values (`{ ar: 'arab', en: 'latn' }`) resolved for `lang`. */
function pick(
  v: string | Record<string, string> | undefined,
  lang: string,
): string | undefined {
  if (v == null || typeof v === 'string') return v;
  // Own properties only: a request-derived lang like 'constructor' must not read Object.prototype.
  return (own(v, lang) ?? own(v, lang.split(/[-_]/)[0])) as string | undefined;
}

interface ResolvedOptions {
  timeZone?: string;
  calendar?: string;
  numberingSystem?: string;
  isolateParams?: boolean;
}

function resolveOptions(o: FormatOptions, lang: string): ResolvedOptions {
  return {
    timeZone: o.timeZone,
    calendar: pick(o.calendar, lang),
    numberingSystem: pick(o.numberingSystem, lang),
    isolateParams: o.isolateParams,
  };
}

/**
 * ICU apostrophe quoting (ApostropheMode.DOUBLE_OPTIONAL, as in ICU4J and FormatJS):
 * `''` is a literal `'`; a `'` directly before `{` or `}`, or before `#` inside a
 * plural/selectordinal block, quotes text up to the next lone `'` (or the end of the
 * message); any other `'` is literal.
 */
function protectQuoted(s: string): string {
  if (!s.includes("'")) return s;
  // One entry per open brace: is this text inside a plural/selectordinal block? Nested
  // blocks inherit it, matching how this formatter binds `#` through a nested select.
  const inPlural: boolean[] = [];
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '{') {
      PLURAL_BLOCK_START.lastIndex = i;
      inPlural.push(
        PLURAL_BLOCK_START.test(s) || (inPlural[inPlural.length - 1] ?? false),
      );
    } else if (ch === '}') {
      inPlural.pop();
    }
    if (ch !== "'") {
      out += ch;
      continue;
    }
    const next = s.charAt(i + 1);
    if (next === "'") {
      out += "'";
      i++;
      continue;
    }
    const quotes =
      next === '{' ||
      next === '}' ||
      (next === '#' && inPlural[inPlural.length - 1]);
    if (!quotes) {
      out += ch;
      continue;
    }
    for (i++; i < s.length; i++) {
      const q = s.charAt(i);
      if (q === "'") {
        if (s.charAt(i + 1) !== "'") break;
        i++;
      }
      out += QUOTED[q] ?? q;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Numbers

type NumberOpts = Intl.NumberFormatOptions & Record<string, unknown>;

const UNIT_WIDTH: Record<string, [string, string]> = {
  'unit-width-iso-code': ['code', 'short'],
  'unit-width-short': ['symbol', 'short'],
  'unit-width-narrow': ['narrowSymbol', 'narrow'],
  'unit-width-full-name': ['name', 'long'],
};
const SIGN: Record<string, [string?, string?]> = {
  'sign-auto': ['auto'],
  'sign-always': ['always'],
  'sign-never': ['never'],
  'sign-except-zero': ['exceptZero'],
  'sign-negative': ['negative'],
  'sign-accounting': [undefined, 'accounting'],
  'sign-accounting-always': ['always', 'accounting'],
  'sign-accounting-except-zero': ['exceptZero', 'accounting'],
  'sign-accounting-negative': ['negative', 'accounting'],
};

/**
 * ICU number styles (`integer`, `percent`) and skeletons (`::currency/AED sign-accounting .00`).
 * Unknown skeleton tokens are ignored, the way an unknown style always has been.
 */
function parseNumberStyle(style: string): { opts: NumberOpts; scale: number } {
  const opts: NumberOpts = {};
  let scale = 1;
  if (style === 'integer') return { opts: { maximumFractionDigits: 0 }, scale };
  if (style === 'percent') return { opts: { style: 'percent' }, scale };
  if (!style.startsWith('::')) return { opts, scale };
  for (const tok of style.slice(2).trim().split(/\s+/)) {
    const [stem, arg] = [tok.split('/')[0], tok.slice(tok.indexOf('/') + 1)];
    let m: RegExpExecArray | null;
    if (stem === 'currency' && arg)
      Object.assign(opts, { style: 'currency', currency: arg });
    else if (stem === 'measure-unit' && arg)
      Object.assign(opts, {
        style: 'unit',
        unit: arg.slice(arg.indexOf('-') + 1),
      });
    else if (tok === 'percent' || tok === '%') opts.style = 'percent';
    else if (stem === 'scale' && arg) scale = Number(arg) || 1;
    else if (stem === 'numbering-system' && arg) opts.numberingSystem = arg;
    else if (UNIT_WIDTH[tok])
      Object.assign(opts, {
        currencyDisplay: UNIT_WIDTH[tok][0],
        unitDisplay: UNIT_WIDTH[tok][1],
      });
    else if (SIGN[tok]) {
      const [display, currencySign] = SIGN[tok];
      if (display) opts.signDisplay = display as never;
      if (currencySign) opts.currencySign = currencySign as never;
    } else if (tok === 'group-off' || tok === ',_') opts.useGrouping = false;
    else if (tok === 'group-min2' || tok === ',?')
      opts.useGrouping = 'min2' as never;
    else if (tok === 'group-always' || tok === 'group-on-aligned')
      opts.useGrouping = 'always' as never;
    else if (tok === 'compact-short' || tok === 'K')
      Object.assign(opts, { notation: 'compact', compactDisplay: 'short' });
    else if (tok === 'compact-long' || tok === 'KK')
      Object.assign(opts, { notation: 'compact', compactDisplay: 'long' });
    else if (tok === 'scientific' || tok === 'engineering') opts.notation = tok;
    else if (tok === 'precision-integer')
      Object.assign(opts, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
    else if ((m = /^\.(0*)(#*)([+*]?)$/.exec(tok))) {
      // .00 = exactly two, .0# = one or two, .00+ = at least two.
      Object.assign(opts, {
        minimumFractionDigits: m[1].length,
        maximumFractionDigits: m[3] ? 20 : m[1].length + m[2].length,
      });
    } else if ((m = /^(@+)(#*)([+*]?)$/.exec(tok))) {
      Object.assign(opts, {
        minimumSignificantDigits: m[1].length,
        maximumSignificantDigits: m[3] ? 21 : m[1].length + m[2].length,
      });
    }
  }
  return { opts, scale };
}

/**
 * A finite number, or a numeric string kept as a string so `Intl.NumberFormat`
 * formats it exactly (money from a database stays exact past 2^53 and keeps `0.10`).
 */
function toNumeric(
  value: unknown,
  scale: number,
): number | string | bigint | null {
  if (typeof value === 'bigint') {
    if (scale === 1) return value;
    // Same exponent trick as strings below, so minor units stay exact.
    const k = Math.log10(scale);
    return Number.isInteger(k) ? `${value}e${k}` : Number(value) * scale;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const n = value * scale;
    // Intl renders -0 (e.g. Math.round(-0.3)) as "-0"; String(-0) is "0".
    return n === 0 ? 0 : n;
  }
  // Number('') and Number('  ') are 0; treat blank strings as unformattable instead.
  const s = String(value).trim();
  const n = Number(s || NaN);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return 0;
  if (scale === 1) return s;
  // scale/100 on "1.5" -> "1.5e2", which Intl still parses exactly.
  const k = Math.log10(scale);
  return Number.isInteger(k) && !/[eExX]/.test(s) ? `${s}e${k}` : n * scale;
}

/**
 * Formats a number, a bigint or a numeric string with `Intl.NumberFormat`.
 * `style` is an ICU style or skeleton (`'::currency/AED sign-accounting'`) or
 * `Intl.NumberFormatOptions`. A value that can't be formatted comes back as `String(value)`.
 * @publicApi
 */
export function formatNumber(
  value: unknown,
  lang: string,
  style: string | Intl.NumberFormatOptions = '',
  defaults: FormatOptions = {},
): string {
  const { opts, scale } =
    typeof style === 'string'
      ? parseNumberStyle(style)
      : { opts: { ...style } as NumberOpts, scale: 1 };
  const v = toNumeric(value, scale);
  if (v == null) return String(value);
  const ns = pick(defaults.numberingSystem, lang);
  if (ns && !opts.numberingSystem) opts.numberingSystem = ns;
  const f = cachedFormat(
    'n',
    lang,
    opts,
    () => new Intl.NumberFormat(normalizeLang(lang), opts),
  );
  // Strings are exact in engines that implement Intl.NumberFormat v3 (ES2023); older
  // engines coerce them to Number, which is what 3.0 always did.
  return f ? f.format(v as number) : String(value);
}

// ---------------------------------------------------------------------------
// Dates

const DATE_STYLES = ['short', 'medium', 'long', 'full'];

/** Maps an ICU date skeleton (`EEEdMMM`, `yMMMd`, `Hm`) to `Intl.DateTimeFormatOptions`. */
function parseDateSkeleton(skeleton: string): Intl.DateTimeFormatOptions {
  const o: Record<string, unknown> = {};
  for (const [run, ch] of skeleton.matchAll(/([a-zA-Z])\1*/g)) {
    const n = run.length;
    const text = n === 4 ? 'long' : n === 5 ? 'narrow' : 'short';
    const num = n === 2 ? '2-digit' : 'numeric';
    switch (ch) {
      case 'G':
        o['era'] = text;
        break;
      case 'y':
      case 'Y':
      case 'u':
      case 'U':
        o['year'] = n === 2 ? '2-digit' : 'numeric';
        break;
      case 'M':
      case 'L':
        o['month'] = n >= 3 ? text : num;
        break;
      case 'd':
        o['day'] = num;
        break;
      case 'E':
        o['weekday'] = text;
        break;
      case 'c':
      case 'e':
        if (n >= 3) o['weekday'] = text;
        break;
      case 'h':
        o['hour'] = num;
        o['hourCycle'] = 'h12';
        break;
      case 'K':
        o['hour'] = num;
        o['hourCycle'] = 'h11';
        break;
      case 'H':
        o['hour'] = num;
        o['hourCycle'] = 'h23';
        break;
      case 'k':
        o['hour'] = num;
        o['hourCycle'] = 'h24';
        break;
      case 'j':
      case 'J':
      case 'C':
        o['hour'] = num;
        break;
      case 'm':
        o['minute'] = num;
        break;
      case 's':
        o['second'] = num;
        break;
      case 'S':
        o['fractionalSecondDigits'] = Math.min(n, 3);
        break;
      case 'z':
        o['timeZoneName'] = n === 4 ? 'long' : 'short';
        break;
      case 'O':
        o['timeZoneName'] = n === 4 ? 'longOffset' : 'shortOffset';
        break;
      case 'v':
        o['timeZoneName'] = n === 4 ? 'longGeneric' : 'shortGeneric';
        break;
    }
  }
  return o as Intl.DateTimeFormatOptions;
}

/**
 * Formats a `Date` or epoch milliseconds with `Intl.DateTimeFormat`.
 * `style` is `short|medium|long|full`, an ICU skeleton (`'::yMMMd'`), or
 * `Intl.DateTimeFormatOptions`. `defaults` supplies the time zone, calendar and
 * numbering system. A value that can't be formatted comes back as `String(value)`.
 * @publicApi
 */
export function formatDate(
  value: unknown,
  lang: string,
  style: string | Intl.DateTimeFormatOptions = '',
  defaults: FormatOptions = {},
  type: 'date' | 'time' = 'date',
): string {
  // Only a Date or epoch milliseconds: `new Date(true)` is 1970, and a date-only string
  // is parsed as UTC midnight, which shows as the previous day west of Greenwich.
  const d =
    value instanceof Date
      ? value
      : typeof value === 'number'
        ? new Date(value)
        : null;
  if (!d || Number.isNaN(d.getTime())) return String(value);
  let opts: Intl.DateTimeFormatOptions;
  if (typeof style !== 'string') opts = { ...style };
  else if (style.startsWith('::'))
    opts = parseDateSkeleton(style.slice(2).trim());
  else {
    const s = (
      DATE_STYLES.includes(style) ? style : 'medium'
    ) as Intl.DateTimeFormatOptions['dateStyle'];
    opts = type === 'date' ? { dateStyle: s } : { timeStyle: s };
  }
  const extra = opts as Record<string, unknown>;
  if (defaults.timeZone && !opts.timeZone) opts.timeZone = defaults.timeZone;
  const calendar = pick(defaults.calendar, lang);
  if (calendar && !extra['calendar']) extra['calendar'] = calendar;
  const ns = pick(defaults.numberingSystem, lang);
  if (ns && !extra['numberingSystem']) extra['numberingSystem'] = ns;
  const f = cachedFormat(
    'd',
    lang,
    opts,
    () => new Intl.DateTimeFormat(normalizeLang(lang), opts),
  );
  return f ? f.format(d) : String(value);
}

// ---------------------------------------------------------------------------
// Plurals

/**
 * The default {@link PluralResolver}: CLDR rules from `Intl.PluralRules`, cardinal for
 * `plural` and ordinal for `selectordinal`. Works in any runtime, with no locale data to load.
 * An invalid locale falls back to one/other.
 * @publicApi
 */
export function intlPluralResolver(
  count: number,
  locale: string,
  type: 'cardinal' | 'ordinal' = 'cardinal',
): PluralCategory {
  const rules = cachedFormat(
    'p',
    locale,
    { type },
    () => new Intl.PluralRules(normalizeLang(locale), { type }),
  );
  return rules
    ? (rules.select(count) as PluralCategory)
    : Math.abs(count) === 1
      ? 'one'
      : 'other';
}

// ---------------------------------------------------------------------------
// Formatter cache

// Keys are kind x language x the full options object the formatter was built with, so
// two messages with different time zones, calendars, numbering systems, currency
// displays or precisions can never share a formatter. formatIcu is public and a server
// could pass a request-derived `lang` (a raw Accept-Language value), so the cache is
// capped instead of growing per request. Clearing everything is crude but rare, and refills fast.
const MAX_FORMATTERS = 256;
type Formatter = Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules;
const formatters = new Map<string, Formatter | null>();

/** Builds formatters once per (kind, lang, options); `null` caches an invalid locale/option. */
function cachedFormat<F extends Formatter>(
  kind: string,
  lang: string,
  opts: object,
  create: () => F,
): F | null {
  // JSON turns NaN and ±Infinity into null; tag them so they can't share a key with null.
  const key = `${kind}|${lang}|${JSON.stringify(opts, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? `#${v}` : v))}`;
  if (!formatters.has(key)) {
    let f: F | null = null;
    try {
      f = create();
    } catch {
      /* RangeError: invalid locale, currency, time zone or calendar */
    }
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(key, f);
  }
  return formatters.get(key) as F | null;
}

/** Intl rejects POSIX-style `en_US`; accept it as `en-US`. */
function normalizeLang(lang: string): string {
  return lang.replace(/_/g, '-');
}

// ---------------------------------------------------------------------------
// Direction and language resolution

// Used only where Intl.Locale has no text info (Firefox before 2024, older Node).
const RTL_LANGS = new Set([
  'ar',
  'fa',
  'he',
  'iw',
  'ur',
  'ps',
  'dv',
  'ku',
  'yi',
  'ckb',
  'sd',
  'ug',
  'syr',
]);
const RTL_SCRIPT = /[-_](Arab|Hebr|Thaa|Syrc|Nkoo|Adlm|Rohg)(?:$|[-_])/i;
const LTR_SCRIPT = /[-_](Latn|Cyrl)(?:$|[-_])/i;

/**
 * Text direction for a language tag: `overrides` first (exact tag, then base language),
 * then `Intl.Locale` text info, then a built-in list of RTL languages.
 * @publicApi
 */
export function getDirection(
  lang: string,
  overrides?: Record<string, 'ltr' | 'rtl'>,
): 'ltr' | 'rtl' {
  const base = lang.toLowerCase().split(/[-_]/)[0];
  const o = overrides
    ? ((own(overrides, lang) ?? own(overrides, base)) as
        | 'ltr'
        | 'rtl'
        | undefined)
    : undefined;
  if (o) return o;
  try {
    const loc = new Intl.Locale(normalizeLang(lang)) as Intl.Locale & {
      getTextInfo?: () => { direction?: string };
      textInfo?: { direction?: string };
    };
    const info =
      typeof loc.getTextInfo === 'function' ? loc.getTextInfo() : loc.textInfo;
    if (info?.direction === 'rtl' || info?.direction === 'ltr')
      return info.direction;
  } catch {
    /* invalid tag: use the list */
  }
  if (RTL_SCRIPT.test(lang)) return 'rtl';
  if (LTR_SCRIPT.test(lang)) return 'ltr';
  return RTL_LANGS.has(base) ? 'rtl' : 'ltr';
}

/**
 * Resolves `candidate` to an entry of `supported`: the exact tag (case-insensitive),
 * else its base language when `allowBase` is true (`en-GB` -> `en`). `null` if neither.
 * @publicApi
 */
export function resolveLang(
  supported: readonly string[],
  candidate: string,
  allowBase = true,
): string | null {
  if (!candidate) return null;
  const lc = candidate.toLowerCase().replace(/_/g, '-');
  const exact = supported.find((s) => s.toLowerCase() === lc);
  if (exact) return exact;
  if (!allowBase) return null;
  const base = lc.split('-')[0];
  return supported.find((s) => s.toLowerCase() === base) ?? null;
}

// ---------------------------------------------------------------------------
// Pseudo-localization

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = Array.from(
  'àƀçðéƒĝĥîĵķļɱñöþǫŕšţûṽŵẋýžÀƁÇÐÉƑĜĤÎĴĶĻṀÑÖÞǪŔŠŢÛṼŴẊÝŽ',
);

function accent(s: string): string {
  return s.replace(/[a-zA-Z]/g, (c) => ACCENTED[PLAIN.indexOf(c)]);
}

// ---------------------------------------------------------------------------
// Lookup and blocks

/** Dot-path own-property lookup. @internal */
export function lookup(path: string, obj: unknown): unknown {
  return path
    .split('.')
    .reduce(
      (o: unknown, k: string) =>
        o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)
          ? (o as Record<string, unknown>)[k]
          : undefined,
      obj,
    );
}

/**
 * Replace all `{arg, plural|select|selectordinal, ...}` blocks in `s` using a brace-balanced scan.
 */
function replaceMessageBlocks(
  s: string,
  lang: string,
  params: Record<string, unknown>,
  pluralResolver: PluralResolver,
  fo: ResolvedOptions,
): string {
  let i = 0;
  let out = '';
  const recurse = (body: string) =>
    replaceMessageBlocks(body, lang, params, pluralResolver, fo);

  while (i < s.length) {
    const start = s.indexOf('{', i);
    if (start === -1) {
      out += s.slice(i);
      break;
    }
    out += s.slice(i, start);

    // Try to match the prefix "{arg, plural|select|selectordinal,"
    const prefixMatch =
      /\{([a-zA-Z_][a-zA-Z0-9_.-]*),\s*(plural|select|selectordinal),\s*/y;
    prefixMatch.lastIndex = start;
    const m = prefixMatch.exec(s);
    if (!m) {
      // Not a message block; copy '{' and continue scanning after it.
      out += '{';
      i = start + 1;
      continue;
    }

    const arg = m[1];
    const keyword = m[2] as 'plural' | 'select' | 'selectordinal';
    let j = prefixMatch.lastIndex; // position after the matched prefix

    // Find the matching closing '}' for the whole block with nesting.
    let depth = 1;
    while (j < s.length && depth > 0) {
      const ch = s.charAt(j++);
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }

    if (depth !== 0) {
      // Unbalanced; fall back to literal copy of the unmatched segment.
      out += s.slice(start, j);
      i = j;
      continue;
    }

    // Body is the contents between prefix end and the final '}'.
    const body = s.slice(prefixMatch.lastIndex, j - 1);
    const { offset, map: options } = parsePluralBody(body);

    if (keyword === 'plural' || keyword === 'selectordinal') {
      const n = Number(own(params, arg) ?? 0);
      if (Number.isFinite(n)) {
        const exact = options[`=${n}`];
        if (exact != null) {
          out += replaceHash(recurse(exact), n - offset, lang, fo);
          i = j;
          continue;
        }

        const shifted = n - offset;
        const category = pluralResolver(
          shifted,
          lang,
          keyword === 'plural' ? 'cardinal' : 'ordinal',
        );
        const match = options[category] ?? options['other'] ?? '';
        out += replaceHash(recurse(match), shifted, lang, fo);
      } else {
        out += replaceHash(recurse(options['other'] ?? ''), 0, lang, fo);
      }
    } else {
      // select: look up param value directly, then resolve any nested keyword blocks
      const val = String(own(params, arg) ?? 'other');
      out += recurse(options[val] ?? options['other'] ?? '');
    }

    i = j;
  }

  return out;
}

/**
 * `#` is the plural count, formatted for the locale like `{n, number}` (1,234 / 1.234).
 * It is part of the translated sentence, so it is never bidi-isolated.
 */
function replaceHash(
  s: string,
  n: number,
  lang: string,
  fo: ResolvedOptions,
): string {
  return s.includes('#') ? s.replace(/#/g, formatNumber(n, lang, '', fo)) : s;
}

/**
 * Parse a simple ICU plural/select clause body: e.g. `one {A} other {B} =0 {C}`.
 * Supports balanced brace bodies, nested forms, and a leading `offset:N` token.
 * The returned map has no prototype, so a selector value matching an
 * `Object.prototype` member name (e.g. "constructor") can never resolve to an
 * inherited function instead of `undefined`.
 */
function parsePluralBody(body: string): {
  offset: number;
  map: Record<string, string>;
} {
  const map: Record<string, string> = Object.create(null);
  const offsetMatch = /^\s*offset:\s*(\d+)\s*/.exec(body);
  const offset = offsetMatch ? Number(offsetMatch[1]) : 0;
  let i = offsetMatch ? offsetMatch[0].length : 0;

  while (i < body.length) {
    // Skip whitespace between selectors.
    while (i < body.length && /\s/.test(body.charAt(i))) i++;
    if (i >= body.length) break;

    const keyStart = i;
    while (i < body.length && !/[\s{]/.test(body.charAt(i))) i++;
    if (keyStart === i) break;
    const key = body.slice(keyStart, i);

    // Skip whitespace before the opening brace.
    while (i < body.length && /\s/.test(body.charAt(i))) i++;
    if (body.charAt(i) !== '{') break;
    i++; // Consume '{'

    const valueStart = i;
    let depth = 1;
    // Consume until the matching closing brace; supports nested braces for placeholders.
    while (i < body.length && depth > 0) {
      const ch = body.charAt(i++);
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth !== 0) {
      // Unbalanced braces (malformed plural); bail out to avoid infinite loops.
      break;
    }

    map[key] = body.slice(valueStart, i - 1);
  }

  return { offset, map };
}
