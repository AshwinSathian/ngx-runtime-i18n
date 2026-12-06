---
title: Core on a NestJS server
description: Render emails and payslip PDFs on the server with the same catalogs, fallbacks and formatting as the Angular UI.
eyebrow: Recipes
order: 15
packages: ['@ngx-runtime-i18n/core']
---

`@ngx-runtime-i18n/core` has no Angular dependency. `createTranslator()` is the same lookup `I18nService` runs, so text rendered on the server matches the UI: the same fallback chain, plural rules, number and date formatting.

## A translator per process

```ts
// i18n.service.ts
import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator, resolveLang, type Catalog } from '@ngx-runtime-i18n/core';

const SUPPORTED = ['en', 'ar'];
const load = (lang: string): Catalog => JSON.parse(readFileSync(join(__dirname, 'i18n', `${lang}.json`), 'utf8'));

@Injectable()
export class I18n {
  private readonly translator = createTranslator({
    catalogs: Object.fromEntries(SUPPORTED.map((l) => [l, load(l)])),
    defaultLang: 'en',
    supported: SUPPORTED,
    timeZone: 'Asia/Dubai',
    numberingSystem: { ar: 'latn' },
    onMissingKey: (key, { lang }) => {
      console.warn(`[i18n] missing ${key} in ${lang}`);
      return key;
    },
  });

  t(key: string, params: Record<string, unknown>, lang: string): string {
    return this.translator.t(key, params, resolveLang(SUPPORTED, lang) ?? 'en');
  }

  dir(lang: string) {
    return this.translator.dir(lang);
  }
}
```

Copy the catalogs into the server build from the same source the Angular app serves, so the two can't drift.

## Emails

Pick the language from the employee's profile, not the request:

```ts
const lang = employee.preferredLang;
const html = `<html lang="${lang}" dir="${i18n.dir(lang)}"><body>
  <p>${escapeHtml(i18n.t('email.payslipReady', { name: employee.name, month: period.end }, lang))}</p>
</body></html>`;
```

Escape the output: params are interpolated as text, not HTML.

## PDFs

Pass money as decimal strings (see [Money as strings](/recipes/money-as-strings)) and dates as `Date`. Leave `isolateParams` off for PDFs unless your renderer and font handle U+2068/U+2069; many PDF libraries draw them as empty boxes. For Arabic, the PDF library itself must support right-to-left shaping.

## Tenant wording

Merge each tenant's overlay once and keep one translator per tenant:

```ts
import { createTranslator, mergeCatalogs, type Translator } from '@ngx-runtime-i18n/core';

const translators = new Map<string, Translator>();

function forTenant(tenant: { id: string; overlay: Record<string, Catalog> }): Translator {
  let translator = translators.get(tenant.id);
  if (!translator) {
    const catalogs = Object.fromEntries(SUPPORTED.map((l) => [l, mergeCatalogs(load(l), tenant.overlay[l])]));
    translator = createTranslator({ catalogs, defaultLang: 'en', supported: SUPPORTED, timeZone: 'Asia/Dubai' });
    translators.set(tenant.id, translator);
  }
  return translator;
}
```

Drop a tenant's entry from the map when its overlay changes.
