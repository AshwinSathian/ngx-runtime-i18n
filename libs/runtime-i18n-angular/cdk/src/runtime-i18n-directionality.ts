import { Directionality } from '@angular/cdk/bidi';
import {
  effect,
  inject,
  Injectable,
  Injector,
  OnDestroy,
  Provider,
  untracked,
} from '@angular/core';
import { I18nService } from '@ngx-runtime-i18n/angular';

type Dir = 'ltr' | 'rtl';

/**
 * A CDK `Directionality` that follows `I18nService.dir()`. CDK's own reads `dir` from
 * the document once, at startup, so overlays, menus, sliders and steppers opened after
 * a switch to Arabic would still lay out left to right.
 * @publicApi
 */
@Injectable()
export class RuntimeI18nDirectionality
  extends Directionality
  implements OnDestroy
{
  private readonly i18n = inject(I18nService);
  private readonly watch = effect(
    () => {
      const dir = this.i18n.dir();
      untracked(() => this.apply(dir));
    },
    { injector: inject(Injector) },
  );

  constructor() {
    super();
    this.apply(this.i18n.dir(), false);
  }

  private apply(dir: Dir, emit = true): void {
    if (this.value === dir) return;
    // CDK 19+ keeps the value in a writable `valueSignal` behind a `value` getter;
    // older CDK has a plain `value` field.
    const self = this as unknown as {
      valueSignal?: { set(v: Dir): void };
      value: Dir;
    };
    if (self.valueSignal) self.valueSignal.set(dir);
    else self.value = dir;
    if (emit) this.change.emit(dir);
  }

  override ngOnDestroy(): void {
    this.watch.destroy();
    super.ngOnDestroy();
  }
}

/**
 * Replaces CDK's `Directionality` with one that follows the active language.
 * Add next to `provideRuntimeI18n()`; needs `@angular/cdk`.
 *
 * @example
 * providers: [provideRuntimeI18n(...), provideRuntimeI18nDirectionality()]
 * @publicApi
 */
export function provideRuntimeI18nDirectionality(): Provider[] {
  return [{ provide: Directionality, useClass: RuntimeI18nDirectionality }];
}
