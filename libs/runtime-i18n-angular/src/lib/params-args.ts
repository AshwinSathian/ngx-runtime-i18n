import type {
  FormatOptions,
  TranslationKey,
  TranslationParams,
} from '@ngx-runtime-i18n/core';

/**
 * Per-call overrides for `t()`: format in another language, or override the time zone,
 * calendar, numbering system or bidi isolation for this one message.
 * @publicApi
 */
export interface TranslateCallOptions extends FormatOptions {
  lang?: string;
}

/**
 * Makes the params argument to `t()`/`transform()` required exactly when
 * `TranslationParams<K>` resolves to a non-empty shape (a schema is
 * augmented and this key's message has interpolation/plural/select
 * placeholders). Stays optional both when no schema is augmented
 * (`TranslationParams<K>` falls back to `Record<string, unknown>`) and when
 * the key's message has no placeholders at all (`TranslationParams<K>`
 * resolves to an empty shape) - marking the parameter itself optional with
 * `params?:` let callers omit it unconditionally, regardless of what the
 * schema actually required.
 * @internal
 */
export type ParamsArgs<K extends TranslationKey, P = TranslationParams<K>> =
  Record<string, unknown> extends P
    ? [params?: P, options?: TranslateCallOptions]
    : [params: P, options?: TranslateCallOptions];
