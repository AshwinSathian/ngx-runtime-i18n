---
title: Time zones
description: Show attendance punches and payroll cut-offs in the business's zone, wherever the user or server is.
eyebrow: Recipes
order: 12
packages: ['@ngx-runtime-i18n/core', '@ngx-runtime-i18n/angular']
---

`Intl.DateTimeFormat` uses the runtime's time zone unless told otherwise. A manager in London looking at a Dubai punch at 08:30 sees 04:30, and an SSR server running in UTC renders a different time from the browser that hydrates it.

## Set the zone once

```ts
provideRuntimeI18n({
  defaultLang: 'en',
  supported: ['en', 'ar'],
  timeZone: 'Asia/Dubai',
  fetchCatalog,
});
```

```json
{ "attendance": { "in": "Clocked in at {at, time, short}", "day": "{at, date, ::EEEdMMM}" } }
```

```ts
const at = new Date('2026-03-01T04:30:00Z');
i18n.t('attendance.in', { at }); // "Clocked in at 8:30 AM", in any zone
```

The zone applies to `date` and `time` arguments, date skeletons such as `::Hm`, and the `i18nDate` pipe. Pass a `Date` or epoch milliseconds; a date string renders as written, because a date-only string parses as UTC midnight and shows as the previous day west of Greenwich.

## Per message

A multi-site company may store each branch's zone with the punch:

```ts
i18n.t('attendance.in', { at }, { timeZone: punch.branchZone });
```

```html
{{ punch.at | i18nDate: '::Hm' : { timeZone: punch.branchZone } }}
```

## Server and SSR

Use the same `timeZone` in `createTranslator()` on a NestJS server, so emails and PDFs match the UI. With SSR, a configured zone also removes the hydration mismatch that two different runtime zones would cause.

## Testing

Run date tests under a zone that is not the business zone, so a passing test can't be a coincidence. With Jest, set it before the workers start:

```ts
// jest.config.ts
process.env.TZ = 'America/New_York';
```

Different ICU versions put different spaces before `AM` (U+0020, U+00A0 or U+202F). Normalize them in assertions rather than pinning one.
