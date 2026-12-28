import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { RemoveJellyfinDialog } from './remove-jellyfin.dialog';

describe('RemoveJellyfinDialog', () => {
  async function render(last: boolean, webhook: boolean) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [RemoveJellyfinDialog],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { name: 'Home', last, webhook } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(RemoveJellyfinDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, close, host: fixture.nativeElement as HTMLElement };
  }

  it('offers two direct actions and keeps history on Remove', async () => {
    const { host, close } = await render(true, false);
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('mat-dialog-actions button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Remove', 'Remove with history']);
    expect(host.querySelector('input')).toBeNull();
    expect(host.textContent).toContain('reconnect');
    expect(host.textContent).not.toContain('Deletion is permanent');
    expect(buttons.every((button) => button.classList.contains('danger-button'))).toBe(true);
    buttons[0].click();
    expect(close).toHaveBeenCalledWith({ removeWebhook: false, deleteHistory: false });
  });

  it('deletes history independently of the webhook choice', async () => {
    const { fixture, host, close } = await render(true, true);
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    fixture.detectChanges();
    host.querySelectorAll<HTMLButtonElement>('mat-dialog-actions button')[1].click();
    expect(close).toHaveBeenCalledWith({ removeWebhook: false, deleteHistory: true });
  });

  it('explains the follow-up sync without offering to delete history', async () => {
    const { host, close } = await render(false, false);
    expect(host.querySelector('input')).toBeNull();
    expect(host.textContent).toContain('remaining connections');
    expect(host.querySelector('mat-dialog-actions')?.textContent?.trim()).toBe('Remove');
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledWith();
  });
});
