import {
  intlPluralResolver,
  type PluralResolver,
} from '@ngx-runtime-i18n/core';

/**
 * The {@link PluralResolver} `provideRuntimeI18n()` installs: core's `Intl.PluralRules`
 * resolver, cardinal for `plural` and ordinal for `selectordinal`. Before 3.1 this used
 * Angular's `getLocalePluralCase`, which needed locale data loaded for every language and
 * applied cardinal rules to `selectordinal`. Shared with `provideRuntimeI18nTesting()`
 * so tests and production resolve plurals identically.
 * @internal
 */
export function createCldrPluralResolver(): PluralResolver {
  return intlPluralResolver;
}
