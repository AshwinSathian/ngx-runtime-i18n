---
title: RTL with the Angular CDK
description: Flip the page, CDK overlays and Material components to right-to-left when the user switches to Arabic at runtime.
eyebrow: Recipes
order: 10
packages: ['@ngx-runtime-i18n/angular']
---

Three things have to follow the active language for an Arabic UI to lay out correctly: `<html lang dir>`, your own CSS, and the CDK's `Directionality`, which Material and every CDK overlay read.

## `<html lang>` and `dir`

`provideRuntimeI18n()` writes both on the document root by default (`syncDocumentLang: true`). On the server they are written during the render, so the HTML for `/?lang=ar` already starts with `<html lang="ar" dir="rtl">` and the first paint is mirrored. In the browser they are written after the app is first stable and on every `setLang()`, never before hydration.

Direction comes from `Intl.Locale.prototype.getTextInfo()` where the runtime has it, and a built-in list (`ar`, `fa`, `he`, `ur`, `ps`, `dv`, `ku`, `yi` and others) where it doesn't. Override it per language with `directions`:

```ts
provideRuntimeI18n({ defaultLang: 'en', supported: ['en', 'ar'], directions: { ku: 'ltr' }, fetchCatalog });
```

`I18nService.dir()` is a signal if a component needs it.

## CSS

Use logical properties (`margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`) instead of `left`/`right`. Flex and grid already follow `dir`. Icons that point (back arrows, chevrons) need `:dir(rtl) .icon { transform: scaleX(-1); }`.

## CDK and Material

CDK's `Directionality` reads `dir` from the document once, when it is created. Overlays, menus, selects, sliders and steppers opened after a switch to Arabic would still lay out left to right. Replace it:

```bash
npm i @angular/cdk
```

```ts
import { provideRuntimeI18nDirectionality } from '@ngx-runtime-i18n/angular/cdk';

export const appConfig: ApplicationConfig = {
  providers: [provideRuntimeI18n(/* ... */), provideRuntimeI18nDirectionality()],
};
```

Its `value` follows `I18nService.dir()` and its `change` emitter fires on every flip, so an overlay created after the switch gets `dir="rtl"`.

`@angular/cdk` is an optional peer of `@ngx-runtime-i18n/angular`; apps that don't import the `/cdk` entry point don't need it installed.

## Checking it

Turn on the pseudo-locales in QA builds and switch to `ar-XB`. It renders your English catalog mirrored and right to left, so layout bugs show up before the Arabic translation exists:

```ts
provideRuntimeI18n(config, { options: { pseudoLocales: isDevMode() } });
// then: i18n.setLang('ar-XB')
```
