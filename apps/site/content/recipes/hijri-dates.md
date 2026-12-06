---
title: Hijri dates
description: Show the Umm al-Qura date beside the Gregorian one, for Ramadan working hours and Islamic holidays.
eyebrow: Recipes
order: 13
packages: ['@ngx-runtime-i18n/core', '@ngx-runtime-i18n/angular']
---

UAE payroll runs on the Gregorian calendar, but Ramadan hours and Islamic holidays are announced by Hijri date. `Intl` has the Umm al-Qura calendar built in as `islamic-umalqura`.

## Beside the Gregorian date

ICU messages have no syntax for a calendar, so format the Hijri date with its own call:

```json
{ "attendance": { "day": "{d, date, long}" } }
```

```html
<p>
  {{ 'attendance.day' | i18n: { d: day } }}
  <span class="hijri">{{ day | i18nDate: 'long' : { calendar: 'islamic-umalqura' } }}</span>
</p>
```

For 1 March 2026 in Dubai this renders `March 1, 2026` and `Ramadan 12, 1447 AH` in English, and `12 رمضان 1447 هـ` for the Hijri part in Arabic with Latin digits.

In a message, per call:

```ts
i18n.t('ramadan.today', { d: day }, { calendar: 'islamic-umalqura' });
```

## Hijri everywhere in one language

`calendar` also takes one value per language. This shows every date in the Arabic UI in Hijri and keeps English Gregorian:

```ts
provideRuntimeI18n({ /* ... */ calendar: { ar: 'islamic-umalqura' } });
```

A `-u-ca-` extension in a language tag (`ar-AE-u-ca-islamic-umalqura`) works too, if you support such a tag.

## Accuracy

`islamic-umalqura` is the Umm al-Qura calendar Saudi Arabia publishes in advance. The UAE announces the start of Ramadan and the Eid holidays after a moon sighting, which can differ by a day, so treat the computed date as the expected one. Always set `timeZone`, since the Hijri day changes at midnight in the zone you format in.
