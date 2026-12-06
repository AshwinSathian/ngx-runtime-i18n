# @ngx-runtime-i18n/core

Framework‑agnostic primitives for runtime internationalisation:

- Tiny, dependency‑free **ICU‑lite** formatter (interpolation, `plural`, `select`, `selectordinal`, `number`/`date`/`time` via `Intl`, apostrophe quoting).
- Shared types used by the Angular wrapper.

This package is designed to be used directly or via `@ngx-runtime-i18n/angular`.

---

## Install

```bash
npm i @ngx-runtime-i18n/core
```

---

## Quick Start

```ts
import { formatIcu, type Catalog } from '@ngx-runtime-i18n/core';

const catalog: Catalog = {
  hello: { user: 'Hello, {name}!' },
  cart: { items: '{count, plural, one {1 item} other {# items}}' },
};

formatIcu('en', 'hello.user', catalog, { name: 'Ashwin' }); // "Hello, Ashwin!"
formatIcu('en', 'cart.items', catalog, { count: 2 }); // "2 items"
```

- `key` supports dotted paths (e.g., `hello.user`).
- `plural` supports `one`, `other`, and exact matches like `=0`, `=2`.
- The function is pure and side‑effect free.

---

## API

### `createTranslator(config)`

The lookup `I18nService` uses, with no Angular. Use it on a server with the same catalogs as the UI:

```ts
const i18n = createTranslator({
  catalogs: { en, ar },
  defaultLang: 'en',
  supported: ['en', 'ar'],
  timeZone: 'Asia/Dubai',
  numberingSystem: { ar: 'latn' },
});
i18n.t('payslip.net', { amount: '12500.00' }, 'ar');
i18n.t('payslip.net', { amount: '12500.00' }, { lang: 'ar', isolateParams: true });
i18n.dir('ar'); // 'rtl'
```

Config: `catalogs` (object or live `Map`), `defaultLang`, `fallbacks?`, `supported?`, `onMissingKey?`, `pluralResolver?`, `timeZone?`, `calendar?`, `numberingSystem?`, `isolateParams?`, `directions?`, `pseudoLocales?`. `t(key, params?, langOrOptions?)` tries the language, then `fallbacks`, then `defaultLang`.

### Helpers

- **`formatMessage(lang, message, params?, options?)`**: format an ICU string that isn't in a catalog.
- **`formatNumber(value, lang, style?, defaults?)`** / **`formatDate(value, lang, style?, defaults?)`**: `style` is an ICU style or skeleton, or `Intl` options.
- **`mergeCatalogs(base, ...overlays)`**: deep merge for tenant overlays; later wins, inputs untouched, throws on `__proto__`/`constructor`/`prototype` keys.
- **`getDirection(lang, overrides?)`**, **`resolveLang(supported, candidate)`**, **`intlPluralResolver`**.

### `formatIcu(lang, key, catalog, params?, onMissingKey?, pluralResolver?, options?)`

- **`lang: string`**: current language (for plural rules and `Intl` number/date/time formatting).
- **`key: string`**: dotted path into the catalog.
- **`catalog: Catalog`**: a nested object of strings/objects.
- **`params?: Record<string, unknown> | null`**: interpolation values (`null`/`undefined` are both treated as no params).
- **`onMissingKey?: (key, { lang, params }) => string`**: value for missing keys (defaults to returning the key). One-argument handlers still work.
- **`pluralResolver?: PluralResolver`**: resolves the CLDR plural category for `plural`/`selectordinal` blocks. Defaults to `Intl.PluralRules`, cardinal for `plural` and ordinal for `selectordinal`.
- **`options?: FormatOptions`**: `timeZone`, `calendar`, `numberingSystem` (each may be one value per language) and `isolateParams`.

### Types

- **`Catalog`**: `Record<string, unknown>` (nested object).
- **`RuntimeI18nConfig`**: shape shared with the Angular wrapper for consistency.
- **`I18nSchema`**: an empty, module-augmentable interface. Augment it in your app (see below) to unlock typed keys and params:
  ```ts
  // src/i18n.d.ts
  import type en from '../public/i18n/en.json';
  declare module '@ngx-runtime-i18n/core' {
    interface I18nSchema {
      translations: typeof en;
    }
  }
  ```
- **`TranslationKey`**: union of dot-notation key paths derived from `I18nSchema['translations']`, or `string` when no schema is augmented.
- **`TranslationParams<K>`**: the interpolation params required for key `K`, derived from parsing the catalog string for `K` at the type level. Falls back to `Record<string, unknown>` when no schema is augmented.
- **`DeepKeys<T>`** / **`ExtractParams<S>`**: the type-level machinery behind `TranslationKey`/`TranslationParams` — exported for advanced use (e.g. building your own typed helpers). `ExtractParams` balances nested braces inside `plural`/`select`/`selectordinal` clause bodies, so params are extracted correctly even when a clause contains its own `{...}` (e.g. `{count, plural, other {# items}}` still yields `{ count: number }`, not a param named after the whole clause body).
- **`ActiveCatalogType`**: the augmented catalog's shape (`I18nSchema['translations']`), or `Record<string, unknown>` when unaugmented.
- **`PluralCategory`**: `'zero' | 'one' | 'two' | 'few' | 'many' | 'other'` (CLDR TR35 categories).
- **`PluralResolver`**: `(count: number, locale: string, type?: 'cardinal' | 'ordinal') => PluralCategory` — see `pluralResolver` above.
- **`FormatOptions`**, **`MissingKeyContext`**, **`MissingKeyHandler`**, **`Translator`**, **`TranslatorConfig`**, **`TranslateOptions`**.

---

## Catalog structure

```json
{
  "hello": { "user": "Hello, {name}!" },
  "cart": { "items": "{count, plural, one {1 item} other {# items}}" }
}
```

> Keep catalogs per language (e.g., `en.json`, `hi.json`).

---

## Pitfalls & Notes

- Not a full ICU implementation; aims to cover common 80% with a tiny footprint.
- If you need Angular binding or SSR helpers, prefer `@ngx-runtime-i18n/angular`.
- Keep your catalogs flat-ish and predictable to avoid fragile deep paths.

---

## ICU-lite support

### Supported

- Basic `{param}` interpolation (tokens may include dots and hyphens for nested data).
- `plural` blocks with all six CLDR categories (from `Intl.PluralRules`), `=n` selectors, `#` replacement, and an optional leading `offset:N` (subtracted from the count for category selection and `#`, but not for `=n` exact-match comparisons, per ICU).
- `select` blocks with arbitrary named options, falling back to `other` when a value doesn't match.
- `selectordinal` blocks with ordinal rules (`1st`, `2nd`, `3rd`, `11th`, `21st`) and the same `=n` exact-match syntax as `plural`.
- Nesting `plural`, `select`, and `selectordinal` blocks inside each other, including the same keyword nested inside itself, to arbitrary depth.
- `{n, number}` arguments, formatted with `Intl.NumberFormat` for the active language. The value may be a number, bigint or numeric string; strings are formatted exactly. Styles: `integer`, `percent`, and skeletons: `currency/XXX`, `unit-width-iso-code|short|narrow|full-name`, `sign-accounting` and other `sign-*`, `.00`/`.0#`/`@@` precision, `precision-integer`, `group-off`, `numbering-system/latn|arab`, `scale/N`, `percent`, `compact-short|long`, `measure-unit/*`. Unknown tokens are ignored.
- `{d, date}` and `{d, time}` arguments, formatted with `Intl.DateTimeFormat` in the configured `timeZone` (else the runtime's zone) and `calendar`. The value must be a `Date` or an epoch-millisecond number; anything else, including a date string, renders as `String(value)`. Styles: `short`, `medium` (default), `long`, `full`, or a date skeleton such as `::EEEdMMM`, `::yMMMd`, `::Hm`.
- `isolateParams`: wraps each interpolated value (not `#`) in U+2068/U+2069 so Latin names, codes and amounts keep their order in Arabic text.
- `#` inside `plural`/`selectordinal` is formatted for the locale like `{n, number}` (`1,234` in `en`, `1.234` in `de`). As in ICU, a fractional count is rounded to three decimal places (`1.23456` renders `1.235`).
- ICU apostrophe quoting: `''` is a literal `'`; a `'` directly before `{` or `}`, or before `#` inside a `plural`/`selectordinal` block, quotes text up to the next lone `'` (`'{name}'` renders as `{name}`); any other `'` (as in `don't` or `'#42'` outside a plural) is literal.
- A missing argument is left as written (`{d, date}`), like a missing `{name}`. A value that can't be formatted (an invalid date, a non-numeric number, a malformed currency code such as `::currency/euro`, an invalid language tag) renders as `String(value)` instead of throwing. A well-formed but unassigned code such as `XYZ` is passed to `Intl`, which renders it as `XYZ 5.00`.

### Not supported

- Number skeleton tokens outside the list above, and custom formatters.
- Node and each browser ship their own ICU data, and output can differ in small ways (a narrow no-break space before `PM`; Node 24 formats `ar` with Latin digits where older browsers use Arabic-Indic). Set `numberingSystem` and `timeZone` so server and browser agree.
- Type-level awareness of quoting and nesting: `ExtractParams` still asks for `name` in `"'{name}'"`, and doesn't see arguments inside `plural`/`select` option bodies.
- Unmatched braces that resemble valid tokens; quote them (`'{'`) instead.

---

## License

MIT
