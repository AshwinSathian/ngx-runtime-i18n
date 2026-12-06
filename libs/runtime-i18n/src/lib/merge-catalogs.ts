import type { Catalog } from './types';

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(v: unknown): v is Catalog {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function merge(target: Catalog, source: Catalog): Catalog {
  const out: Catalog = { ...target };
  for (const key of Object.keys(source)) {
    if (FORBIDDEN.has(key)) {
      throw new TypeError(
        `[ngx-runtime-i18n] mergeCatalogs: refusing key "${key}".`,
      );
    }
    const a = out[key];
    const b = source[key];
    // Always recurse into an object, so a forbidden key deep inside an overlay is found too.
    out[key] = isPlainObject(b) ? merge(isPlainObject(a) ? a : {}, b) : b;
  }
  return out;
}

/**
 * Deep-merges catalogs. Later overlays win, key by key; nested objects merge, any
 * other value replaces. Inputs are never mutated. Throws on a `__proto__`,
 * `constructor` or `prototype` key anywhere, since overlays often come from a
 * tenant database or an upload.
 *
 * @example
 * fetchCatalog: async (lang) => mergeCatalogs(await base(lang), await tenantOverlay(tenantId, lang))
 * @publicApi
 */
export function mergeCatalogs(
  base: Catalog,
  ...overlays: ReadonlyArray<Catalog | null | undefined>
): Catalog {
  return overlays.reduce<Catalog>(
    (acc, o) => (o ? merge(acc, o) : acc),
    merge({}, base),
  );
}
