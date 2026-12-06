import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import {
  provideClientHydration,
  withHttpTransferCacheOptions,
  withNoIncrementalHydration,
} from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideRuntimeI18n } from '@ngx-runtime-i18n/angular';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(appRoutes),

    // Recommended hydration transfer cache settings (no POST caching).
    provideClientHydration(
      withHttpTransferCacheOptions({ includePostRequests: false }),
      withNoIncrementalHydration(),
    ),

    provideRuntimeI18n(
      {
        defaultLang: 'en',
        supported: ['en', 'hi', 'de', 'ar'],
        fallbacks: ['de'],
        fetchCatalog: (lang: string, signal?: AbortSignal) =>
          fetch(`/i18n/${lang}.json`, { signal }).then((r) => {
            if (!r.ok) throw new Error(`Failed to load catalog: ${lang}`);
            return r.json() as Promise<Record<string, unknown>>;
          }),
        // Payroll in the UAE: show Dubai time wherever the browser is, keep Latin
        // digits in the Arabic UI (a tenant choice), and isolate interpolated
        // values so names, employee codes and IBANs keep their order in Arabic.
        timeZone: 'Asia/Dubai',
        numberingSystem: { ar: 'latn' },
        isolateParams: true,
        onMissingKey: (key) => key,
      },
      {
        localeLoaders: {
          en: () => import('@angular/common/locales/global/en'),
          hi: () => import('@angular/common/locales/global/hi'),
          de: () => import('@angular/common/locales/global/de'),
          ar: () => import('@angular/common/locales/global/ar'),
        },
        options: {
          autoDetect: true,
          storageKey: '@ngx-runtime-i18n:lang',
          cacheMode: 'storage',
          cacheKeyPrefix: '@ngx-runtime-i18n:catalog:',
          preferNavigatorBase: true,
        },
      },
    ),
  ],
};
