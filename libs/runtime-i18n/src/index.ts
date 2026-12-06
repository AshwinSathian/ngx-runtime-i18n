/**
 * @packageDocumentation
 * Core runtime i18n primitives. Framework-free; every export is a plain function or type.
 */

export type {
  Catalog,
  RuntimeI18nConfig,
  FormatOptions,
  MissingKeyContext,
  MissingKeyHandler,
  I18nSchema,
  TranslationKey,
  TranslationParams,
  DeepKeys,
  ExtractParams,
  ActiveCatalogType,
  PluralCategory,
  PluralResolver,
} from './lib/types';

/**
 * Lightweight ICU-style formatter used by the translator and the Angular service.
 * @experimental
 */
export { formatIcu } from './lib/icu';
export type { MessageFormatOptions } from './lib/icu';
export {
  formatMessage,
  formatNumber,
  formatDate,
  intlPluralResolver,
  getDirection,
  resolveLang,
} from './lib/icu';

export { createTranslator } from './lib/translator';
export type {
  Translator,
  TranslatorConfig,
  TranslatorScope,
  TranslateOptions,
} from './lib/translator';

export { mergeCatalogs } from './lib/merge-catalogs';
