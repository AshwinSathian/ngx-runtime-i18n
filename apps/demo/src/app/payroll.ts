import { ChangeDetectionStrategy, Component } from '@angular/core';
import { I18nDatePipe, I18nPipe } from '@ngx-runtime-i18n/angular';

/**
 * What an Arabic payroll screen needs: bidi-isolated Latin values, Dubai time
 * wherever the browser is, a Hijri date beside the Gregorian one, an accounting
 * deduction and Arabic plurals.
 */
@Component({
  selector: 'app-payroll',
  standalone: true,
  imports: [I18nPipe, I18nDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="payroll" data-testid="payroll">
      <h2>{{ 'payroll.title' | i18n }}</h2>
      <p data-testid="employee">{{ 'payroll.employee' | i18n: employee }}</p>
      <p data-testid="punch">{{ 'payroll.punch' | i18n: { at: punch } }}</p>
      <p data-testid="dates">
        {{ 'payroll.date' | i18n: { d: punch } }} ·
        <span data-testid="hijri">{{ punch | i18nDate: 'long' : hijri }}</span>
      </p>
      <p data-testid="deduction">
        {{ 'payroll.deduction' | i18n: { amount: deduction } }}
      </p>
      <ul data-testid="leave">
        @for (n of counts; track n) {
          <li>{{ 'payroll.leave' | i18n: { n: n } }}</li>
        }
      </ul>
      <div
        data-testid="mirror"
        style="display: flex; justify-content: space-between"
      >
        <span data-testid="mirror-start">{{ 'payroll.start' | i18n }}</span>
        <span data-testid="mirror-end">{{ 'payroll.end' | i18n }}</span>
      </div>
    </section>
  `,
})
export class Payroll {
  employee = {
    name: 'John Smith',
    code: 'EA-0001',
    iban: 'AE07 0331 2345 6789 0123 456',
  };
  /** 04:30 UTC: 08:30 in Dubai. */
  punch = new Date(Date.UTC(2026, 2, 1, 4, 30));
  /** Money stays a decimal string from the database to the screen. */
  deduction = '-625.00';
  hijri = { calendar: 'islamic-umalqura' };
  counts = [0, 1, 2, 3, 11, 100];
}
