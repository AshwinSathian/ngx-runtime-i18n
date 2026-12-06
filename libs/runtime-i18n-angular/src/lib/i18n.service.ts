import {
  ApplicationRef,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  Injectable,
  isSignal,
  makeStateKey,
  PLATFORM_ID,
  Signal,
  signal,
  TransferState,
} from '@angular/core';
import {
  Catalog,
  createTranslator,
  formatDate,
  formatNumber,
  FormatOptions,
  resolveLang,
  TranslationKey,
  TranslationParams,
  PluralResolver,
} from '@ngx-runtime-i18n/core';
import type { ParamsArgs, TranslateCallOptions } from './params-args';
import { isPlatformBrowser } from '@angular/common';
import {
  RUNTIME_I18N_CATALOGS,
  RUNTIME_I18N_CONFIG,
  RUNTIME_I18N_LOCALE_LOADERS,
  RUNTIME_I18N_LOCALES,
  RUNTIME_I18N_OPTIONS,
  RUNTIME_I18N_PLURAL_RESOLVER,
  RUNTIME_I18N_STATE_KEY,
  RuntimeI18nOptions,
} from './tokens';
import {
  getRuntimeI18nBootstrapStateKey,
  getRuntimeI18nCatalogStateKey,
} from './transfer-state-keys';

const isBrowser = typeof window !== 'undefined';

// 'switch' fetches (setLang() / initial bootstrap resolution) are cancelled
// once a newer chain supersedes them; 'preload' fetches never are.
type FetchPurpose = 'switch' | 'preload';

// Angular sets ngDevMode to true in dev builds, undefined in prod (tree-shaken).
declare const ngDevMode: boolean;
const DEV = typeof ngDevMode !== 'undefined' && !!ngDevMode;

/**
 * Signals-first runtime i18n service.
 *
 * - Deterministic SSR→CSR: uses TransferState if present.
 * - No DOM mutations before first stability (avoids hydration issues).
 * - Cancellable fetch on rapid language switches.
 *
 * @publicApi
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private cfg = inject(RUNTIME_I18N_CONFIG);
  private catalogs = inject(RUNTIME_I18N_CATALOGS);
  private locales = inject(RUNTIME_I18N_LOCALES);
  private ts = inject(TransferState, { optional: true });
  private appRef = inject(ApplicationRef);
  private destroyRef = inject(DestroyRef);
  private stateKeyPrefix = inject(RUNTIME_I18N_STATE_KEY);
  private localeLoaders = inject(RUNTIME_I18N_LOCALE_LOADERS);
  private options = inject<RuntimeI18nOptions>(RUNTIME_I18N_OPTIONS);
  private pluralResolver = inject<PluralResolver>(
    RUNTIME_I18N_PLURAL_RESOLVER,
    { optional: true },
  );
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowserPlatform =
    isBrowser && isPlatformBrowser(this.platformId);
  private readonly document = inject(DOCUMENT, { optional: true });

  private _lang = signal<string>(this.cfg.defaultLang);
  private _ready = signal<boolean>(false);
  private _switching = signal(false);
  private _activeSwitchLang = signal<string | null>(null);
  private catalogFetches = new Map<
    string,
    {
      controller?: AbortController;
      promise: Promise<void>;
      purpose: FetchPurpose;
    }
  >();

  // Bumped on every setLang() call; lets a stale, still-in-flight setLang()
  // detect that a newer call has since started and avoid clobbering _lang
  // (or the switching/activeSwitchLang signals) with its own late result.
  private switchGeneration = 0;

  /** True once startup has run on the first stable (it must run once). */
  private started = false;

  /** Named scope catalogs: scope name → (lang → Catalog) */
  private scopeCatalogs = new Map<string, Map<string, Catalog>>();

  // Track missing keys warned in dev mode (dedup once per key)
  private _warnedMissing = DEV ? new Set<string>() : undefined;

  /** The one lookup and formatting implementation, shared with servers through core. */
  private readonly translator = createTranslator({
    catalogs: this.catalogs,
    defaultLang: this.cfg.defaultLang,
    fallbacks: this.cfg.fallbacks,
    supported: this.cfg.supported,
    pluralResolver: this.pluralResolver ?? undefined,
    timeZone: this.cfg.timeZone,
    calendar: this.cfg.calendar,
    numberingSystem: this.cfg.numberingSystem,
    isolateParams: this.cfg.isolateParams,
    directions: this.cfg.directions,
    pseudoLocales: this.options.pseudoLocales,
    onMissingKey: (key, ctx) => {
      if (DEV && !this._warnedMissing?.has(key)) {
        console.warn(
          `[ngx-runtime-i18n] Missing key "${key}" across fallback chain [${this.getFallbackChain(
            ctx.lang,
          ).join(
            ' → ',
          )}]. Provide it in a catalog or customize onMissingKey().`,
        );
        this._warnedMissing?.add(key);
      }
      return this.cfg.onMissingKey ? this.cfg.onMissingKey(key, ctx) : key;
    },
  });

  /** Currently active language (signal). */
  readonly lang: Signal<string> = this._lang.asReadonly();
  /** True once the initial locale + catalog are available. */
  readonly ready: Signal<boolean> = this._ready.asReadonly();
  /** True while a language switch is in progress. */
  readonly switching: Signal<boolean> = this._switching.asReadonly();
  /** Requested language that is currently being applied. */
  readonly activeSwitchLang: Signal<string | null> =
    this._activeSwitchLang.asReadonly();
  /** Text direction of the active language: `'rtl'` for Arabic, Hebrew, Persian, Urdu and others. */
  readonly dir: Signal<'ltr' | 'rtl'> = computed(() =>
    this.translator.dir(this._lang()),
  );

  constructor() {
    // Peek at any SSR-seeded TransferState snapshot synchronously, here in
    // the constructor - which always runs before the very first render/
    // hydration pass - so a server-resolved non-default language is honored
    // on first paint instead of flashing defaultLang until
    // ApplicationRef.isStable fires (a visible hydration mismatch whenever
    // the SSR-resolved lang differs from defaultLang). This is read-only
    // (no ts.remove()): the isStable block below still performs its own
    // read + remove at the exact same timing as before, so it's unaffected
    // and server-side TransferState serialization timing is unchanged.
    if (this.ts) {
      const peekKey = makeStateKey<{
        lang: string;
        catalogs: Record<string, Catalog>;
      }>(getRuntimeI18nBootstrapStateKey(this.stateKeyPrefix));
      if (this.ts.hasKey(peekKey)) {
        const snap = this.ts.get(peekKey, {
          lang: this.cfg.defaultLang,
          catalogs: {},
        });
        if (snap.lang) this._lang.set(snap.lang);
      }
    }
    // The server writes <html lang dir> into the HTML it renders, so the first paint is
    // already right. The browser waits for stability below (no pre-hydration mutations).
    if (!this.isBrowserPlatform) this.syncDocument();

    // Defer initial work until app is stable (prevents pre-hydration mutations).
    // Startup must run once. It awaits locale and catalog loading before it can
    // unsubscribe, and the language change it makes can itself make the app unstable
    // and stable again (it does during an SSR render). A second run would find the
    // TransferState snapshot already removed and reset the language to defaultLang.
    const sub = this.appRef.isStable.subscribe(async (stable) => {
      if (!stable || this.started) return;
      this.started = true;

      let initial = this.cfg.defaultLang;

      // 1) TransferState bootstrap (SSR→CSR)
      if (this.ts) {
        const key = makeStateKey<{
          lang: string;
          catalogs: Record<string, Catalog>;
        }>(getRuntimeI18nBootstrapStateKey(this.stateKeyPrefix));
        if (this.ts.hasKey(key)) {
          const snap = this.ts.get(key, {
            lang: this.cfg.defaultLang,
            catalogs: {},
          });
          initial = snap.lang || initial;
          // Only the browser consumes the snapshot. On the server it has to stay put:
          // TransferState is serialized after this runs, and removing it here would
          // drop it from the HTML, so the browser would hydrate in defaultLang.
          if (this.isBrowserPlatform) this.ts.remove(key);
          Object.entries(snap.catalogs).forEach(([l, c]) => {
            if (!this.catalogs.has(l)) this.catalogs.set(l, c as Catalog);
          });
        }
      }

      // 2) If no SSR lang snapshot, try persisted user choice
      const candidateFromStorage =
        this.isBrowserPlatform && this.options.storageKey
          ? safeLocalStorageGet(this.options.storageKey)
          : null;

      // 3) Else browser auto-detect (navigator.language), with fallback chain
      const candidateFromNavigator = (() => {
        if (!this.isBrowserPlatform || !this.options.autoDetect) return null;
        const browserNavigator = navigator as Navigator & {
          userLanguage?: string;
        };
        return (
          browserNavigator.language || browserNavigator.userLanguage || null
        );
      })();

      if (initial === this.cfg.defaultLang && candidateFromStorage) {
        const resolved = resolveLang(
          this.cfg.supported,
          candidateFromStorage,
          !!this.options.preferNavigatorBase,
        );
        if (resolved) initial = resolved;
      } else if (initial === this.cfg.defaultLang && candidateFromNavigator) {
        const resolved = resolveLang(
          this.cfg.supported,
          candidateFromNavigator,
          !!this.options.preferNavigatorBase,
        );
        if (resolved) initial = resolved;
      }

      this._lang.set(initial);
      this.syncDocument();

      const keep = new Set(this.getFallbackChain(initial));

      await this.ensureLocale(initial);
      await this.ensureCatalog(initial);
      this.cancelFetchesOutside(keep);
      if (this.options.cacheMode === 'none') {
        this.pruneCatalogCache(keep);
      }
      this._ready.set(true);
      sub.unsubscribe();
    });

    this.destroyRef.onDestroy(() => this.abortAllFetches());

    // Dev-only: connect DevTools bridge
    if (typeof ngDevMode !== 'undefined' && ngDevMode) {
      import('./devtools/i18n-devtools').then(({ I18nDevtools }) => {
        new I18nDevtools(this).connect();
      });
    }
  }

  /**
   * Translate a key using the active language. Supports ICU-lite + interpolation.
   * Falls back to {@link RuntimeI18nConfig.onMissingKey} or the raw key.
   */
  t<K extends TranslationKey>(key: K, ...args: ParamsArgs<K>): string {
    const [params, options] = args as [
      TranslationParams<K> | undefined,
      TranslateCallOptions | undefined,
    ];
    // Most recently loaded scope wins.
    const scopes = [...this.scopeCatalogs.entries()]
      .reverse()
      .map(([name, catalogs]) => ({ name, catalogs }));
    return this.translator.t(key, params, {
      ...options,
      lang: options?.lang ?? this._lang(),
      scopes,
    });
  }

  /**
   * Formats a number, bigint or numeric string for the active language, with the
   * configured numbering system. `style` is an ICU skeleton (`'::.00 group-off'`)
   * or `Intl.NumberFormatOptions`. Reads `lang()`, so templates and computeds update.
   */
  formatNumber(
    value: unknown,
    style?: string | Intl.NumberFormatOptions,
    options?: FormatOptions,
  ): string {
    return formatNumber(
      value,
      this._lang(),
      style,
      this.formatDefaults(options),
    );
  }

  /** Formats money. `value` may be a decimal string, which is formatted exactly. */
  formatMoney(
    value: unknown,
    currency: string,
    style?: Intl.NumberFormatOptions,
    options?: FormatOptions,
  ): string {
    return formatNumber(
      value,
      this._lang(),
      { style: 'currency', currency, ...style },
      this.formatDefaults(options),
    );
  }

  /**
   * Formats a `Date` or epoch milliseconds for the active language, in the configured
   * time zone, calendar and numbering system. `style` is `short|medium|long|full`,
   * an ICU skeleton (`'::yMMMd'`) or `Intl.DateTimeFormatOptions`.
   */
  formatDate(
    value: unknown,
    style?: string | Intl.DateTimeFormatOptions,
    options?: FormatOptions,
  ): string {
    return formatDate(value, this._lang(), style, this.formatDefaults(options));
  }

  private formatDefaults(options?: FormatOptions): FormatOptions {
    // Per field, so an explicit `undefined` (an unset per-row zone) keeps the config value.
    return {
      timeZone: options?.timeZone ?? this.cfg.timeZone,
      calendar: options?.calendar ?? this.cfg.calendar,
      numberingSystem: options?.numberingSystem ?? this.cfg.numberingSystem,
      isolateParams: options?.isolateParams,
    };
  }

  /**
   * Returns a computed Signal<string> that recomputes only when lang() or params change.
   * Eliminates impure pipe overhead in signal-heavy templates.
   *
   * Accepts static params OR a Signal<params> for fully reactive chains.
   *
   * @example
   * readonly greeting = this.i18n.t$('hello.user', { name: this.username });
   * // In template: {{ greeting() }}
   * @publicApi
   */
  t$<K extends TranslationKey>(
    key: K,
    params?: TranslationParams<K> | Signal<TranslationParams<K>>,
  ): Signal<string> {
    return computed(() => {
      this._lang(); // establish reactive dependency on lang signal
      const resolvedParams = isSignal(params) ? params() : (params ?? {});
      return this.t(key, resolvedParams as TranslationParams<K>);
    });
  }

  /**
   * Load a named scope catalog for the active lang (and fallback chain).
   * Called automatically by withI18nScope() when a route activates.
   * @internal
   */
  async loadScope(scope: string): Promise<void> {
    const lang = this._lang();
    const chain = this.getFallbackChain(lang);

    // Re-inserting an already-loaded scope moves it to the end of the Map's
    // iteration order (delete + set; re-setting an existing key alone does
    // NOT reorder it). t() relies on that order ("most recently loaded scope
    // wins" via reverse iteration), so without this, re-entering a scope
    // (e.g. a parent route re-activating after a child scope loaded) would
    // never actually become "most recent" again.
    const scopeMap =
      this.scopeCatalogs.get(scope) ?? new Map<string, Catalog>();
    this.scopeCatalogs.delete(scope);
    this.scopeCatalogs.set(scope, scopeMap);

    for (const candidate of chain) {
      if (!scopeMap.has(candidate)) {
        try {
          const fetched = await this.cfg.fetchCatalog(
            candidate,
            undefined,
            scope,
          );
          scopeMap.set(candidate, fetched);
        } catch {
          // Scope catalog not found — silent fallthrough
        }
      }
    }
  }

  /**
   * Unload a named scope catalog. Called when the route that registered it is destroyed.
   * @internal
   */
  unloadScope(scope: string): void {
    this.scopeCatalogs.delete(scope);
  }

  /** Expose the current language without subscribing to the signal. */
  getCurrentLang(): string {
    return this._lang();
  }

  /** Returns the set of languages with catalogs cached in memory. */
  getLoadedLangs(): string[] {
    return Array.from(this.catalogs.keys());
  }

  /** Whether a key exists in a loaded catalog (defaults to current lang). */
  hasKey(key: string, lang = this._lang()): boolean {
    const catalog = this.catalogs.get(lang);
    return hasKey(catalog, key);
  }

  /**
   * Switch the active language. Loads locale data + catalog on demand.
   * Respects {@link RuntimeI18nConfig.supported}.
   * Persists to localStorage when enabled.
   */
  async setLang(lang: string): Promise<void> {
    if (lang === this._lang()) {
      // Supersede any switch still in flight, so the last request wins.
      ++this.switchGeneration;
      this._switching.set(false);
      this._activeSwitchLang.set(null);
      return;
    }
    const resolved = this.resolveLangOrThrow(lang);
    const chain = new Set(this.getFallbackChain(resolved));
    const myGeneration = ++this.switchGeneration;
    this._switching.set(true);
    this._activeSwitchLang.set(resolved);
    try {
      await this.ensureLocale(resolved);
      await this.ensureCatalog(resolved);

      // A newer setLang() call started while this one was in flight (e.g.
      // rapid fr -> de switching) - let that one win. Applying this call's
      // now-stale result would make the FINAL active lang whichever fetch
      // happened to settle last, not whichever was requested last.
      if (myGeneration !== this.switchGeneration) return;

      this.cancelFetchesOutside(chain);
      if (this.options.cacheMode === 'none') {
        this.pruneCatalogCache(chain);
      }
      this._lang.set(resolved);
      this.syncDocument();
      if (this.isBrowserPlatform && this.options.storageKey) {
        try {
          localStorage.setItem(this.options.storageKey, resolved);
        } catch (error) {
          void error;
        }
      }
    } finally {
      // Only the latest generation resets the switching signals - an older,
      // stale call's finally must not flip switching back to false while a
      // newer switch is still (or was more recently) in flight.
      if (myGeneration === this.switchGeneration) {
        this._switching.set(false);
        this._activeSwitchLang.set(null);
      }
    }
  }

  async preloadLang(lang: string): Promise<void> {
    const resolved = this.resolveLangOrThrow(lang);
    await this.ensureLocale(resolved);
    await this.ensureCatalog(resolved, true, 'preload');
  }

  async preloadLangs(langs: string[]): Promise<void> {
    await Promise.all(langs.map((lang) => this.preloadLang(lang)));
  }

  async preloadFallbackChain(lang?: string): Promise<void> {
    const base = lang ?? this._lang();
    const chain = this.getFallbackChain(base);
    for (const candidate of chain) {
      await this.ensureLocale(candidate);
      await this.ensureCatalog(candidate, false, 'preload');
    }
  }

  // --- Internals -------------------------------------------------------------

  private async ensureLocale(lang: string) {
    const base = lang.toLowerCase().split('-')[0];
    if (this.locales.has(base)) return;
    // Runs on the server too (not just isBrowserPlatform): a locale loader is
    // a plain dynamic import with no DOM dependency, and skipping it on SSR
    // left server-rendered DatePipe/DecimalPipe mis-localized to Angular's
    // default locale instead of the target language.
    const loader = this.localeLoaders[base];
    if (loader) await loader();
    this.locales.add(base);
  }

  private async ensureCatalog(
    lang: string,
    includeFallbacks = true,
    purpose: FetchPurpose = 'switch',
  ) {
    // A pseudo-locale has no catalog of its own; its chain starts at defaultLang.
    const langs = includeFallbacks
      ? this.getFallbackChain(lang)
      : this.translator.isPseudo(lang)
        ? []
        : [lang];
    for (const l of langs) await this.loadCatalog(l, purpose);
  }

  /** Writes `lang` and `dir` on `<html>`, unless `syncDocumentLang` is false. */
  private syncDocument(): void {
    const root = this.document?.documentElement;
    if (!root || this.options.syncDocumentLang === false) return;
    // In the browser, never before the first stable (startup syncs then).
    if (this.isBrowserPlatform && !this.started) return;
    const lang = this._lang();
    root.setAttribute('lang', lang);
    root.setAttribute('dir', this.translator.dir(lang));
  }

  private async loadCatalog(
    lang: string,
    purpose: FetchPurpose = 'switch',
  ): Promise<void> {
    if (this.catalogs.has(lang)) return;

    const stateKey = makeStateKey<Catalog>(
      getRuntimeI18nCatalogStateKey(this.stateKeyPrefix, lang),
    );
    if (this.ts?.hasKey(stateKey)) {
      const cat = this.ts.get(stateKey, {});
      this.catalogs.set(lang, cat);
      this.ts.remove(stateKey);
      return;
    }

    if (!this.isBrowserPlatform) return;

    const cacheMode = this.options.cacheMode ?? 'memory';
    if (
      cacheMode === 'storage' &&
      this.hydrateCatalogFromStorage(
        lang,
        this.options.cacheKeyPrefix ?? '@ngx-runtime-i18n:catalog:',
      )
    ) {
      void this.fetchCatalogFromNetwork(lang, true, purpose);
      return;
    }

    await this.fetchCatalogFromNetwork(lang, false, purpose);
  }

  private resolveLangOrThrow(lang: string): string {
    if (this.translator.isPseudo(lang))
      return /^ar/i.test(lang) ? 'ar-XB' : 'en-XA';
    const resolved = resolveLang(this.cfg.supported, lang, true);
    if (!resolved) throw new Error(`Unsupported lang: ${lang}`);
    return resolved;
  }

  private async fetchCatalogFromNetwork(
    lang: string,
    background = false,
    purpose: FetchPurpose = 'switch',
  ): Promise<void> {
    if (!this.isBrowserPlatform) return;

    const existing = this.catalogFetches.get(lang);
    if (existing) {
      if (background) {
        existing.promise.catch(() => void 0);
        return;
      }
      await existing.promise;
      return;
    }

    const controller = new AbortController();
    const promise = (async () => {
      try {
        const fetched = await this.cfg.fetchCatalog(lang, controller.signal);
        if (controller.signal.aborted) return;
        this.catalogs.set(lang, fetched);
        if ((this.options.cacheMode ?? 'memory') === 'storage') {
          const prefix =
            this.options.cacheKeyPrefix ?? '@ngx-runtime-i18n:catalog:';
          const cacheKey = `${prefix}${lang}`;
          const catalog = this.catalogs.get(lang) ?? fetched;
          const version = this.options.catalogVersion;
          safeLocalStorageSet(
            cacheKey,
            version == null ? catalog : { v: version, c: catalog },
          );
        }
      } finally {
        const current = this.catalogFetches.get(lang);
        if (current?.controller === controller) {
          this.catalogFetches.delete(lang);
        }
      }
    })();

    this.catalogFetches.set(lang, { controller, promise, purpose });

    if (background) {
      promise.catch(() => void 0);
      return;
    }
    await promise;
  }

  private hydrateCatalogFromStorage(lang: string, prefix: string): boolean {
    if (!this.isBrowserPlatform) return false;
    const cacheKey = `${prefix}${lang}`;
    const raw = safeLocalStorageGet(cacheKey);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as Catalog;
      const version = this.options.catalogVersion;
      // With catalogVersion set, entries are stored as { v, c }. Anything else (an older
      // version, a 3.0 raw catalog) is stale: delete it so it is never served.
      const catalog =
        version == null
          ? isEnvelope(parsed)
            ? null // stored by a build that set catalogVersion; not a catalog
            : parsed
          : parsed?.['v'] === version
            ? parsed['c']
            : null;
      if (catalog && typeof catalog === 'object') {
        this.catalogs.set(lang, catalog as Catalog);
        return true;
      }
      safeLocalStorageRemove(cacheKey);
    } catch {
      return false;
    }
    return false;
  }

  private getFallbackChain(lang: string): string[] {
    return this.translator.fallbackChain(lang);
  }

  private pruneCatalogCache(keep: Set<string>) {
    if ((this.options.cacheMode ?? 'memory') !== 'none') return;
    for (const lang of Array.from(this.catalogs.keys())) {
      if (!keep.has(lang)) this.catalogs.delete(lang);
    }
  }

  private cancelFetchesOutside(keep: Set<string>) {
    for (const [lang, entry] of this.catalogFetches.entries()) {
      // Never cancel a deliberate preloadLang()/preloadLangs() fetch just
      // because it falls outside the chain a setLang() call (or the initial
      // bootstrap) happens to be resolving right now - that would silently
      // defeat preloading warmed by the app for an unrelated reason (e.g. a
      // settings screen prefetching every supported language).
      if (entry.purpose === 'preload') continue;
      if (!keep.has(lang)) {
        entry.controller?.abort();
        this.catalogFetches.delete(lang);
      }
    }
  }

  private abortAllFetches() {
    for (const entry of this.catalogFetches.values()) {
      entry.controller?.abort();
    }
    this.catalogFetches.clear();
  }
}

function hasKey(obj: unknown, path: string): boolean {
  if (!obj || typeof obj !== 'object') return false;
  let cur: unknown = obj;
  for (const p of path.split('.')) {
    if (
      cur == null ||
      typeof cur !== 'object' ||
      !Object.prototype.hasOwnProperty.call(cur, p)
    ) {
      return false;
    }
    cur = (cur as Record<string, unknown>)[p];
  }
  return true;
}

function safeLocalStorageGet(key: string): string | null {
  try {
    const v = localStorage.getItem(key);
    return v || null;
  } catch {
    return null;
  }
}

/** `{ v, c }` as written when `catalogVersion` is set. */
function isEnvelope(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false;
  const keys = Object.keys(x);
  return keys.length === 2 && keys.includes('v') && keys.includes('c');
}

function safeLocalStorageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function safeLocalStorageSet(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota / SSR errors
  }
}
