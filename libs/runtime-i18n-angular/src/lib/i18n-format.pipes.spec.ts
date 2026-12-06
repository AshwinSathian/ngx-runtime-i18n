import {
  ChangeDetectionStrategy,
  Component,
  TransferState,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService } from './i18n.service';
import {
  I18nDatePipe,
  I18nMoneyPipe,
  I18nNumberPipe,
} from './i18n-format.pipes';
import { provideRuntimeI18n } from './provide-runtime-i18n';

@Component({
  standalone: true,
  imports: [I18nNumberPipe, I18nMoneyPipe, I18nDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p id="n">{{ amount | i18nNumber: '::.00' }}</p>
    <p id="m">
      {{
        deduction
          | i18nMoney
            : 'AED'
            : { currencySign: 'accounting', currencyDisplay: 'code' }
      }}
    </p>
    <p id="d">{{ at | i18nDate: '::Hm' }}</p>
    <p id="h">
      {{
        at
          | i18nDate
            : 'long'
            : { calendar: 'islamic-umalqura', numberingSystem: 'latn' }
      }}
    </p>
    <p id="e">{{ missing | i18nNumber }}</p>`,
})
class Host {
  amount = '1234567.5';
  deduction = '-625';
  at = new Date(Date.UTC(2026, 2, 1, 4, 30));
  missing = null;
}

describe('format pipes (G9)', () => {
  it('format with the active language and update when it changes', async () => {
    await TestBed.configureTestingModule({
      providers: [
        TransferState,
        provideRuntimeI18n(
          {
            defaultLang: 'en',
            supported: ['en', 'de', 'ar'],
            timeZone: 'Asia/Dubai',
            numberingSystem: { ar: 'arab' },
            fetchCatalog: async () => ({}),
          },
          { options: { autoDetect: false, storageKey: null } },
        ),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    const text = (id: string) =>
      (fixture.nativeElement.querySelector(`#${id}`).textContent as string)
        .replace(/[\u00a0\u202f]/g, ' ')
        .trim();
    const i18n = TestBed.inject(I18nService);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text('n')).toBe('1,234,567.50');
    expect(text('m')).toBe('(AED 625.00)');
    expect(text('d')).toBe('08:30');
    expect(text('h')).toBe('Ramadan 12, 1447 AH');
    expect(text('e')).toBe('');

    await i18n.setLang('de');
    fixture.detectChanges();
    expect(text('n')).toBe('1.234.567,50');
    expect(text('m')).toContain('625,00');

    await i18n.setLang('ar');
    fixture.detectChanges();
    expect(text('n')).toBe(
      new Intl.NumberFormat('ar', {
        numberingSystem: 'arab',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(1234567.5),
    );
  });
});
