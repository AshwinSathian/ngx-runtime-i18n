# @ngx-runtime-i18n

[![npm version](https://img.shields.io/npm/v/@ngx-runtime-i18n/angular.svg)](https://www.npmjs.com/package/@ngx-runtime-i18n/angular)
[![CI](https://github.com/AshwinSathian/ngx-runtime-i18n/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AshwinSathian/ngx-runtime-i18n/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Signals-first runtime i18n for Angular 16+: SSR-safe, hydration-friendly, ICU-lite, and configurable fallback chains.

---

## Website

The marketing/docs site for this package family lives at [`apps/site`](apps/site) (an Nx Angular application with static prerendering), deployed to Cloudflare Pages at [https://i18n.ashwinsathian.com](https://i18n.ashwinsathian.com). See [`apps/site/README.md`](apps/site/README.md) for local dev, build, and test commands.

---

## Features

- `provideRuntimeI18n()` installs `I18nService`, `I18nPipe`, and the optional `I18nCompatService` (RxJS bridge)
- Deterministic SSR → CSR via TransferState snapshots (see `apps/demo-ssr`)
- Per-key fallback chains: active lang → custom `fallbacks[]` → `defaultLang`
- Catalog caching modes: `none`, `memory`, or `storage` (localStorage revalidation)
- DX helpers: `lang()` signal plus `getCurrentLang()`, `getLoadedLangs()`, and `hasKey()`
- Hydration-safe: no DOM mutations before Angular stability
- Right-to-left support: `<html lang dir>` kept in sync (server-rendered too), a `dir()` signal, and a CDK `Directionality` that follows the language (`@ngx-runtime-i18n/angular/cdk`)
- Payroll-grade formatting: money as exact decimal strings, ICU number and date skeletons, accounting negatives, `timeZone`, Hijri and other calendars, Latin or Arabic-Indic digits
- Plurals from `Intl.PluralRules`, so all six Arabic forms work with no locale data to load
- `createTranslator()` in core: the same lookup and formatting on a Node server (emails, PDFs) as in the UI
- `i18nNumber`, `i18nMoney` and `i18nDate` pipes that follow a runtime language switch
- Tenant overlays (`mergeCatalogs`), versioned storage caching, missing-key reports with context, and `en-XA`/`ar-XB` pseudo-locales for QA

---

## Install

```bash
npm i @ngx-runtime-i18n/angular @ngx-runtime-i18n/core
```

---

## Usage

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideRuntimeI18n } from '@ngx-runtime-i18n/angular';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRuntimeI18n(
      {
        defaultLang: 'en',
        supported: ['en', 'hi', 'de'],
        fallbacks: ['de'],
        fetchCatalog: (lang, signal) =>
          fetch(`/i18n/${lang}.json`, { signal }).then((r) => {
            if (!r.ok) throw new Error(`Failed to load catalog: ${lang}`);
            return r.json();
          }),
        onMissingKey: (key) => key,
      },
      {
        localeLoaders: {
          en: () => import('@angular/common/locales/global/en'),
          hi: () => import('@angular/common/locales/global/hi'),
          de: () => import('@angular/common/locales/global/de'),
        },
        options: {
          autoDetect: true,
          storageKey: '@ngx-runtime-i18n:lang',
          cacheMode: 'storage',
          cacheKeyPrefix: '@ngx-runtime-i18n:catalog:',
          preferNavigatorBase: true,
        },
      },
    ),
  ],
};
```

```html
<!-- Template -->
<h1>{{ 'hello.user' | i18n:{ name: username } }}</h1>
<p>{{ 'cart.items' | i18n:{ count: items().length } }}</p>
<small>Fallback → {{ 'legacy.title' | i18n }}</small>
```

```ts
// Component
import { Component, effect, inject, signal } from '@angular/core';
import { I18nPipe, I18nService } from '@ngx-runtime-i18n/angular';

@Component({
  standalone: true,
  imports: [I18nPipe],
  template: `
    <button (click)="switch('de')">Deutsch</button>
    <div>{{ i18n.t('hello.user', { name: 'Ashwin' }) }}</div>
  `,
})
export class ToolbarComponent {
  i18n = inject(I18nService);
  loaded = signal<string[]>([]);

  constructor() {
    effect(() => {
      this.i18n.lang(); // subscribe to the signal
      this.loaded.set(this.i18n.getLoadedLangs());
    });
  }

  async switch(lang: string) {
    if (this.i18n.ready()) await this.i18n.setLang(lang);
  }
}
```

Need RxJS? Inject `I18nCompatService` for `lang$`, `ready$`, and `t()` without signals.

---

## DX helpers

`I18nService` exposes synchronous utilities for tooling and debugging:

- `getCurrentLang()`: snapshot of the active language without reading the signal
- `getLoadedLangs()`: list of catalogs currently cached in memory
- `hasKey(key, lang = current)`: determine if a key exists before rendering

Pair these with Angular `effect()`/`computed()` to display diagnostics in dev tools:

```ts
const lang = this.i18n.getCurrentLang();
const loaded = this.i18n.getLoadedLangs();
const missingLegacy = !this.i18n.hasKey('legacy.title');
```

---

## Fallback chains & catalog caching

- Configure `RuntimeI18nConfig.fallbacks?: string[]`. Lookup order is active language, then each fallback in order, then `defaultLang`. Missing keys then flow to `onMissingKey`.
- `RuntimeI18nOptions.cacheMode` controls persistence:
  - `none`: keep only the active fallback chain in memory
  - `memory` _(default)_: cache every loaded language for the session
  - `storage`: hydrate catalogs from `localStorage`, then refresh them in the background (`cacheKeyPrefix` controls storage keys)
- Server environments never touch `localStorage`; hydration stays deterministic when you seed TransferState.

---

## SSR example

The repo ships with `apps/demo-ssr`, a full Express + Angular SSR demo. For each request, the server picks a language from `?lang`, a `lang` cookie or `Accept-Language`, reads the catalogs and passes them to `handle()` as the request context. `provideRuntimeI18nSsr()` seeds TransferState from that, and the browser hydrates in the same language. Run it locally:

```bash
nx serve demo-ssr                              # dev server, http://localhost:4200
nx build demo-ssr && node dist/apps/demo-ssr/server/server.mjs   # production build, http://localhost:4000
```

---

## Demos

```bash
nx serve demo        # CSR demo with caching + fallbacks
nx serve demo-ssr    # SSR + hydration demo
```

Catalog JSON lives under `apps/demo*/public/i18n/<lang>.json`.

---

## Packages

| Package                                                                  | Description                                                                        | npm                                                                     |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [`@ngx-runtime-i18n/core`](libs/runtime-i18n/README.md)                  | Framework-agnostic ICU-lite formatter and `createTranslator()` for servers.        | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/core)       |
| [`@ngx-runtime-i18n/angular`](libs/runtime-i18n-angular/README.md)       | Angular wrapper (signals, SSR-safe service, pipes, CDK `Directionality`).          | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/angular)    |
| [`@ngx-runtime-i18n/primeng`](libs/runtime-i18n-primeng/README.md)       | Optional PrimeNG adapter that mirrors runtime language changes.                    | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/primeng)    |
| [`@ngx-runtime-i18n/material`](libs/runtime-i18n-material/README.md)     | Optional Angular Material adapter (paginator, sort, stepper, datepicker labels).   | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/material)   |
| [`@ngx-runtime-i18n/schematics`](libs/runtime-i18n-schematics/README.md) | `ng add` schematic that scaffolds `provideRuntimeI18n()` into an existing project. | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/schematics) |
| [`@ngx-runtime-i18n/cli`](tools/cli/README.md)                           | CLI for extracting translation keys from source and validating catalogs.           | [Published](https://www.npmjs.com/package/@ngx-runtime-i18n/cli)        |

---

## Docs

- [Angular package README](libs/runtime-i18n-angular/README.md)
- [Core package README](libs/runtime-i18n/README.md)
- [PrimeNG adapter README](libs/runtime-i18n-primeng/README.md)
- [Material adapter README](libs/runtime-i18n-material/README.md)
- [Schematics README](libs/runtime-i18n-schematics/README.md)
- [CLI README](tools/cli/README.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

---

## License

MIT © Ashwin Sathian
