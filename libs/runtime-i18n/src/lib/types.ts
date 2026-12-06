/**
 * A translation catalog is a nested object where keys are dot-addressable.
 * Example:
 * {
 *   "hello": { "user": "Hello, {name}!" },
 *   "cart": { "items": "{count, plural, one {1 item} other {# items}}" }
 * }
 * Keys may contain ICU message syntax.
 * @publicApi
 */
export type Catalog = Record<string, unknown>;

/**
 * Runtime i18n configuration shared across CSR and SSR.
 * Provide via {@link @ngx-runtime-i18n/angular!provideRuntimeI18n | provideRuntimeI18n()}.
 * @publicApi
 */
export interface RuntimeI18nConfig {
  /**
   * The language to render when no user preference is known.
   * SSR should override per request (e.g., from URL/cookie).
   */
  defaultLang: string;

  /**
   * Optional ordered list of fallback languages (per key).
   * Missing keys resolve using: active → fallbacks → defaultLang.
   */
  fallbacks?: string[];

  /**
   * The set of allowed languages. `setLang()` will guard against values not in this list.
   * Use BCP-47 tags (e.g., "en", "en-GB", "hi").
   */
  supported: string[];

  /**
   * Fetch a catalog at runtime. Must be idempotent and cancellable via AbortSignal.
   * - Runs on the client only (the server should seed catalogs via TransferState).
   * - Return a plain object (parsed JSON).
   * - `scope` is set when loading a route-scoped catalog registered via `withI18nScope()`
   *   (see `@ngx-runtime-i18n/angular`); build the scoped URL yourself, e.g.
   *   `scope ? `/i18n/${scope}/${lang}.json` : `/i18n/${lang}.json``.
   */
  fetchCatalog: (
    lang: string,
    signal?: AbortSignal,
    scope?: string,
  ) => Promise<Catalog>;

  /**
   * Missing key handler. When omitted, the key itself is returned (useful in dev).
   * Use to log or to inject a visible marker. The second argument says where the
   * key was missing (`{ lang, scope, params }`); one-argument handlers still work.
   * Never throw from here: it runs during rendering.
   */
  onMissingKey?: MissingKeyHandler;

  /**
   * IANA time zone for `date`/`time` arguments, e.g. `'Asia/Dubai'`. Without it, dates
   * render in the runtime's own zone (the browser's, or the server's `TZ`).
   */
  timeZone?: string;

  /**
   * Calendar for `date` arguments (`'gregory'`, `'islamic-umalqura'`), or one per
   * language (`{ ar: 'islamic-umalqura' }`). A `-u-ca-` extension in the language tag works too.
   */
  calendar?: string | Record<string, string>;

  /**
   * Digits for numbers and dates (`'latn'`, `'arab'`), or one per language
   * (`{ ar: 'arab' }`). ICU data differs between runtimes (Node 24 formats `ar` with
   * Latin digits, older browsers with Arabic-Indic), so set this when it matters.
   */
  numberingSystem?: string | Record<string, string>;

  /**
   * Wrap every interpolated value in U+2068/U+2069 (first strong isolate) so a Latin
   * name, an employee code or a negative amount keeps its order inside RTL text, and
   * the other way round. Plural `#` is never wrapped. Default `false`: some PDF
   * renderers draw these invisible characters as boxes.
   */
  isolateParams?: boolean;

  /** Text direction per language (exact tag or base), overriding `Intl.Locale` text info. */
  directions?: Record<string, 'ltr' | 'rtl'>;
}

/**
 * Formatting defaults that a config sets and a single call can override.
 * @publicApi
 */
export interface FormatOptions {
  /** See {@link RuntimeI18nConfig.timeZone}. */
  timeZone?: string;
  /** See {@link RuntimeI18nConfig.calendar}. */
  calendar?: string | Record<string, string>;
  /** See {@link RuntimeI18nConfig.numberingSystem}. */
  numberingSystem?: string | Record<string, string>;
  /** See {@link RuntimeI18nConfig.isolateParams}. */
  isolateParams?: boolean;
}

/**
 * Where a key was missing. `lang` is the language asked for; `scope` is the most
 * recently loaded route scope, if any.
 * @publicApi
 */
export interface MissingKeyContext {
  lang: string;
  scope?: string;
  params?: Record<string, unknown>;
}

/** @publicApi */
export type MissingKeyHandler = (
  key: string,
  context: MissingKeyContext,
) => string;

/**
 * Module-augmentation hook for typed translation keys.
 * Augment this interface in your app to enable typed t() and pipe.
 *
 * @example
 * // src/i18n.d.ts
 * import type en from '../public/i18n/en.json';
 * declare module '@ngx-runtime-i18n/core' {
 *   interface I18nSchema { translations: typeof en; }
 * }
 * @publicApi
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface, @typescript-eslint/no-empty-object-type
export interface I18nSchema {}

/** @internal */
export type ActiveCatalogType = I18nSchema extends { translations: infer T }
  ? T
  : Record<string, unknown>;

/** Depth guard for recursive type — prevents TypeScript slowdown on large catalogs. @internal */
type Prev = [never, 0, 1, 2, 3, 4, ...0[]];

/**
 * Produces dot-notation key paths for T up to Depth levels deep.
 * Depth cap prevents compile-time slowdown at 2000+ keys (i18next issue #1914).
 * @publicApi
 */
export type DeepKeys<T, Depth extends number = 4> = [Depth] extends [never]
  ? never
  : T extends Record<string, unknown>
    ? {
        [K in keyof T & string]:
          | K
          | (T[K] extends Record<string, unknown>
              ? `${K}.${DeepKeys<T[K], Prev[Depth]>}`
              : never);
      }[keyof T & string]
    : never;

/**
 * The union of valid translation keys, or `string` when no schema is provided (backward compat).
 * @publicApi
 */
export type TranslationKey = I18nSchema extends { translations: infer T }
  ? T extends Record<string, unknown>
    ? DeepKeys<T>
    : string
  : string;

/**
 * Splits `S` at the `}` that balances the block's opening `{` (already consumed
 * by the caller), so nested ICU clause braces don't truncate the match early.
 * Returns `[Token, Rest]` once `depth` closes back to 0, else `never`.
 * @internal
 */
type SplitBalanced<
  S extends string,
  Depth extends unknown[] = [],
  Token extends string = '',
> = S extends `${infer Ch}${infer Rest}`
  ? Ch extends '{'
    ? SplitBalanced<Rest, [...Depth, 0], `${Token}${Ch}`>
    : Ch extends '}'
      ? Depth extends [unknown, ...infer DepthRest]
        ? SplitBalanced<Rest, DepthRest, `${Token}${Ch}`>
        : [Token, Rest]
      : SplitBalanced<Rest, Depth, `${Token}${Ch}`>
  : never;

/** Whitespace the runtime scanner's `\s*` accepts in practice. @internal */
type Whitespace = ' ' | '\t' | '\n' | '\r';

/** Strips leading whitespace, mirroring the runtime scanner's `\s*` after each comma. @internal */
type TrimLeft<S extends string> = S extends `${Whitespace}${infer Rest}`
  ? TrimLeft<Rest>
  : S;

/** Strips trailing whitespace, mirroring the `\s*` before an argument's closing brace. @internal */
type TrimRight<S extends string> = S extends `${infer Rest}${Whitespace}`
  ? TrimRight<Rest>
  : S;

/** The ICU keyword after an argument's first comma, with any `, style` dropped. @internal */
type ArgKeyword<S extends string> = TrimRight<
  S extends `${infer Keyword},${string}` ? Keyword : S
>;

/** Param type for an ICU argument keyword; `unknown` means "not a known keyword". @internal */
type ArgType<Keyword extends string> = Keyword extends
  | 'plural'
  | 'selectordinal'
  ? number
  : Keyword extends 'number'
    ? number | string
    : Keyword extends 'select'
      ? string | number
      : Keyword extends 'date' | 'time'
        ? Date | number
        : unknown;

/**
 * Extracts interpolation param names from an ICU message string literal.
 * Works for simple {name} tokens, ICU keyword blocks {count, plural, ...}, and
 * {n, number} / {d, date} / {d, time} arguments (typed `number | string` / `Date | number`;
 * a numeric string such as a money amount is formatted exactly),
 * balancing nested braces inside plural/select clause bodies (e.g. `{# items}`)
 * instead of stopping at the first `}`, and tolerating arbitrary whitespace
 * after the comma the same way the runtime scanner's `\s*` does.
 * @publicApi
 */
export type ExtractParams<S extends string> =
  S extends `${string}{${infer AfterBrace}`
    ? SplitBalanced<AfterBrace> extends [
        infer Token extends string,
        infer Rest extends string,
      ]
      ? Token extends `${infer Arg},${infer AfterComma}`
        ? unknown extends ArgType<ArgKeyword<TrimLeft<AfterComma>>>
          ? { [K in Token]: string | number } & ExtractParams<Rest>
          : {
              [K in Arg]: ArgType<ArgKeyword<TrimLeft<AfterComma>>>;
            } & ExtractParams<Rest>
        : { [K in Token]: string | number } & ExtractParams<Rest>
      : Record<never, never>
    : Record<never, never>;

/** @internal */
type ResolveValue<T, P extends string> = P extends `${infer K}.${infer Rest}`
  ? K extends keyof T
    ? ResolveValue<T[K], Rest>
    : never
  : P extends keyof T
    ? T[P]
    : never;

/**
 * Resolves the interpolation params type for a given key K.
 * Falls back to Record<string, unknown> when no schema or when value is not a string literal.
 * @publicApi
 */
export type TranslationParams<K extends TranslationKey> = I18nSchema extends {
  translations: infer Cat;
}
  ? Cat extends Record<string, unknown>
    ? K extends string
      ? ResolveValue<Cat, K> extends string
        ? ExtractParams<ResolveValue<Cat, K>>
        : Record<string, unknown>
      : Record<string, unknown>
    : Record<string, unknown>
  : Record<string, unknown>;

/**
 * CLDR plural categories per Unicode TR35.
 * @publicApi
 */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/**
 * Resolves the CLDR plural category for a count in a given locale. `type` is
 * `'ordinal'` for `selectordinal` and `'cardinal'` for `plural`.
 * Defaults to `intlPluralResolver` (`Intl.PluralRules`).
 * @publicApi
 */
export type PluralResolver = (
  count: number,
  locale: string,
  type?: 'cardinal' | 'ordinal',
) => PluralCategory;
