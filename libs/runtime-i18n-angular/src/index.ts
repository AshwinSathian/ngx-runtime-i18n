/**
 * @packageDocumentation
 * Angular bindings for @ngx-runtime-i18n.
 * Signals-first API, SSR-safe when paired with TransferState.
 */

export { provideRuntimeI18n } from './lib/provide-runtime-i18n';
export * from './lib/ssr/provide-runtime-i18n-ssr';
export { I18nService } from './lib/i18n.service';
export { I18nPipe } from './lib/i18n.pipe';
export {
  I18nNumberPipe,
  I18nMoneyPipe,
  I18nDatePipe,
} from './lib/i18n-format.pipes';
export type { TranslateCallOptions } from './lib/params-args';

/** Advanced tokens for custom setups (SSR seeding, inspection). */
export {
  RUNTIME_I18N_CONFIG,
  RUNTIME_I18N_CATALOGS,
  RUNTIME_I18N_LOCALES,
  RUNTIME_I18N_STATE_KEY,
  RUNTIME_I18N_LOCALE_LOADERS,
  RUNTIME_I18N_OPTIONS,
  RUNTIME_I18N_PLURAL_RESOLVER,
  RUNTIME_I18N_SCOPES,
} from './lib/tokens';
export type { RuntimeI18nOptions } from './lib/tokens';

export { I18nCompatService } from './lib/i18n-compat.service';
export { withI18nScope } from './lib/with-i18n-scope';

/**
 * The CLDR-backed plural resolver `provideRuntimeI18n()` installs by default.
 * Exported so `@ngx-runtime-i18n/angular/testing` can install the exact same
 * resolver, rather than testing silently diverging from production
 * pluralization behavior.
 * @internal
 */
export { createCldrPluralResolver } from './lib/cldr-plural-resolver';
