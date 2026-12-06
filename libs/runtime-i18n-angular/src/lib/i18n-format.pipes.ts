import { Pipe, PipeTransform, inject } from '@angular/core';
import type { FormatOptions } from '@ngx-runtime-i18n/core';
import { I18nService } from './i18n.service';

/**
 * Re-formats only when an input or the active language changes. Impure, like
 * `I18nPipe`, because `DatePipe`/`DecimalPipe`/`CurrencyPipe` bind to `LOCALE_ID`,
 * which is fixed at bootstrap and ignores a runtime language switch.
 */
abstract class FormatPipe {
  protected i18n = inject(I18nService);
  private last?: { args: unknown[]; lang: string; out: string };

  protected memo(args: unknown[], run: () => string): string {
    const lang = this.i18n.lang();
    const l = this.last;
    if (
      l &&
      l.lang === lang &&
      l.args.length === args.length &&
      l.args.every((a, i) => a === args[i])
    )
      return l.out;
    const out = run();
    this.last = { args, lang, out };
    return out;
  }
}

/**
 * Formats a number, bigint or numeric string for the active language.
 * `style` is an ICU skeleton or `Intl.NumberFormatOptions`.
 *
 * @example
 * {{ hours | i18nNumber:'::.0#' }}
 * @publicApi
 */
@Pipe({ name: 'i18nNumber', standalone: true, pure: false })
export class I18nNumberPipe extends FormatPipe implements PipeTransform {
  transform(
    value: unknown,
    style?: string | Intl.NumberFormatOptions,
    options?: FormatOptions,
  ): string {
    if (value == null || value === '') return '';
    return this.memo([value, style, options], () =>
      this.i18n.formatNumber(value, style, options),
    );
  }
}

/**
 * Formats money in `currency`. A decimal string (`'12500.00'`) is formatted exactly.
 *
 * @example
 * {{ deduction | i18nMoney:'AED':{ currencySign: 'accounting' } }}
 * @publicApi
 */
@Pipe({ name: 'i18nMoney', standalone: true, pure: false })
export class I18nMoneyPipe extends FormatPipe implements PipeTransform {
  transform(
    value: unknown,
    currency: string,
    style?: Intl.NumberFormatOptions,
    options?: FormatOptions,
  ): string {
    if (value == null || value === '') return '';
    return this.memo([value, currency, style, options], () =>
      this.i18n.formatMoney(value, currency, style, options),
    );
  }
}

/**
 * Formats a `Date` or epoch milliseconds for the active language, in the configured
 * time zone and calendar. `style` is `short|medium|long|full`, an ICU skeleton, or
 * `Intl.DateTimeFormatOptions`; `options` overrides the zone or calendar.
 *
 * @example
 * {{ punch | i18nDate:'::Hm' }}
 * {{ today | i18nDate:'long':{ calendar: 'islamic-umalqura' } }}
 * @publicApi
 */
@Pipe({ name: 'i18nDate', standalone: true, pure: false })
export class I18nDatePipe extends FormatPipe implements PipeTransform {
  transform(
    value: unknown,
    style?: string | Intl.DateTimeFormatOptions,
    options?: FormatOptions,
  ): string {
    if (value == null || value === '') return '';
    return this.memo([value, style, options], () =>
      this.i18n.formatDate(value, style ?? 'medium', options),
    );
  }
}
