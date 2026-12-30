import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogState } from '@angular/material/dialog';
import { dialogDismissalProvider } from './app.config';
import { DialogHeaderWidget } from './widgets/dialog-header.widget';
import { AppI18nService } from './services/app-i18n.service';

describe('Dialog dismissal', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [dialogDismissalProvider, { provide: AppI18nService, useValue: { t: () => 'Close' } }],
    });
  });

  function press(key: string, options: KeyboardEventInit = {}) {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
  }

  it('ignores backdrop clicks and modified keys but closes on Escape', () => {
    const ref = TestBed.inject(MatDialog).open(DialogHeaderWidget);
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    press('Enter');
    press('Escape', { shiftKey: true });
    expect(ref.getState()).toBe(MatDialogState.OPEN);
    press('Escape');
    expect(ref.getState()).not.toBe(MatDialogState.OPEN);
  });

  it('respects dialogs with their own close guards', () => {
    const ref = TestBed.inject(MatDialog).open(DialogHeaderWidget, { disableClose: true });
    press('Escape');
    expect(ref.getState()).toBe(MatDialogState.OPEN);
    ref.close();
  });
});
