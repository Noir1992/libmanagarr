import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { By } from '@angular/platform-browser';
import { episodes, importFile, options } from '../testing/queue.fixtures';
import { FileChoice, QueueImportTableComponent } from './queue-import-table.component';

describe('QueueImportTableComponent', () => {
  let fixture: ComponentFixture<QueueImportTableComponent>;
  let table: QueueImportTableComponent;
  let files: FileChoice[];
  let root: HTMLElement;
  const open = vi.fn();
  const changed = vi.fn();
  const seriesChanged = vi.fn();

  beforeEach(() => {
    open.mockReset();
    changed.mockReset();
    seriesChanged.mockReset();
    TestBed.configureTestingModule({
      imports: [QueueImportTableComponent],
      providers: [{ provide: MatDialog, useValue: { open } }],
    });
    fixture = TestBed.createComponent(QueueImportTableComponent);
    table = fixture.componentInstance;
    root = fixture.nativeElement;
    files = ['one', 'two', 'three'].map((id) => ({ ...importFile(id), selected: false, episodes }));
    fixture.componentRef.setInput('files', files);
    fixture.componentRef.setInput('series', true);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('disabled', false);
    table.changed.subscribe(changed);
    table.seriesChanged.subscribe(seriesChanged);
    fixture.detectChanges();
  });

  function select(index: number): void {
    root.querySelectorAll<HTMLInputElement>('tbody input')[index].click();
    fixture.detectChanges();
  }

  function returnValues(ids?: number[]): void {
    open.mockReturnValue({ beforeClosed: () => of(ids) });
  }

  it('renders one warning icon per rejected file with all reasons and a singular episode header', () => {
    files[0].reasons.push('Too small');
    files[1].reasons = [];
    fixture.componentRef.setInput('files', [...files]);
    fixture.detectChanges();
    const icons = fixture.debugElement.queryAll(By.directive(InfoIconWidget));
    expect(icons).toHaveLength(2);
    const warning = icons[0].componentInstance as InfoIconWidget;
    expect(warning.iconName()).toBe('warning');
    expect(warning.tone()).toBe('warning');
    expect(warning.messageText()).toBe('Not a Custom Format\nToo small');
    expect(root.querySelector('td.filename > span')?.textContent).toBe('one.mkv');
    expect(Array.from(root.querySelectorAll('th'), (th) => th.textContent?.trim())).toEqual([
      '',
      'File',
      'Series',
      'Episode',
      'Quality',
      'Languages',
    ]);
  });

  it('tracks the select-all checkbox and prevents edits while locked', () => {
    const all = root.querySelector<HTMLInputElement>('thead input')!;
    select(0);
    expect(all.indeterminate).toBe(true);
    all.click();
    fixture.detectChanges();
    expect(table.selectedCount).toBe(3);
    expect(all.indeterminate).toBe(false);
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(root.querySelector('input:enabled')).toBeNull();
    expect(root.querySelector('.assignment button:enabled')).toBeNull();
    table.editSelected('mediaId');
    expect(open).not.toHaveBeenCalled();
  });

  it('edits a single movie without selecting it or changing other files', () => {
    fixture.componentRef.setInput('series', false);
    fixture.detectChanges();
    expect(table.columns()).toEqual(['mediaId', 'qualityId', 'languageIds']);
    expect(root.querySelector('th:nth-child(3)')?.textContent).toBe('Movie');
    returnValues([8]);
    root.querySelector<HTMLButtonElement>('.assignment button')!.click();
    fixture.detectChanges();
    expect(files.map((f) => f.edit.mediaId)).toEqual([8, 7, 7]);
    expect(table.selectedCount).toBe(0);
    expect(changed).toHaveBeenCalledOnce();
    expect(seriesChanged).not.toHaveBeenCalled();
  });

  it('does not open a bulk picker for an empty selection or unknown field', () => {
    table.editSelected('qualityId');
    select(0);
    table.editSelected('fileId');
    expect(open).not.toHaveBeenCalled();
  });

  it('disallows bulk episode editing for different series or incomplete episode lists', () => {
    select(0);
    select(1);
    files[1].edit.mediaId = 8;
    table.editSelected('episodeIds');
    files[1].edit.mediaId = 7;
    files[1].loadingEpisodes = true;
    table.editSelected('episodeIds');
    files[1].loadingEpisodes = false;
    files[1].episodes = [];
    table.editSelected('episodeIds');
    expect(open).not.toHaveBeenCalled();
  });

  it('splits episodes in table order and ignores partial groups', () => {
    select(2);
    select(0);
    changed.mockClear();
    returnValues([11, 12, 21]);
    table.editSelected('episodeIds');
    expect(changed).not.toHaveBeenCalled();
    expect(open.mock.calls[0][1].data.episodeFiles).toEqual(['one.mkv', 'three.mkv']);
    returnValues([11, 12, 21, 22]);
    table.editSelected('episodeIds');
    expect(files.map((f) => f.edit.episodeIds)).toEqual([[11, 12], [11], [21, 22]]);
  });

  it('only reloads episodes for files whose series actually changed', () => {
    files[1].edit.mediaId = 8;
    select(0);
    select(1);
    returnValues([8]);
    table.editSelected('mediaId');
    expect(open.mock.calls[0][1].data.selected).toEqual([]);
    expect(seriesChanged).toHaveBeenCalledExactlyOnceWith(files[0]);
    expect(files.map((f) => f.edit.mediaId)).toEqual([8, 8, 7]);
  });

  it('treats a cancelled picker or reordered language set as unchanged', () => {
    files[0].edit.languageIds = [1, 2];
    select(0);
    changed.mockClear();
    returnValues();
    table.editSelected('qualityId');
    returnValues([2, 1]);
    table.editSelected('languageIds');
    expect(changed).not.toHaveBeenCalled();
    expect(files[0].edit.qualityId).toBe(4);
    expect(files[0].edit.languageIds).toEqual([1, 2]);
  });

  it('copies the languages to the selected files only, without sharing mutable arrays', () => {
    select(0);
    select(2);
    returnValues([1, 2]);
    table.editSelected('languageIds');
    expect(files.map((f) => f.edit.languageIds)).toEqual([[1, 2], [1], [1, 2]]);
    expect(files[0].edit.languageIds).not.toBe(files[2].edit.languageIds);
  });

  it('ignores a picker result that arrives after the table was locked', () => {
    const closing = new Subject<number[]>();
    open.mockReturnValue({ beforeClosed: () => closing });
    select(0);
    table.editSelected('qualityId');
    fixture.componentRef.setInput('disabled', true);
    closing.next([5]);
    closing.complete();
    expect(files[0].edit.qualityId).toBe(4);
  });

  it('shows confirmation only on selected files and identifies unconfirmed ones', () => {
    select(0);
    select(1);
    fixture.componentRef.setInput('imported', ['one']);
    fixture.detectChanges();
    const results = root.querySelectorAll('[role=status]');
    expect(results).toHaveLength(2);
    expect(results[0].textContent).toContain('Successful');
    expect(results[1].textContent).toContain('could not be verified');
  });
});
