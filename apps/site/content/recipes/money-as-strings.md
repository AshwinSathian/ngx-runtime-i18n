---
title: Money as strings
description: Format payroll amounts exactly by passing decimal strings, with accounting negatives, ISO codes and the digits each tenant wants.
eyebrow: Recipes
order: 11
packages: ['@ngx-runtime-i18n/core', '@ngx-runtime-i18n/angular']
---

A JavaScript number holds about 15 significant digits. `12345678901234567.89` becomes `12345678901234568` the moment it is parsed, and `0.1 + 0.2` is `0.30000000000000004`. Keep money as a decimal string from the database to the screen and pass the string to the formatter.

## Pass the string

```json
{ "payslip": { "net": "Net pay: {amount, number, ::currency/AED .00}" } }
```

```ts
i18n.t('payslip.net', { amount: '12345678901234567.89' });
// "Net pay: AED 12,345,678,901,234,567.89"
```

A numeric string goes to `Intl.NumberFormat.prototype.format` as a string, which formats it exactly. Blank and non-numeric strings render as written, as before. `ExtractParams` types `{x, number}` arguments as `number | string`.

Exact string formatting needs an engine that implements Intl.NumberFormat v3 (part of ES2023; Node 19 and later). Older engines convert the string to a number first, which is how 3.0 behaved.

## Deductions, codes and precision

```json
{
  "deduction": "Deduction {amount, number, ::currency/AED sign-accounting unit-width-iso-code .00}",
  "rate": "Overtime {r, number, ::scale/100 .00}%"
}
```

```ts
t('deduction', { amount: '-625' }); // "Deduction (AED 625.00)"
t('rate', { r: '0.0725' }); // "Overtime 7.25%"
```

`scale/100` on a string is applied as an exponent (`"0.0725e2"`), so it stays exact too. See the skeleton table in [ICU-lite formatting](/docs/core-concepts/icu-lite) for every supported token.

## Latin or Arabic-Indic digits

Some UAE tenants want `1,250.00` in the Arabic UI, others `١٬٢٥٠٫٠٠`. Set it per language, from tenant settings:

```ts
provideRuntimeI18n({ /* ... */ numberingSystem: { ar: tenant.arabicDigits ? 'arab' : 'latn' } });
```

Set it even if you want the default: Node 24 formats `ar` with Latin digits, while older browsers use Arabic-Indic, so leaving it unset can make a server render differ from the browser. A skeleton token (`numbering-system/arab`) overrides the config for one message.

## Outside catalog keys

```html
<td>{{ row.gross | i18nMoney: 'AED' }}</td>
<td>{{ row.deduction | i18nMoney: 'AED' : { currencySign: 'accounting', currencyDisplay: 'code' } }}</td>
```

`CurrencyPipe` reads `LOCALE_ID` once at bootstrap and won't follow a language switch; `i18nMoney` does, and accepts strings.
