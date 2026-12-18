import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DestroyRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ImportSuggestion, QueueAction, QueuePreview } from '../../interfaces/queue/queue-action';
import { QueueInstanceStatus } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { QueueActionDialog, QueueDialogData } from './queue-action-dialog';

const actions = '/api/queue/actions';
const options = {
  media: [
    { id: 1, name: 'First' },
    { id: 2, name: 'Second' },
  ],
  qualities: [{ id: 3, name: 'HD' }],
  languages: [{ id: 4, name: 'English' }],
};
function file(fileId: string): ImportSuggestion {
  return { name: fileId + '.mkv', reasons: [], edit: { fileId, mediaId: 1, episodeIds: [11], qualityId: 3, languageIds: [4], releaseGroup: '' } };
}
function group(overrides: Partial<QueuePreview> = {}): QueuePreview {
  return { token: 'preview', rows: [], selected: [1], files: [], pending: false, error: null, ...overrides };
}

describe('QueueActionDialog', () => {
  let fixture: ComponentFixture<QueueActionDialog>;
  let http: HttpTestingController;
  let root: HTMLElement;
  let instance: QueueInstanceStatus;
  const report = vi.fn<QueueDialogData['report']>();
  const dialog = { disableClose: false };

  function open(action: QueueAction, application: QueueInstanceStatus['application'] = 'Radarr', queueIds = [1]) {
    instance = { instanceId: 'main', name: 'Main', application, entries: [], loaded: true, stale: false, error: null, fetchedAt: null };
    TestBed.configureTestingModule({
      imports: [QueueActionDialog],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: dialog },
        { provide: AppI18nService, useValue: { t: (key: string) => key } },
        {
          provide: MAT_DIALOG_DATA,
          deps: [DestroyRef],
          useFactory: (lifetime: DestroyRef): QueueDialogData => ({
            action,
            selections: [{ instance, queueIds }],
            lifetime,
            report,
          }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QueueActionDialog);
    root = fixture.nativeElement;
    fixture.detectChanges();
    const preview = post('/preview');
    expect(preview.request.body).toEqual({ action, application, instanceId: 'main', queueIds });
    return preview;
  }

  function post(path: string) {
    return http.expectOne({ method: 'POST', url: actions + path });
  }

  async function render() {
    await new Promise(requestAnimationFrame);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function button(selector: string) {
    return root.querySelector<HTMLButtonElement>(selector)!;
  }

  function select(select: HTMLSelectElement, index: number) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  afterEach(() => {
    vi.useRealTimers();
    report.mockClear();
    dialog.disableClose = false;
    http.verify();
  });

  it('checks only selected files, shares episode lookups and submits the updated Sonarr proposal', async () => {
    const first = file('pilot');
    open('import', 'Sonarr').flush({ groups: [group({ files: [first, file('extra')] })], options });
    await Promise.resolve();
    http.expectOne({ method: 'GET', url: actions + '/preview/episodes/1' }).flush([{ id: 11, name: 'Pilot' }]);
    await render();
    expect(root.textContent).toContain('Pilot');
    expect(button('.check').disabled).toBe(true);
    root.querySelector('input')!.click();
    fixture.detectChanges();
    expect(button('.confirm').disabled).toBe(true);
    button('.check').click();
    const check = post('/preview/check');
    expect(check.request.body).toEqual([first.edit]);
    check.flush(group({ token: 'checked', files: [{ ...first, reasons: ['Already on disk'] }] }));
    await render();
    expect(root.textContent).toContain('Already on disk');
    select(root.querySelector('mat-dialog-actions select')!, 1);
    button('.confirm').click();
    expect(dialog.disableClose).toBe(true);
    expect(report).toHaveBeenCalledWith({ instance, queueIds: [1], issue: 'running' });
    const confirm = post('/checked/confirm');
    expect(confirm.request.body).toEqual({ blocklist: false, search: false, importMode: 'copy' });
    confirm.flush({ state: 'success', succeeded: [1], imported: ['pilot'] });
    await render();
    expect(dialog.disableClose).toBe(false);
    expect(report).toHaveBeenLastCalledWith({ instance, queueIds: [1], issue: null });
    expect(root.querySelector('.confirm')).toBeNull();
  });

  it('clears stale episode assignments when the series changes and requires a new check', async () => {
    const files = [file('pilot')];
    open('import', 'Sonarr').flush({ groups: [group({ files })], options });
    await Promise.resolve();
    http.expectOne(actions + '/preview/episodes/1').flush([{ id: 11, name: 'Pilot' }]);
    await render();
    root.querySelector('input')!.click();
    fixture.detectChanges();
    button('.check').click();
    post('/preview/check').flush(group({ token: 'checked', files }));
    await render();
    expect(button('.confirm').disabled).toBe(false);
    const [media, episodes] = root.querySelectorAll('fieldset select');
    select(media as HTMLSelectElement, 2);
    http.expectOne(actions + '/checked/episodes/2').flush([{ id: 22, name: 'Finale' }]);
    await render();
    expect(button('.confirm').disabled).toBe(true);
    expect(button('.check').disabled).toBe(true);
    select(episodes as HTMLSelectElement, 0);
    button('.check').click();
    const recheck = post('/checked/check');
    expect(recheck.request.body).toEqual([{ ...file('pilot').edit, mediaId: 2, episodeIds: [22] }]);
    recheck.flush({ code: 'changed' }, { status: 409, statusText: 'Conflict' });
    await render();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('queue.changed');
    expect(button('.check').disabled).toBe(true);
  });

  it('reports partial results and refreshes only the queue IDs that still need confirmation', async () => {
    open('cancel', 'Radarr', [1, 2, 3]).flush({
      groups: [group({ selected: [1, 2] }), group({ selected: [3], token: null, error: 'changed' })],
    });
    await render();
    const [blocklist, search] = root.querySelectorAll('input');
    expect(search.disabled).toBe(true);
    blocklist.click();
    await render();
    expect(search.disabled).toBe(false);
    search.click();
    fixture.detectChanges();
    button('.confirm').click();
    const confirm = post('/preview/confirm');
    expect(confirm.request.body).toEqual({ blocklist: true, search: true, importMode: null });
    confirm.flush({ state: 'unconfirmed', succeeded: [1] });
    await render();
    expect(report).toHaveBeenCalledWith({ instance, queueIds: [1], issue: null });
    expect(report).toHaveBeenCalledWith({ instance, queueIds: [2], issue: 'unconfirmed' });
    expect(report).toHaveBeenCalledWith({ instance, queueIds: [3], issue: 'changed' });
    button('mat-dialog-actions button').click();
    const refresh = post('/preview');
    expect(refresh.request.body.queueIds).toEqual([2, 3]);
    refresh.flush({ groups: [group({ selected: [2, 3], pending: true })] });
    await render();
    expect(root.querySelectorAll('input')).toHaveLength(1);
    expect(button('.confirm').disabled).toBe(false);
  });

  it('keeps unavailable previews read-only', async () => {
    open('cancel').flush(null, { status: 503, statusText: 'Unavailable' });
    await render();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('queue.unavailable');
    expect(button('.confirm').disabled).toBe(true);
    expect(report).not.toHaveBeenCalled();
  });

  it('polls after a lost response without submitting the action twice', async () => {
    open('cancel').flush({ groups: [group()] });
    await render();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    button('.confirm').click();
    post('/preview/confirm').flush(null, { status: 504, statusText: 'Gateway timeout' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(dialog.disableClose).toBe(false);
    http.expectOne({ method: 'GET', url: actions + '/preview' }).flush(null, { status: 503, statusText: 'Unavailable' });
    await vi.advanceTimersByTimeAsync(2000);
    http.expectOne({ method: 'GET', url: actions + '/preview' }).flush({ state: 'success', succeeded: [1] });
    await render();
    expect(report).toHaveBeenLastCalledWith({ instance, queueIds: [1], issue: null });
  });
  it('stops polling after four consecutive errors and leaves the failed selection available for retry', async () => {
    open('cancel').flush({ groups: [group({ token: 'job' })] });
    await render();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    button('.confirm').click();
    post('/job/confirm').flush({ state: 'running', succeeded: [], commandId: 99 });
    for (let attempt = 0; attempt < 4; attempt++) {
      await vi.advanceTimersByTimeAsync(2000);
      http.expectOne({ method: 'GET', url: actions + '/job' }).flush(null, { status: 503, statusText: 'Unavailable' });
    }
    await vi.advanceTimersByTimeAsync(2000);
    await render();
    expect(report).toHaveBeenLastCalledWith({ instance, queueIds: [1], issue: 'unavailable' });
    expect(root.querySelector('[role=alert]')?.textContent).toContain('queue.unavailable');
  });
});
