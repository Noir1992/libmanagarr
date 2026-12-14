import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { SeerrWebhookApiService, SeerrWebhookStatus } from '../../../../services/seerr-webhook-api.service';
import { SeerrWebhookDialog } from './seerr-webhook-dialog';

describe('SeerrWebhookDialog', () => {
  let fixture: ComponentFixture<SeerrWebhookDialog>;
  let status: SeerrWebhookStatus;
  const ref = { close: vi.fn(), disableClose: false };
  const api = { configure: vi.fn(), remove: vi.fn() };
  beforeEach(async () => {
    status = { configured: false, foreignConfiguration: true, callbackUrl: null, reachable: true };
    ref.close.mockReset();
    ref.disableClose = false;
    api.configure.mockReset();
    api.remove.mockReset();
    await TestBed.configureTestingModule({
      imports: [SeerrWebhookDialog],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: status },
        { provide: MatDialogRef, useValue: ref },
        { provide: SeerrWebhookApiService, useValue: api },
        AppI18nService,
      ],
    }).compileComponents();
  });
  const buttons = (): HTMLButtonElement[] => [...fixture.nativeElement.querySelectorAll('button')];
  const button = (text: string): HTMLButtonElement => buttons().find((value) => value.textContent?.includes(text))!;

  function expectVisibleDisabledCancel(): void {
    const cancel = button('Cancel');
    const previousTheme = document.documentElement.dataset['theme'];
    const probe = document.createElement('span');
    probe.style.color = 'var(--theme-text)';
    document.body.append(probe);
    try {
      for (const theme of ['light', 'dark']) {
        document.documentElement.dataset['theme'] = theme;
        const style = getComputedStyle(cancel);
        expect(cancel.disabled).toBe(true);
        expect(cancel.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(style.display).not.toBe('none');
        expect(style.visibility).toBe('visible');
        expect(Number(style.opacity)).toBeGreaterThan(0);
        expect(style.color).toBe(getComputedStyle(probe).color);
      }
    } finally {
      probe.remove();
      if (previousTheme === undefined) delete document.documentElement.dataset['theme'];
      else document.documentElement.dataset['theme'] = previousTheme;
    }
  }

  it('shows the foreign-hook warning before any write and saves only after confirmation', async () => {
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
      'Saving replaces any existing webhook configuration',
    );
    expect(api.configure).not.toHaveBeenCalled();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.value = 'http://app:8080';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    api.configure.mockResolvedValue({ ...status, configured: true });
    button('Save').click();
    await fixture.whenStable();
    expect(api.configure).toHaveBeenCalledWith('http://app:8080/api/seerr/events');
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('keeps the dialog editable when Seerr rejects setup', async () => {
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    api.configure.mockRejectedValue(new Error('unreachable'));
    button('Save').click();
    await fixture.whenStable();
    expect(ref.close).not.toHaveBeenCalled();
    expect(button('Save').disabled).toBe(false);
    expect(ref.disableClose).toBe(false);
    expect(fixture.nativeElement.querySelector('[role="alert"].error')?.textContent).toContain('unreachable');
  });

  it('disables an owned hook only after the disable button is confirmed', async () => {
    status.configured = true;
    status.foreignConfiguration = false;
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(api.remove).not.toHaveBeenCalled();
    api.remove.mockResolvedValue(undefined);
    button('Remove').click();
    await fixture.whenStable();
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('uses the ARR dialog texts, controls and button styles', async () => {
    status.configured = true;
    status.foreignConfiguration = false;
    status.callbackUrl = 'http://app:8080/base/api/seerr/events';
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Edit webhook');
    expect(root.textContent).toContain('LibManagarr adds a Webhook connection to this instance.');
    expect(root.textContent).toContain('Settings → Notifications → Webhook');
    expect(root.querySelector('.callback-label label')?.textContent).toBe('Callback base address');
    expect(root.querySelector('.callback-label app-info-icon')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('input')?.value).toBe('http://app:8080/base');
    expect(root.querySelector('.interval-hint')?.textContent).toContain('every 60 seconds');
    expect(button('Cancel').classList.contains('cancel-button')).toBe(true);
    expect(button('Save').classList.contains('secondary-button')).toBe(true);
    expect(button('Save').classList.contains('mdc-button--outlined')).toBe(true);
    expect(button('Remove').classList.contains('danger-button')).toBe(true);
    expect(button('Remove').classList.contains('mdc-button--unelevated')).toBe(true);
    const removeBounds = button('Remove').getBoundingClientRect();
    const removeLabelBounds = button('Remove').querySelector('.button-content')!.getBoundingClientRect();
    expect(
      Math.abs((removeBounds.left + removeBounds.right) / 2 - (removeLabelBounds.left + removeLabelBounds.right) / 2),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs((removeBounds.top + removeBounds.bottom) / 2 - (removeLabelBounds.top + removeLabelBounds.bottom) / 2),
    ).toBeLessThanOrEqual(1);
    expect(getComputedStyle(root.querySelector('input')!).boxSizing).toBe('border-box');
  });

  it('warns when setting up a webhook and omits the delivery disclaimer', async () => {
    status.foreignConfiguration = false;
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Seerr supports only one webhook configuration');
    expect(fixture.nativeElement.textContent).not.toContain('Configured means the settings were saved.');
  });

  it.each([true, false])('hides the replacement warning when editing an owned webhook (enabled=%s)', async (enabled) => {
    status.configured = enabled;
    status.hasWebhook = true;
    status.foreignConfiguration = false;
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.foreign-warning')).toBeNull();
  });

  it.each([false, true])('uses actual ownership for the dialog title and remove action (exists=%s)', async (exists) => {
    status.configured = false;
    status.hasWebhook = exists;
    status.callbackUrl = 'http://old/api/seerr/events';
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('h2').textContent.trim()).toBe(exists ? 'Edit webhook' : 'Set up webhook');
    expect(button('Remove') !== undefined).toBe(exists);
  });

  it('cancels without writing or removing a webhook', async () => {
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    button('Cancel').click();
    expect(ref.close).toHaveBeenCalledTimes(1);
    expect(api.configure).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('shows loading only during a mutation and prevents edits or dismissal until it finishes', async () => {
    status.configured = true;
    let finish!: (value: SeerrWebhookStatus) => void;
    api.configure.mockReturnValue(
      new Promise<SeerrWebhookStatus>((resolve) => {
        finish = resolve;
      }),
    );
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.spinning')).toBeNull();
    button('Save').click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input').readOnly).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    expectVisibleDisabledCancel();
    expect(button('Remove').disabled).toBe(true);
    expect(button('Save').disabled).toBe(true);
    expect(button('Save').querySelector('.spinning')).not.toBeNull();
    expect(button('Remove').querySelector('.spinning')).toBeNull();
    expect(ref.disableClose).toBe(true);
    expect(ref.close).not.toHaveBeenCalled();
    finish({ ...status, configured: true });
    await expect.poll(() => ref.close.mock.calls.length).toBe(1);
    expect(ref.disableClose).toBe(false);
  });

  it('keeps save available for retry when the initial status was unreachable', async () => {
    status.reachable = false;
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('could not be reached');
    expect(button('Save').disabled).toBe(false);
  });

  it('shows the removal indicator in Remove while Save stays idle', async () => {
    status.configured = true;
    let finish!: () => void;
    api.remove.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    fixture = TestBed.createComponent(SeerrWebhookDialog);
    await fixture.whenStable();
    button('Remove').click();
    await fixture.whenStable();
    expect(button('Remove').querySelector('.spinning')).not.toBeNull();
    expect(button('Save').querySelector('.spinning')).toBeNull();
    expect(button('Remove').disabled).toBe(true);
    expect(button('Save').disabled).toBe(true);
    expectVisibleDisabledCancel();
    expect(ref.disableClose).toBe(true);
    finish();
    await expect.poll(() => ref.close.mock.calls.length).toBe(1);
    expect(fixture.componentInstance['busy']()).toBe(false);
    expect(ref.disableClose).toBe(false);
  });

  it.each(['invalid', 'ftp://app', 'http://app?key=value', 'http://app#fragment', 'http://user:pass@app'])(
    'rejects invalid callback base %s before writing',
    async (value) => {
      fixture = TestBed.createComponent(SeerrWebhookDialog);
      await fixture.whenStable();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      button('Save').click();
      await fixture.whenStable();
      expect(api.configure).not.toHaveBeenCalled();
      expect(ref.close).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('[role="alert"].error')?.textContent).toContain('absolute HTTP(S) base address');
    },
  );
});
