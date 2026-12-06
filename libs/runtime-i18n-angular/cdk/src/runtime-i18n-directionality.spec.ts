import { Directionality } from '@angular/cdk/bidi';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { Component, TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, provideRuntimeI18n } from '@ngx-runtime-i18n/angular';
import { provideRuntimeI18nDirectionality } from './runtime-i18n-directionality';

@Component({ standalone: true, template: '<p>menu</p>' })
class Menu {}

describe('provideRuntimeI18nDirectionality (G1)', () => {
  beforeEach(async () => {
    document.documentElement.removeAttribute('dir');
    await TestBed.configureTestingModule({
      providers: [
        TransferState,
        provideRuntimeI18n(
          {
            defaultLang: 'en',
            supported: ['en', 'ar'],
            fetchCatalog: async () => ({}),
          },
          { options: { autoDetect: false, storageKey: null } },
        ),
        provideRuntimeI18nDirectionality(),
      ],
    }).compileComponents();
  });

  it('follows the active language and emits change', async () => {
    const dir = TestBed.inject(Directionality);
    const changes: string[] = [];
    dir.change.subscribe((d) => changes.push(d));
    expect(dir.value).toBe('ltr');

    await TestBed.inject(I18nService).setLang('ar');
    TestBed.tick();
    expect(dir.value).toBe('rtl');
    expect(changes).toEqual(['rtl']);
  });

  it('mirrors a CDK overlay opened after switching to Arabic', async () => {
    const overlay = TestBed.inject(Overlay);
    const before = overlay.create();
    before.attach(new ComponentPortal(Menu));
    expect(before.getDirection()).toBe('ltr');
    expect(before.hostElement.getAttribute('dir')).toBe('ltr');
    before.dispose();

    await TestBed.inject(I18nService).setLang('ar');
    TestBed.tick();
    const after = overlay.create();
    after.attach(new ComponentPortal(Menu));
    expect(after.getDirection()).toBe('rtl');
    expect(after.hostElement.getAttribute('dir')).toBe('rtl');
    after.dispose();
  });
});
