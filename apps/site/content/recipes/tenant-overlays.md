---
title: Tenant overlays and cache keys
description: Let each tenant override wording on top of the base catalogs, and keep cached catalogs from leaking across tenants or deploys.
eyebrow: Recipes
order: 14
packages: ['@ngx-runtime-i18n/core', '@ngx-runtime-i18n/angular']
---

A white-label HRMS ships one set of catalogs and lets each tenant change a few words: "Staff" instead of "Employee", their own product name. Merge the tenant's overrides over the base catalog when it loads.

## Merge in `fetchCatalog`

```ts
import { mergeCatalogs } from '@ngx-runtime-i18n/core';

const tenantId = getTenantId();

provideRuntimeI18n({
  defaultLang: 'en',
  supported: ['en', 'ar'],
  fetchCatalog: async (lang, signal, scope) => {
    const path = scope ? `${scope}/${lang}` : lang;
    const [base, overlay] = await Promise.all([fetch(`/i18n/${path}.json`, { signal }).then((r) => r.json()), fetch(`/api/tenants/${tenantId}/i18n/${path}.json`, { signal }).then((r) => (r.ok ? r.json() : null))]);
    return mergeCatalogs(base, overlay);
  },
});
```

```ts
mergeCatalogs({ nav: { employee: 'Employee', payroll: 'Payroll' } }, { nav: { employee: 'Staff' } });
// { nav: { employee: 'Staff', payroll: 'Payroll' } }
```

Later overlays win key by key, nested objects merge, and the inputs are never changed. Overlays come from a database that tenant admins write to, so `mergeCatalogs` throws on a `__proto__`, `constructor` or `prototype` key at any depth instead of copying it. Validate overlays when they are saved, so a bad one never reaches a user.

The server can do the same merge with `createTranslator()` for emails and PDFs.

## Cache keys

`cacheMode: 'storage'` keeps catalogs in `localStorage` under `cacheKeyPrefix + lang`. Two problems follow on a shared origin:

1. Tenants. A user who belongs to two tenants, or two tenants on one domain, would get one tenant's wording in the other. Put the tenant in the prefix.
2. Deploys. A catalog stored before a deploy is served (then refreshed in the background) after it. Set `catalogVersion` to a hash of your catalog build; an entry stored under another version is deleted and never served.

```ts
provideRuntimeI18n(config, {
  options: {
    cacheMode: 'storage',
    cacheKeyPrefix: `hrms:${tenantId}:i18n:`,
    catalogVersion: CATALOG_HASH, // e.g. injected at build time
  },
});
```

If tenants can edit their overlay at any time, include the overlay's `updatedAt` in `catalogVersion` too, or use `cacheMode: 'memory'`.
