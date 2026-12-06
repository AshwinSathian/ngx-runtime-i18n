# HRMS Arabic / Payroll Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the gaps a review found when using `@ngx-runtime-i18n` 3.0.0 as the i18n layer of an English/Arabic HRMS (Angular client, NestJS server, payroll money, attendance times, payslip PDFs, tenant wording overrides).

**Architecture:** Formatting and lookup move into core so the server and the browser share one implementation. `createTranslator()` in core owns the fallback chain, scope precedence, missing-key reporting and formatting options; `I18nService` becomes a signal wrapper around it. Everything that touches the document (`lang`/`dir`) or Angular CDK stays in `@ngx-runtime-i18n/angular`, the CDK part in a secondary entry point.

**Tech Stack:** TypeScript, Angular 22.2 (signals, SSR with `AngularNodeAppEngine`), `@angular/cdk/bidi`, Jest + `jest-preset-angular`, Playwright, ng-packagr, Nx 23.

## Decisions

The brief listed four questions to ask before implementing. The owner then asked for each decision to be made on the recommended option after an adversarial review. Each entry gives the decision and the strongest argument against it.

1. **G7 ships in a minor (3.1.0), with the `pluralResolver` hook as the opt-out.**
   - For: `Intl.PluralRules` gives the same cardinal result as the old fallback for English (`one` only at ±1), and for every other language moves output to what the catalog's ICU already asks for. `selectordinal` used the cardinal resolver in both core (`icu.ts:222`) and Angular (`cldr-plural-resolver.ts:23`), so `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}` rendered `2th` and `3th`. That is a bug fix.
   - Against: a catalog whose author wrote around the bug (for example `other {#.}` only) gets the same output, so nothing visible breaks; a catalog that relied on Arabic collapsing to one/other renders the `zero`/`two`/`few`/`many` branches it already contains. Anyone who wants the old behaviour passes `pluralResolver: (n) => Math.abs(n) === 1 ? 'one' : 'other'`. A major for a bug fix would also force `material`/`primeng`/`schematics` through another lockstep bump with no code change.
   - `PluralResolver` gains an optional third argument, `type: 'cardinal' | 'ordinal'`. Existing two-argument resolvers keep compiling.
2. **G2 is opt-in (`isolateParams: false` by default), set per config and per call.**
   - Against "on for RTL": FSI/PDI are invisible code points. Turning them on by default changes string output for current Arabic users, breaks `toBe()` assertions, and many PDF libraries (pdfkit, pdfmake with default fonts) draw them as missing-glyph boxes, which is exactly where the HRMS renders payslips. An RTL-only mode would also miss the mirror case, an Arabic name inside an English sentence.
   - The docs recommend `isolateParams: true` for the browser UI, and the demo turns it on.
3. **G1 uses `@angular/cdk` as an optional peer of a new secondary entry point, `@ngx-runtime-i18n/angular/cdk`.**
   - Against: a recipe costs nothing to maintain. But every Material and CDK overlay reads `Directionality` once, and the provider is about 30 lines that every RTL consumer would otherwise copy. The secondary entry is a separate FESM file, so the main entry does not import CDK. The peer range is `>=16 <23`; only CDK 22.2 is tested (see "Not verified").
4. **Versions:** `core` 3.1.0 and `angular` 3.1.0 (angular needs `core ^3.1.0`). `material`, `primeng`, `schematics` and `cli` have no code changes and stay where they are, following the 2.2.0 practice of not bumping a package for nothing. Their peer ranges (`^2 || ^3`) already accept 3.1.0, and `ng add` installs `^3.0.0`, which resolves to 3.1.0.

Smaller decisions made the same way:

- **Document `lang`/`dir` sync is on by default** (`syncDocumentLang: true` option, opt-out). Against: it overwrites an app's own `<html lang="en-GB">` with the active tag. For: an app that writes it itself writes the same value, and the default fixes WCAG 3.1.1 for everyone else. Listed under "Upgrading".
- **Per-message overrides are per call**, as an options object after the params: `t(key, params, { timeZone, isolate, calendar, numberingSystem, lang })`. ICU has no syntax for a time zone or calendar, and inventing tokens (`::ca/islamic`) would fail translation-tool validators. A Hijri date beside a Gregorian one is two calls, or `i18nDate` with `calendar`.
- **Unknown number skeleton tokens are ignored**, as the existing formatter ignores bad styles instead of throwing.
- **`scale/N` on a decimal string** is applied with an exponent suffix (`"1.5"` with `scale/100` becomes `"1.5e2"`), which `Intl.NumberFormat` parses exactly. Non-power-of-ten scales fall back to `Number`.
- **Formatter cache key** is `kind|lang|JSON.stringify(options)`. The options object is what builds the formatter, so two different option sets cannot share one.
- **`catalogVersion`** wraps stored catalogs as `{ v, c }`. A stored entry whose `v` differs is deleted and treated as a miss. Without `catalogVersion`, storage keeps the 3.0 raw format.
- **Pseudo-locales** use the tags Android and Chromium use: `en-XA` (accented, about 40% longer, bracketed) and `ar-XB` (RTL, text wrapped in RLO/PDF). Enabled with `pseudoLocales: true`; they translate from the `defaultLang` catalog and are accepted by `setLang` without being in `supported`.

## Verification of the review (commit `b31334b`)

| Gap                      | Present                  | Evidence                                                                               | Notes                                                          |
| ------------------------ | ------------------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---- | ----- | ------------------------------------------------------------- |
| G1 lang/dir              | yes                      | no `documentElement`/`setAttribute` anywhere in `libs/`                                | `I18nService` has no `dir`                                     |
| G2 bidi isolation        | yes                      | `icu.ts:49-52` interpolates `String(v)`                                                |                                                                |
| G3 time zone             | yes                      | `icu.ts:121` builds options with only `dateStyle`/`timeStyle`                          |                                                                |
| G4 skeletons/calendar    | yes                      | `icu.ts:120` accepts only `short                                                       | medium                                                         | long | full` | `-u-ca-` in the lang tag already works through Intl, untested |
| G5 exact strings         | yes                      | `icu.ts:104` `Number(String(value))`                                                   |                                                                |
| G6 number options        | yes                      | `icu.ts:107-112` only `integer`, `percent`, `::currency/X`                             | `ExtractParams` types number args as `number` (`types.ts:136`) |
| G7 plurals               | yes, worse than reported | `icu.ts:222-224` English fallback; `cldr-plural-resolver.ts:23` needs locale data      | `selectordinal` resolved with cardinal rules in both places    |
| G8 translator in core    | yes                      | fallback chain `i18n.service.ts:521`, scopes `:221`, missing keys `:236`               |                                                                |
| G9 locale-reactive pipes | yes                      | only `I18nPipe` exists                                                                 |                                                                |
| G10 overlays             | yes                      | no merge helper in core                                                                |                                                                |
| G11 cache safety         | yes                      | storage key is `${prefix}${lang}` (`i18n.service.ts:484, 506`)                         |                                                                |
| G12 pseudo-locale        | yes                      | devtools only emits events (`devtools/i18n-devtools.ts`)                               |                                                                |
| G13 missing-key context  | yes                      | `icu.ts:28`, `types.ts:51` take the key only                                           |                                                                |
| G14 Angular 23           | not released             | `npm view @angular/core dist-tags`: latest `22.3.2`, next `22.4.0-next.0` (2026-12-07) | range stays `>=16 <23`                                         |

Extra findings: Node 24 (ICU 78) formats `ar` numbers with Latin digits by default while older browser ICU data uses Arabic-Indic, so the `numberingSystem` default (G6) is what makes output consistent across server and browsers.

## Global constraints

- `core` stays framework-free; every new core export is a named, side-effect-free function.
- New options are part of the formatter cache key (test proves two time zones and two numbering systems do not collide).
- Formatting table tests run across `en`, `ar`, `ar-AE`, `hi`, `de`.
- Core Jest runs with `TZ=America/New_York` so Dubai assertions cannot pass by accident.
- Each slice ends with the `CONTRIBUTING.md` command set (build, test, `nx test cli`, lint, format check) green.

## Slices

### Slice 1 — core formatting (G3, G4, G5, G6, G7, G13, G2)

- [ ] `PluralResolver` third arg; default `Intl.PluralRules` cardinal/ordinal resolver in core.
- [ ] `FormatOptions { timeZone, calendar, numberingSystem, isolate }` threaded into `formatIcu` (new optional 7th argument).
- [ ] String numbers formatted exactly; number skeleton parser; date skeleton parser.
- [ ] `onMissingKey(key, { lang, params })` from `formatIcu`.
- [ ] FSI/PDI around `{x}` and `{x, number|date|time}` output when `isolate` is on; never around `#`.
- [ ] `ExtractParams`: number arguments type as `number | string`.
- [ ] Exported `formatNumber`, `formatDate`, `getDirection`, `resolveLang` helpers.
- Tests: tables per language, exact code points, cache non-collision, TZ, Hijri, Arabic plurals, English ordinals.

### Slice 2 — `createTranslator` (G8, G13, G12)

- [ ] `createTranslator(config)` with fallback chain, scopes, missing-key context, pseudo-locales.
- [ ] Node-only spec (`@jest-environment node`) rendering Arabic with no Angular import.

### Slice 3 — Angular service on the translator (G1, G8, G7, G11, G12, G13)

- [ ] `I18nService.t` delegates to the translator; `t(key, params, opts)`.
- [ ] `dir` signal; `lang`/`dir` written on the document at the same point `_lang` is set (server render and after the first stable on the client).
- [ ] Default plural resolver: core's Intl resolver; `createCldrPluralResolver` returns it.
- [ ] `catalogVersion`, `pseudoLocales`, `syncDocumentLang` options.

### Slice 4 — Angular extras (G9, G1 CDK, G10)

- [ ] `I18nNumberPipe`, `I18nDatePipe`, `I18nMoneyPipe` (impure, memoised by input + lang).
- [ ] `@ngx-runtime-i18n/angular/cdk`: `provideRuntimeI18nDirectionality()`; overlay mirror test.
- [ ] `mergeCatalogs` in core (rejects `__proto__`, `constructor`, `prototype`).

### Slice 5 — demos and e2e

- [ ] `ar` catalogs in both demos with the payroll panel (isolation, Dubai time, Hijri, accounting deduction, plurals 0/1/2/3/11/100).
- [ ] Playwright: switch en → ar, assert `html[lang]`, `html[dir]`, one mirrored element, in CSR and SSR.

### Slice 6 — docs

- [ ] README + package READMEs, site docs (core, angular, icu-lite).
- [ ] Recipes: RTL with CDK, money as strings, time zones, Hijri dates, tenant overlays and cache keys, NestJS server.

### Slice 7 — release prep

- [ ] Bump core/angular to 3.1.0, CHANGELOG with "Upgrading from 3.0", `npm pack --dry-run` both, bundle size before/after.

## Not verified

- CDK below 22.2 (the provider writes `valueSignal` when present and `value` otherwise).
- Engines without string support in `Intl.NumberFormat.prototype.format` (pre-2023) coerce strings to `Number`, losing digits past 2^53. Node 18 is in `engines`; Node 18 is EOL and not tested.
