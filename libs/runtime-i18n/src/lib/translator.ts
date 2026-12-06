import { formatMessage, getDirection, lookup, resolveLang } from './icu';
import type {
  Catalog,
  FormatOptions,
  MissingKeyHandler,
  PluralResolver,
  TranslationKey,
  TranslationParams,
} from './types';

type CatalogSource =
  | ReadonlyMap<string, Catalog>
  | Readonly<Record<string, Catalog>>;

/**
 * Configuration for {@link createTranslator}. The same shape works in the browser and
 * on a server rendering emails or PDFs, so both resolve keys and format values the same way.
 * @publicApi
 */
export interface TranslatorConfig extends FormatOptions {
  /** Catalogs by language. A `Map` is read live, so catalogs added later are found. */
  catalogs: CatalogSource;
  /** Last language in every fallback chain. */
  defaultLang: string;
  /** Tried in order after the requested language, before `defaultLang`. */
  fallbacks?: string[];
  /**
   * When set, every language in the chain is resolved against it (`en-GB` -> `en`)
   * and unknown languages are dropped from the chain.
   */
  supported?: string[];
  /** See {@link RuntimeI18nConfig.onMissingKey}. Defaults to returning the key. */
  onMissingKey?: MissingKeyHandler;
  /** Defaults to `intlPluralResolver`. */
  pluralResolver?: PluralResolver;
  /** See {@link RuntimeI18nConfig.directions}. */
  directions?: Record<string, 'ltr' | 'rtl'>;
  /**
   * Accept the pseudo-locales `en-XA` (accented, about 40% longer, bracketed) and
   * `ar-XB` (the same, forced right-to-left). They translate from `defaultLang`'s
   * catalog and need no catalog of their own. For QA builds only.
   */
  pseudoLocales?: boolean;
}

/**
 * A route-scoped catalog set, as `withI18nScope()` loads them.
 * @publicApi
 */
export interface TranslatorScope {
  name: string;
  catalogs: CatalogSource;
}

/**
 * Per-call options: a language other than the default, scopes to search first
 * (most recent first), and formatting overrides.
 * @publicApi
 */
export interface TranslateOptions extends FormatOptions {
  lang?: string;
  scopes?: readonly TranslatorScope[];
}

/** @publicApi */
export interface Translator {
  /**
   * Translates `key`. Lookup order: each scope (first wins), then the base catalogs,
   * each across the fallback chain of the requested language, then `fallbacks`, then `defaultLang`.
   * The third argument is a language or {@link TranslateOptions}.
   */
  t<K extends TranslationKey>(
    key: K,
    params?: TranslationParams<K> | null,
    langOrOptions?: string | TranslateOptions,
  ): string;
  /** Whether `key` exists anywhere in `lang`'s fallback chain (base catalogs only). */
  has(key: string, lang?: string): boolean;
  /** The languages `t()` tries for `lang`, in order. */
  fallbackChain(lang: string): string[];
  /** `'rtl'` or `'ltr'` for `lang`. */
  dir(lang?: string): 'ltr' | 'rtl';
  /** Whether `lang` is one of the pseudo-locales and they are enabled. */
  isPseudo(lang: string): boolean;
}

const PSEUDO = new Map<string, 'en-XA' | 'ar-XB'>([
  ['en-xa', 'en-XA'],
  ['ar-xb', 'ar-XB'],
]);

/**
 * Creates a framework-free translator. `I18nService` in `@ngx-runtime-i18n/angular`
 * is built on it, so a NestJS server using the same catalogs renders the same text.
 *
 * @example
 * const i18n = createTranslator({ catalogs: { en, ar }, defaultLang: 'en', timeZone: 'Asia/Dubai' });
 * i18n.t('payslip.netPay', { amount: '12500.00' }, 'ar');
 * @publicApi
 */
export function createTranslator(config: TranslatorConfig): Translator {
  const get = (src: CatalogSource, lang: string): Catalog | undefined =>
    src instanceof Map
      ? src.get(lang)
      : Object.prototype.hasOwnProperty.call(src, lang)
        ? (src as Record<string, Catalog>)[lang]
        : undefined;

  const pseudo = (lang: string) =>
    config.pseudoLocales
      ? PSEUDO.get(lang.toLowerCase().replace(/_/g, '-'))
      : undefined;

  const fallbackChain = (lang: string): string[] => {
    const chain: string[] = [];
    const push = (candidate: string | undefined) => {
      if (!candidate) return;
      const resolved = config.supported
        ? resolveLang(config.supported, candidate)
        : candidate;
      if (resolved && !chain.includes(resolved)) chain.push(resolved);
    };
    // A pseudo-locale renders the default language's text.
    push(pseudo(lang) ? config.defaultLang : lang);
    config.fallbacks?.forEach(push);
    push(config.defaultLang);
    return chain;
  };

  return {
    t(key, params, langOrOptions) {
      const opts: TranslateOptions =
        typeof langOrOptions === 'string'
          ? { lang: langOrOptions }
          : (langOrOptions ?? {});
      const lang = opts.lang ?? config.defaultLang;
      const p = (params ?? undefined) as Record<string, unknown> | undefined;
      const chain = fallbackChain(lang);
      const sources: CatalogSource[] = [
        ...(opts.scopes ?? []).map((s) => s.catalogs),
        config.catalogs,
      ];
      const ps = pseudo(lang);
      for (const src of sources) {
        for (const candidate of chain) {
          const cat = get(src, candidate);
          const raw = cat ? lookup(key, cat) : undefined;
          if (raw == null) continue;
          return formatMessage(candidate, String(raw), p, {
            timeZone: opts.timeZone ?? config.timeZone,
            calendar: opts.calendar ?? config.calendar,
            numberingSystem: opts.numberingSystem ?? config.numberingSystem,
            isolateParams: opts.isolateParams ?? config.isolateParams,
            pluralResolver: config.pluralResolver,
            pseudo: ps,
          });
        }
      }
      const context = { lang, scope: opts.scopes?.[0]?.name, params: p };
      return config.onMissingKey ? config.onMissingKey(key, context) : key;
    },
    has(key, lang = config.defaultLang) {
      return fallbackChain(lang).some((l) => {
        const cat = get(config.catalogs, l);
        return cat != null && lookup(key, cat) != null;
      });
    },
    fallbackChain,
    dir(lang = config.defaultLang) {
      const ps = pseudo(lang);
      return ps
        ? ps === 'ar-XB'
          ? 'rtl'
          : 'ltr'
        : getDirection(lang, config.directions);
    },
    isPseudo: (lang) => !!pseudo(lang),
  };
}
