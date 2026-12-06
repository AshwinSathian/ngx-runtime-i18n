---
title: ICU-lite formatting
description: What the built-in formatter supports (interpolation, plural, select, selectordinal, number/date/time, quoting) and what it deliberately leaves out.
eyebrow: Core concepts
order: 3
section: Core concepts
---

## What ICU-lite is

`@ngx-runtime-i18n/core` ships a tiny, dependency-free formatter called **ICU-lite**: interpolation, `plural`, `select`, and `selectordinal` blocks, `number`/`date`/`time` arguments formatted with the platform's `Intl` APIs, and ICU apostrophe quoting, modeled on ICU MessageFormat syntax.

```ts
import { formatIcu, type Catalog } from '@ngx-runtime-i18n/core';

const catalog: Catalog = {
  hello: { user: 'Hello, {name}!' },
  cart: { items: '{count, plural, one {1 item} other {# items}}' },
  gender: '{gender, select, male {He is a developer} female {She is a developer} other {They are a developer}}',
};

formatIcu('en', 'hello.user', catalog, { name: 'Ashwin' }); // "Hello, Ashwin!"
formatIcu('en', 'cart.items', catalog, { count: 2 }); // "2 items"
formatIcu('en', 'gender', catalog, { gender: 'male' }); // "He is a developer"
formatIcu('en', 'gender', catalog, { gender: 'nonbinary' }); // "They are a developer" (falls back to "other")
```

<content-callout data-type="warning">

ICU-lite is not a full ICU implementation. It aims to cover the common 80% of message-formatting needs with a tiny footprint.

</content-callout>

## Supported

- Basic `{param}` interpolation (tokens may include dots and hyphens for nested data).
- `plural` blocks with every CLDR category (`zero`, `one`, `two`, `few`, `many`, `other`), exact-match selectors like `=0` or `=2`, and `#` replacement for the count. Categories come from `Intl.PluralRules`, so Arabic picks the right one of its six forms in the browser and on a server, with no locale data to load.
- `select` blocks with arbitrary named options (any string value, not just `male`/`female`), falling back to `other` when the value has no matching option or the param is missing.
- `selectordinal` blocks, using ordinal rules (`1st`, `2nd`, `3rd`, `4th`, `11th`, `21st`) and the same `=n` exact match and `#` replacement as `plural`. A custom `pluralResolver` receives `'cardinal'` or `'ordinal'` as its third argument.
- Nesting `plural`, `select`, and `selectordinal` blocks inside each other, including the same keyword nested inside itself, to arbitrary depth. `#` stays bound to its nearest enclosing `plural`/`selectordinal` block even when nested inside a `select`.
- Nested placeholders inside option bodies (balanced braces are retained).
- `{n, number}` arguments, formatted with `Intl.NumberFormat` for the active language. The value may be a number, a bigint or a numeric string; a string such as `"12345678901234567.89"` is formatted exactly, so money can stay a decimal string from the database to the screen. Styles: `integer`, `percent`, and the number skeletons in the table below.
- `{d, date}` and `{d, time}` arguments, formatted with `Intl.DateTimeFormat`. The value must be a `Date` or an epoch-millisecond number; anything else, including a date string, renders as `String(value)`. Styles: `short`, `medium` (default), `long`, `full`, or a date skeleton such as `::EEEdMMM`, `::yMMMd` or `::Hm`. Dates use the configured `timeZone`, or the runtime's zone when none is set, and the configured `calendar` (`islamic-umalqura` for Hijri dates) or a `-u-ca-` extension in the language tag.
- `#` inside `plural`/`selectordinal` is formatted for the locale like `{n, number}` (`1,234` in `en`, `1.234` in `de`). As in ICU, a fractional count is rounded to three decimal places (`1.23456` renders `1.235`).
- ICU apostrophe quoting: `''` is a literal `'`; a `'` directly before `{` or `}`, or before `#` inside a `plural`/`selectordinal` block, quotes text up to the next lone `'` (`'{name}'` renders as `{name}`); any other `'` (as in `don't` or `'#42'` outside a plural) is literal.
- A missing argument is left as written (`{d, date}`), like a missing `{name}`. A value that can't be formatted (an invalid date, a non-numeric number, a malformed currency code such as `::currency/euro`, an invalid language tag) renders as `String(value)` instead of throwing. A well-formed but unassigned code such as `XYZ` is passed to `Intl`, which renders it as `XYZ 5.00`.

| Number skeleton token                                                                  | Effect                                                                                      |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `currency/AED`                                                                         | Currency style in AED                                                                       |
| `unit-width-iso-code`, `unit-width-short`, `unit-width-narrow`, `unit-width-full-name` | Currency as ISO code (`AED 5.00`), symbol, narrow symbol, or full name (`5.00 UAE dirhams`) |
| `sign-accounting`                                                                      | Negative money in parentheses: `(AED 625.00)`                                               |
| `sign-always`, `sign-never`, `sign-except-zero`                                        | Sign display                                                                                |
| `.00`, `.0#`, `.00+`, `@@#`                                                            | Fraction or significant digits                                                              |
| `precision-integer`, `group-off`, `group-min2`                                         | No fraction digits; grouping                                                                |
| `numbering-system/latn`, `numbering-system/arab`                                       | Latin or Arabic-Indic digits                                                                |
| `scale/100`                                                                            | Multiplies first (exact for decimal strings)                                                |
| `percent`, `compact-short`, `compact-long`, `scientific`, `measure-unit/duration-hour` | Percent, `1.2K`, units                                                                      |

Tokens combine: `{d, number, ::currency/AED sign-accounting unit-width-iso-code .00}`. An unknown token is ignored.

```ts
formatIcu('de', 'm', { m: 'Summe: {total, number, ::currency/EUR}' }, { total: 1234.5 }); // "Summe: 1.234,50 €"
formatIcu('en', 'm', { m: 'Due {due, date, long}' }, { due: new Date(2026, 0, 15) }); // "Due January 15, 2026"
formatIcu('en', 'm', { m: "Type '{name}' literally" }, {}); // "Type {name} literally"
```

<content-callout data-type="warning">

Apostrophe quoting changes how existing messages like `"Delete '{name}'?"` render: the quoted `{name}` is now literal text, per ICU. Write `"Delete ''{name}''?"` to keep the quotes around the interpolated value, or use typographic quotes (`‘{name}’`).

</content-callout>

## Not supported

- Number skeleton tokens outside the table above (`integer-width/*`, rounding modes), and custom formatters.
- Without a `timeZone` in the config, a server and a browser in different zones render different times and cause a hydration mismatch, so set one. Node and each browser also ship their own ICU data, and output can differ in small ways (a narrow no-break space before `PM`; Node 24 formats `ar` with Latin digits where older browsers use Arabic-Indic, which `numberingSystem` settles).
- Type-level awareness of quoting and nesting: `ExtractParams` still asks for `name` in `"'{name}'"`, and doesn't see arguments inside `plural`/`select` option bodies.
- Unmatched braces that resemble valid tokens; quote them (`'{'`) instead.

If your catalogs need the full ICU MessageFormat grammar (arbitrary skeletons, custom formatters), ICU-lite doesn't cover it.

## Keeping catalogs predictable

`key` supports dotted paths (e.g., `hello.user`) into a nested `Catalog` object, and `formatIcu` is pure and side-effect free. Keep catalogs flat-ish and predictable to avoid fragile deep paths.
