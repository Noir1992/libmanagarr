import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { of, Subject, throwError } from 'rxjs';
import { QueueAction, QueueOutcome, QueuePreview, QueueRowResult, QueueSelection } from '../../../interfaces/queue/queue-action';
import { QueueActionMonitor } from '../../../services/queue-action-monitor';
import { QueueApiService } from '../../../services/queue-api.service';
import { QueueImportTableComponent } from '../queue-import-table/queue-import-table.component';
import { entry, episodes, importFile, instance, options, sonarr } from '../testing/queue.fixtures';
import { QueueActionDialogComponent, QueueDialogData } from './queue-action-dialog.component';

const movie = { instance: instance({ entries: [entry()] }), queueIds: [1] };
const series = { instance: sonarr([entry({ seasonNumber: 1, episodeNumber: 1 })]), queueIds: [1] };
const success: QueueOutcome = { state: 'success', succeeded: [1], commandId: 77, imported: ['file-1'] };
const running: QueueOutcome = { state: 'running', succeeded: [], commandId: 77, imported: null };

function preview(overrides: Partial<QueuePreview> = {}): QueuePreview {
  return {
    token: 'preview',
    selected: [1],
    rows: [entry()],
    pending: false,
    files: [importFile()],
    fileNames: null,
    error: null,
    ...overrides,
  };
}

function conflict(code: string) {
  return throwError(() => new HttpErrorResponse({ status: 409, error: { code } }));
}

describe('QueueActionDialogComponent', () => {
  let fixture: ComponentFixture<QueueActionDialogComponent>;
  let root: HTMLElement;
  let pageDestroyed: boolean;
  const report = vi.fn<(result: QueueRowResult) => void>();
  const dialog = { close: vi.fn(), getState: vi.fn(), disableClose: false };
  const api = {
    preview: vi.fn<QueueApiService['preview']>(),
    check: vi.fn<QueueApiService['check']>(),
    episodes: vi.fn<QueueApiService['episodes']>(),
    confirm: vi.fn<QueueApiService['confirm']>(),
    status: vi.fn<QueueApiService['status']>(),
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    pageDestroyed = false;
    report.mockReset();
    dialog.close.mockReset();
    dialog.getState.mockReset().mockReturnValue(MatDialogState.OPEN);
    dialog.disableClose = false;
    api.preview.mockReset().mockReturnValue(of({ groups: [preview()], options }));
    api.episodes.mockReset().mockReturnValue(of(episodes));
    api.check.mockReset().mockReturnValue(of(preview({ token: 'checked' })));
    api.confirm.mockReset().mockReturnValue(of(success));
    api.status.mockReset().mockReturnValue(of(success));
  });

  afterEach(() => vi.useRealTimers());

  async function settle(ms = 0): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  async function render(action: QueueAction = 'import', selections: QueueSelection[] = [series]): Promise<void> {
    const lifetime: DestroyRef = {
      get destroyed() {
        return pageDestroyed;
      },
      onDestroy: vi.fn(),
    };
    const monitor = new QueueActionMonitor(api);
    vi.spyOn(monitor, 'report').mockImplementation(report);
    const data: QueueDialogData = { action, selections, lifetime, monitor };
    TestBed.configureTestingModule({
      imports: [QueueActionDialogComponent],
      providers: [
        { provide: QueueApiService, useValue: api },
        { provide: MatDialogRef, useValue: dialog },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    });
    fixture = TestBed.createComponent(QueueActionDialogComponent);
    root = fixture.nativeElement;
    fixture.detectChanges();
    await settle();
  }

  function button(selector = '.primary-button'): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>(selector)!;
  }

  function selectFile(): void {
    root.querySelector<HTMLInputElement>('tbody input')!.click();
    fixture.detectChanges();
  }

  it('only previews the download on open and shares one episode request across files', async () => {
    api.preview.mockReturnValue(of({ groups: [preview({ files: [importFile(), importFile('file-2')] })], options }));
    await render();
    expect(api.preview).toHaveBeenCalledExactlyOnceWith('import', series);
    expect(api.episodes).toHaveBeenCalledExactlyOnceWith('preview', 7);
    expect(button().textContent?.trim()).toBe('Import');
    expect(button().disabled).toBe(true);
    selectFile();
    expect(button().disabled).toBe(false);
    button('.close-button').click();
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(api.check).not.toHaveBeenCalled();
    expect(api.confirm).not.toHaveBeenCalled();
  });

  it('includes a single file without selection controls', async () => {
    await render();
    expect(root.querySelector('mat-checkbox')).toBeNull();
    expect(root.querySelector('.bulk-edit')).toBeNull();
    expect(button().disabled).toBe(false);
    button().click();
    await settle();
    expect(api.check).toHaveBeenCalledExactlyOnceWith('preview', [importFile().edit]);
  });

  it.each(['missingId', 'emptyFiles'] as const)('explains %s and prevents an empty import', async (error) => {
    api.preview.mockReturnValue(of({ groups: [preview({ files: [], token: null, error })], options: null }));
    await render();
    expect(root.querySelector('[role=alert]')?.textContent).toContain(error === 'missingId' ? 'No download ID' : 'no files');
    expect(button().disabled).toBe(true);
    expect(api.episodes).not.toHaveBeenCalled();
    expect(api.check).not.toHaveBeenCalled();
  });

  it.each([{ mediaId: 0 }, { qualityId: 0 }, { languageIds: [] }, { episodeIds: [] }])(
    'requires complete Sonarr assignments for %o',
    async (invalid) => {
      const file = importFile();
      Object.assign(file.edit, invalid);
      api.preview.mockReturnValue(of({ groups: [preview({ files: [file] })], options }));
      await render();
      expect(button().disabled).toBe(true);
      expect(api.check).not.toHaveBeenCalled();
    },
  );

  it('checks only the selected movie file and uses the replacement token exactly once', async () => {
    const file = importFile();
    file.edit.episodeIds = [];
    const sample = importFile('sample');
    api.preview
      .mockReturnValueOnce(of({ groups: [preview({ files: [file, sample] })], options }))
      .mockReturnValueOnce(of({ groups: [preview({ files: [sample], token: 'refreshed' })], options }));
    const check = new Subject<QueuePreview>();
    api.check.mockReturnValue(check);
    await render('import', [movie]);
    selectFile();
    const start = button();
    start.click();
    start.click();
    fixture.detectChanges();
    expect(start.disabled).toBe(true);
    expect(api.episodes).not.toHaveBeenCalled();
    expect(api.check).toHaveBeenCalledExactlyOnceWith('preview', [file.edit]);
    expect(api.confirm).not.toHaveBeenCalled();
    check.next(preview({ files: [file], token: 'new-token' }));
    await settle();
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith('new-token', {
      importMode: 'auto',
      blocklist: false,
      search: false,
      removeFromClient: false,
    });
    expect(report.mock.calls.map(([r]) => r.issue)).toEqual(['running', null]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(api.preview).toHaveBeenNthCalledWith(2, 'import', movie);
    expect(Array.from(root.querySelectorAll('td.filename > span'), (cell) => cell.textContent)).toEqual(['sample.mkv']);
    expect(root.querySelector('mat-checkbox')).toBeNull();
    expect(button().disabled).toBe(false);
  });

  it('does not send a command if the user closed the dialog during validation', async () => {
    const check = new Subject<QueuePreview>();
    api.check.mockReturnValue(check);
    await render();
    button().click();
    dialog.getState.mockReturnValue(MatDialogState.CLOSING);
    check.next(preview({ token: 'new' }));
    await settle();
    expect(api.confirm).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it.each([{ mediaId: 8 }, { episodeIds: [12] }, { episodeIds: [] }])(
    'shows changed assignments %o for review without starting a command',
    async (changes) => {
      const file = importFile();
      Object.assign(file.edit, changes);
      api.check.mockReturnValue(of(preview({ token: 'new', files: [file] })));
      await render();
      button().click();
      await settle();
      expect(root.querySelector('[role=alert]')?.textContent).toContain('Check the file selection');
      expect(api.confirm).not.toHaveBeenCalled();
      expect(dialog.close).not.toHaveBeenCalled();
      expect(api.episodes.mock.calls).toEqual(
        changes.mediaId
          ? [
              ['preview', 7],
              ['new', 8],
            ]
          : [['preview', 7]],
      );
    },
  );

  it.each([
    { token: null, error: null },
    { token: 'invalid', error: 'invalid' },
  ] as const)('rejects unusable check results %o', async (result) => {
    api.check.mockReturnValue(of(preview(result)));
    await render();
    button().click();
    await settle();
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    expect(api.confirm).not.toHaveBeenCalled();
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('allows another check after a temporary failure without submitting the first attempt', async () => {
    api.check.mockReturnValueOnce(throwError(() => new Error('offline')));
    await render();
    button().click();
    await settle();
    expect(api.confirm).not.toHaveBeenCalled();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Unable to verify');
    button().click();
    await settle();
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(dialog.close).toHaveBeenCalledOnce();
  });

  it('drops old episodes immediately and ignores late responses after another series change', async () => {
    const late = new Subject<typeof episodes>();
    api.episodes.mockReturnValueOnce(of(episodes)).mockReturnValueOnce(late);
    await render();
    const table: QueueImportTableComponent = fixture.debugElement.query(By.directive(QueueImportTableComponent)).componentInstance;
    const file = table.files()[0];
    file.edit.mediaId = 8;
    table.seriesChanged.emit(file);
    fixture.detectChanges();
    expect(file.edit.episodeIds).toEqual([]);
    expect(file.episodes).toEqual([]);
    expect(button().disabled).toBe(true);
    file.edit.mediaId = 7;
    table.seriesChanged.emit(file);
    await settle();
    late.next([{ id: 88, name: 'Wrong series', season: 1 }]);
    await settle();
    expect(file.episodes).toEqual(episodes);
    expect(file.loadingEpisodes).toBe(false);
    expect(api.episodes).toHaveBeenCalledTimes(2);
  });

  it('retries failed episode lookups on reselection and skips stale errors', async () => {
    const late = new Subject<typeof episodes>();
    api.episodes.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(late);
    await render();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Unable to verify');
    const table: QueueImportTableComponent = fixture.debugElement.query(By.directive(QueueImportTableComponent)).componentInstance;
    const file = table.files()[0];
    file.edit.mediaId = 8;
    table.seriesChanged.emit(file);
    file.edit.mediaId = 7;
    table.seriesChanged.emit(file);
    late.error(new Error('old response'));
    await settle();
    expect(root.querySelector('[role=alert]')).toBeNull();
    expect(api.episodes.mock.calls).toEqual([
      ['preview', 7],
      ['preview', 8],
      ['preview', 7],
    ]);
    expect(file.episodes).toEqual(episodes);
  });

  it('refreshes an expired check and includes the single file again', async () => {
    api.check.mockReturnValue(conflict('changed'));
    await render();
    button().click();
    await settle();
    expect(button().disabled).toBe(true);
    expect(api.confirm).not.toHaveBeenCalled();
    button('.secondary-button').click();
    await settle();
    expect(api.preview).toHaveBeenCalledTimes(2);
    expect(api.episodes).toHaveBeenCalledTimes(2);
    expect(root.querySelector('mat-checkbox')).toBeNull();
    expect(button().disabled).toBe(false);
  });

  it('monitors a confirmed command after navigation without updating the closed dialog', async () => {
    api.confirm.mockReturnValue(of(running));
    await render();
    button().click();
    await settle();
    pageDestroyed = true;
    await settle(4000);
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(api.status).toHaveBeenCalledExactlyOnceWith('checked');
    expect(report).toHaveBeenLastCalledWith({ ...series, issue: null });
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('does not send remaining cancellations after navigation away from the queue', async () => {
    const first = new Subject<QueueOutcome>();
    api.preview.mockReturnValue(
      of({ groups: [preview({ files: [] }), preview({ token: 'second', selected: [2], files: [] })], options: null }),
    );
    api.confirm.mockReturnValue(first);
    await render('cancel', [{ ...movie, queueIds: [1, 2] }]);
    button('.danger-button').click();
    pageDestroyed = true;
    first.next(success);
    await settle();
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(report.mock.calls.map(([r]) => r.queueIds)).toEqual([[1], [1]]);
  });

  it('keeps controls locked and only closes after the command succeeds', async () => {
    api.confirm.mockReturnValue(of(running));
    api.status.mockReturnValueOnce(of(running));
    await render();
    const start = button();
    expect(button('.close-button').closest('.dialog-header')).toBeTruthy();
    expect(start.disabled).toBe(false);
    start.click();
    await settle();
    expect(button()).toBe(start);
    expect(start.disabled).toBe(true);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(start.querySelector('.button-content > span')?.textContent?.trim()).toBe('Import');
    expect(start.querySelector('app-feedback-icon .spinning')).not.toBeNull();
    expect(start.getAttribute('aria-busy')).toBe('true');
    expect(root.querySelector('tbody .assignment button:disabled')).not.toBeNull();
    await settle(2000);
    expect(api.status).toHaveBeenCalledExactlyOnceWith('checked');
    expect(dialog.close).not.toHaveBeenCalled();
    await settle(2000);
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(report).toHaveBeenLastCalledWith({ ...series, issue: null });
  });

  it.each([0, 504])('reconciles an uncertain confirmation (%i) by status only', async (status) => {
    api.confirm.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
    api.status.mockReturnValueOnce(conflict('busy'));
    await render();
    button().click();
    await settle(4000);
    expect(api.status).toHaveBeenCalledTimes(2);
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(dialog.close).toHaveBeenCalledOnce();
  });

  it('stops polling after four consecutive read failures and leaves the error visible', async () => {
    api.confirm.mockReturnValue(of(running));
    api.status.mockReturnValue(throwError(() => new Error('offline')));
    await render();
    button().click();
    await settle(12000);
    expect(api.status).toHaveBeenCalledTimes(4);
    expect(report).toHaveBeenLastCalledWith({ ...series, issue: 'unavailable' });
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Unable to verify');
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it.each(['failed', 'unconfirmed'] as const)('keeps the result visible for a %s import', async (state) => {
    api.confirm.mockReturnValue(of(running));
    api.status.mockReturnValue(of({ ...success, state, succeeded: [], imported: [] }));
    await render();
    button().click();
    await settle(2000);
    expect(report).toHaveBeenLastCalledWith({ ...series, issue: state });
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('shows all affected episodes and removes a pack once with safe defaults', async () => {
    const rows = [1, 2, 3].map((episodeNumber) => entry({ queueId: episodeNumber, seasonNumber: 1, episodeNumber }));
    api.preview.mockReturnValue(of({ groups: [preview({ rows, files: [], fileNames: ['one.mkv', 'two.mkv'] })], options: null }));
    await render('cancel');
    expect(root.querySelectorAll('.affected > div')).toHaveLength(3);
    expect(root.querySelectorAll('.affected .warning')).toHaveLength(2);
    expect(Array.from(root.querySelectorAll('li'), (li) => li.textContent)).toEqual(['one.mkv', 'two.mkv']);
    const remove = button('.danger-button');
    remove.click();
    remove.click();
    await settle();
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith('preview', {
      removeFromClient: true,
      blocklist: false,
      search: false,
      importMode: null,
    });
    expect(dialog.close).toHaveBeenCalledOnce();
  });

  it('clears search when blocklisting is turned off and allows keeping the download', async () => {
    api.preview.mockReturnValue(of({ groups: [preview({ files: [] })], options: null }));
    await render('cancel');
    const [client, blocklist, search] = root.querySelectorAll<HTMLButtonElement>('mat-slide-toggle button');
    expect(search.disabled).toBe(true);
    client.click();
    blocklist.click();
    fixture.detectChanges();
    expect(search.disabled).toBe(false);
    search.click();
    fixture.detectChanges();
    expect(search.getAttribute('aria-checked')).toBe('true');
    blocklist.click();
    fixture.detectChanges();
    expect(search.disabled).toBe(true);
    expect(search.getAttribute('aria-checked')).toBe('false');
    button('.danger-button').click();
    await settle();
    expect(api.confirm).toHaveBeenCalledWith('preview', { removeFromClient: false, blocklist: false, search: false, importMode: null });
  });

  it('handles waiting releases individually without client removal or search', async () => {
    const groups = [1, 2].map((id) =>
      preview({ token: 'pending-' + id, pending: true, selected: [id], files: [], rows: [entry({ queueId: id })] }),
    );
    api.preview.mockReturnValue(of({ groups, options: null }));
    api.confirm.mockReturnValueOnce(of(success)).mockReturnValueOnce(of({ ...success, succeeded: [2] }));
    await render('cancel', [{ ...movie, queueIds: [1, 2] }]);
    const [client, , search] = root.querySelectorAll<HTMLButtonElement>('mat-slide-toggle button');
    expect(client.disabled).toBe(true);
    expect(search.disabled).toBe(true);
    button('.danger-button').click();
    await settle();
    expect(api.confirm.mock.calls).toEqual(
      ['pending-1', 'pending-2'].map((token) => [token, { removeFromClient: false, blocklist: false, search: false, importMode: null }]),
    );
    expect(dialog.close).toHaveBeenCalledOnce();
  });

  it('keeps a failed preview separate from a successful removal on another instance', async () => {
    const offline = {
      instance: instance({ instanceId: 'offline', entries: [entry({ releaseTitle: null, mediaTitle: null }), entry({ queueId: 2 })] }),
      queueIds: [1],
    };
    api.preview
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of({ groups: [preview({ rows: [entry({ releaseTitle: null })], files: [] })], options: null }));
    await render('cancel', [offline, movie]);
    expect(Array.from(root.querySelectorAll('li'), (li) => li.textContent)).toEqual(['#1', 'Sample Movie']);
    button('.danger-button').click();
    await settle();
    expect(api.confirm).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith({ ...offline, issue: 'unavailable' });
    expect(report).toHaveBeenCalledWith({ ...movie, issue: null });
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('passes explicit blocklist and search only for active downloads', async () => {
    const groups = [preview({ files: [] }), preview({ token: 'pending', pending: true, files: [], selected: [2] })];
    api.preview.mockReturnValue(of({ groups, options: null }));
    api.confirm.mockReturnValueOnce(of(success)).mockReturnValueOnce(of({ ...success, succeeded: [2] }));
    await render('cancel', [{ ...movie, queueIds: [1, 2] }]);
    const [, blocklist, search] = root.querySelectorAll<HTMLButtonElement>('mat-slide-toggle button');
    blocklist.click();
    fixture.detectChanges();
    search.click();
    fixture.detectChanges();
    button('.danger-button').click();
    await settle();
    expect(api.confirm.mock.calls).toEqual([
      ['preview', { removeFromClient: true, blocklist: true, search: true, importMode: null }],
      ['pending', { removeFromClient: false, blocklist: true, search: false, importMode: null }],
    ]);
  });

  it('reports a partial result against the right queue ids without closing', async () => {
    const selection = { ...series, queueIds: [1, 2, 3] };
    api.preview.mockReturnValue(of({ groups: [preview({ selected: selection.queueIds, files: [] })], options: null }));
    api.confirm.mockReturnValue(of({ ...success, succeeded: [1, 3] }));
    await render('cancel', [selection]);
    button('.danger-button').click();
    await settle();
    expect(report).toHaveBeenCalledWith({ ...series, queueIds: [1, 3], issue: null });
    expect(report).toHaveBeenCalledWith({ ...series, queueIds: [2], issue: 'unconfirmed' });
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('keeps failures scoped to their instance and refreshes only unsuccessful rows', async () => {
    const second = { instance: instance({ instanceId: 'other', entries: [entry()] }), queueIds: [1] };
    api.preview.mockImplementation((_action, selection) =>
      of({ groups: [preview({ token: selection.instance.instanceId, files: [] })], options: null }),
    );
    api.confirm.mockReturnValueOnce(conflict('changed')).mockReturnValueOnce(of(success));
    await render('cancel', [movie, second]);
    button('.danger-button').click();
    await settle();
    expect(report).toHaveBeenCalledWith({ ...movie, issue: 'changed' });
    expect(report).toHaveBeenCalledWith({ ...second, issue: null });
    expect(dialog.close).not.toHaveBeenCalled();
    button('.secondary-button').click();
    await settle();
    expect(api.preview).toHaveBeenCalledTimes(3);
    expect(api.preview).toHaveBeenLastCalledWith('cancel', movie);
  });
});
