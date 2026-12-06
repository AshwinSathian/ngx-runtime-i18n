---
title: '@ngx-runtime-i18n/core'
description: The framework-agnostic ICU-lite formatter and shared types the Angular wrapper builds on.
eyebrow: Packages
order: 1
section: Packages
---

## Install

```bash
npm i @ngx-runtime-i18n/core
```

`@ngx-runtime-i18n/core` has no dependencies and no Angular requirement. Use it directly in any TypeScript project, including a Node server, or get it through `@ngx-runtime-i18n/angular`.

## Quick start

```ts
import { formatIcu, type Catalog } from '@ngx-runtime-i18n/core';

const catalog: Catalog = {
  hello: { user: 'Hello, {name}!' },
  cart: { items: '{count, plural, one {1 item} other {# items}}' },
};

formatIcu('en', 'hello.user', catalog, { name: 'Ashwin' }); // "Hello, Ashwin!"
formatIcu('en', 'cart.items', catalog, { count: 2 }); // "2 items"
```

`key` supports dotted paths into the catalog (`hello.user`), and `formatIcu` is pure — it reads the catalog and params you pass and returns a string, with no side effects.

## `formatIcu(lang, key, catalog, params?, onMissingKey?, pluralResolver?, options?)`

| Parameter         | Type                                | Description                                                       |
| ----------------- | ----------------------------------- | ----------------------------------------------------------------- |
| `lang`            | `string`                            | Current language. Used for plural rule selection.                 |
| `key`             | `string`                            | Dotted path into the catalog, e.g. `hello.user`.                  |
| `catalog`         | `Catalog`                           | A nested object of strings and objects.                           |
| `params?`         | `Record<string, unknown>`           | Interpolation values for `{param}` tokens.                        |
| `onMissingKey?`   | `(key, { lang, params }) => string` | Value for a missing key. Defaults to returning the key unchanged. |
| `pluralResolver?` | `PluralResolver`                    | Defaults to `Intl.PluralRules`.                                   |
| `options?`        | `FormatOptions`                     | `timeZone`, `calendar`, `numberingSystem`, `isolateParams`.       |

## `createTranslator(config)`

The lookup the Angular service uses, without Angular. Use it on a server (NestJS emails, payslip PDFs) with the same catalogs as the UI, so both render the same text.

```ts
import { createTranslator } from '@ngx-runtime-i18n/core';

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

`t(key, params?, langOrOptions?)` tries the requested language, then `fallbacks`, then `defaultLang`. Options can override `timeZone`, `calendar`, `numberingSystem` and `isolateParams` per call. `catalogs` may be a plain object or a `Map`, which is read live.

## Other helpers

| Export                                            | Use                                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `formatMessage(lang, message, params?, options?)` | Format an ICU string that isn't in a catalog.                                                             |
| `formatNumber(value, lang, style?, defaults?)`    | `style` is a skeleton (`'::currency/AED .00'`) or `Intl.NumberFormatOptions`. Numeric strings stay exact. |
| `formatDate(value, lang, style?, defaults?)`      | `style` is `short`…`full`, a skeleton (`'::yMMMd'`) or `Intl.DateTimeFormatOptions`.                      |
| `mergeCatalogs(base, ...overlays)`                | Deep merge, later wins, inputs untouched. Throws on `__proto__`, `constructor` and `prototype` keys.      |
| `getDirection(lang, overrides?)`                  | `'rtl'` or `'ltr'`, from `Intl.Locale` text info with a fallback list.                                    |
| `resolveLang(supported, candidate)`               | `ar-AE` → `ar` when only `ar` is supported; `null` when nothing matches.                                  |
| `intlPluralResolver`                              | The default plural resolver (`Intl.PluralRules`).                                                         |

## Types

- **`Catalog`** — `Record<string, unknown>`, a nested object mapping keys to translation strings or further nested objects.
- **`RuntimeI18nConfig`** — the config shape shared with `@ngx-runtime-i18n/angular`, kept in `core` so both packages agree on it without a circular dependency.

## Catalog structure

```json
{
  "hello": { "user": "Hello, {name}!" },
  "cart": { "items": "{count, plural, one {1 item} other {# items}}" }
}
```

Keep one catalog file per language (`en.json`, `hi.json`, `de.json`, ...).

<content-callout data-type="tip">

For what ICU-lite's `{param}` interpolation, `plural`, `select`, and `selectordinal` blocks, `number`/`date`/`time` arguments, and apostrophe quoting support — and where they stop short of full ICU MessageFormat — see [ICU-lite formatting](/docs/core-concepts/icu-lite).

</content-callout>

## Pitfalls and notes

- ICU-lite is not a full ICU implementation. It covers common interpolation, plural, select, selectordinal, and number/date/time cases with a small footprint, not the full ICU MessageFormat grammar.
- For Angular binding, signals, or SSR support, use `@ngx-runtime-i18n/angular` — `core` stays deliberately framework-agnostic.
- Keep catalogs flat and predictable. Deep nested paths are supported but get harder to maintain as they grow.
