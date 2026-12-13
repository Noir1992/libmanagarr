import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ArrWebhookApiService } from '../../../../services/arr-webhook-api.service';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { ArrWebhookStatus } from '../../../../interfaces/settings/arr-webhook-status';
import { ArrWebhookDialogComponent } from './arr-webhook-dialog.component';

describe('ArrWebhookDialogComponent', () => {
  let fixture: ComponentFixture<ArrWebhookDialogComponent>;
  const status = (): ArrWebhookStatus => ({
    configured: false,
    reachable: true,
    hasStoredIdentity: false,
    agentId: null,
    agentName: null,
    callbackMatches: false,
    ownershipConflict: false,
    eventNames: [],
    duplicates: 0,
    callbackUrl: null,
  });
  let api: {
    configure: ReturnType<typeof vi.fn<ArrWebhookApiService['configure']>>;
    remove: ReturnType<typeof vi.fn<ArrWebhookApiService['remove']>>;
  };
  let ref: { close: ReturnType<typeof vi.fn>; disableClose: boolean };

  async function create(mode: 'configure' | 'removeInstance' = 'configure', state = status()): Promise<void> {
    api = {
      configure: vi.fn<ArrWebhookApiService['configure']>().mockResolvedValue({ ...state, configured: true }),
      remove: vi.fn<ArrWebhookApiService['remove']>().mockResolvedValue(undefined),
    };
    ref = { close: vi.fn(), disableClose: false };
    await TestBed.configureTestingModule({
      imports: [ArrWebhookDialogComponent],
      providers: [
        AppI18nService,
        { provide: MAT_DIALOG_DATA, useValue: { kind: 'sonarr', instanceId: 's1', mode, status: state } },
        { provide: MatDialogRef, useValue: ref },
        { provide: ArrWebhookApiService, useValue: api },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ArrWebhookDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }
  function button(label: string): HTMLButtonElement {
    const result = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find((element) =>
      element.textContent?.includes(label),
    );
    if (!result) throw new Error(`Missing button: ${label}`);
    return result;
  }

  it('does not write anything before confirmation and sends the editable callback address', async () => {
    await create();
    expect(api.configure).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type=url]');
    input.value = 'http://app:8080';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button('Save').click();
    await fixture.whenStable();
    expect(api.configure).toHaveBeenCalledExactlyOnceWith('sonarr', 's1', 'http://app:8080', false);
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('keeps the dialog open after failure and permits a retry', async () => {
    await create();
    api.configure.mockRejectedValueOnce(new Error('Callback unreachable'));
    button('Save').click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('Callback unreachable');
    expect(ref.close).not.toHaveBeenCalled();
    expect(button('Save').disabled).toBe(false);
    button('Save').click();
    await fixture.whenStable();
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('removes a stored webhook only on the explicit remove action', async () => {
    await create('configure', { ...status(), hasStoredIdentity: true });
    expect(api.remove).not.toHaveBeenCalled();
    button('Remove').click();
    await fixture.whenStable();
    expect(api.remove).toHaveBeenCalledExactlyOnceWith('sonarr', 's1');
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('instance-only deletion returns a choice without altering ARR', async () => {
    await create('removeInstance');
    button('Remove only here').click();
    expect(ref.close).toHaveBeenCalledExactlyOnceWith('instanceOnly');
    expect(api.remove).not.toHaveBeenCalled();
    expect(api.configure).not.toHaveBeenCalled();
  });

  it('cancel performs no write', async () => {
    await create();
    button('Cancel').click();
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(api.configure).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
  });
});
