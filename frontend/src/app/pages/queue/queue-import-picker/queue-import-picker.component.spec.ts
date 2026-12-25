import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSelectHarness } from '@angular/material/select/testing';
import { episodes, options } from '../testing/queue.fixtures';
import { QueueImportPickerComponent, QueuePickerData } from './queue-import-picker.component';

describe('QueueImportPickerComponent', () => {
  let fixture: ComponentFixture<QueueImportPickerComponent>;
  let root: HTMLElement;
  const close = vi.fn();

  function render(overrides: Partial<QueuePickerData> = {}): void {
    close.mockReset();
    const data: QueuePickerData = { label: 'Episodes', options: episodes, selected: [], multiple: true, ...overrides };
    TestBed.configureTestingModule({
      imports: [QueueImportPickerComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    fixture = TestBed.createComponent(QueueImportPickerComponent);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  function search(term: string): void {
    const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function choose(index: number): void {
    root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[index].click();
    fixture.detectChanges();
  }

  it('immediately returns the selected id for a single-value field', () => {
    render({ options: options.qualities, multiple: false, selected: [4] });
    const choices = root.querySelectorAll<HTMLButtonElement>('button.choice');
    expect(choices[0].getAttribute('aria-pressed')).toBe('true');
    choices[1].click();
    expect(close).toHaveBeenCalledExactlyOnceWith([5]);
  });

  it('requires a value and discards uncommitted changes when cancelled', () => {
    const selected = [1];
    render({ options: options.languages, selected });
    choose(0);
    expect(root.querySelector<HTMLButtonElement>('.primary-button')!.disabled).toBe(true);
    choose(1);
    root.querySelector<HTMLButtonElement>('.cancel-button')!.click();
    expect(selected).toEqual([1]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(close.mock.calls[0][0]).toBeFalsy();
  });

  it('searches the whole library, resets paging and shows empty results', async () => {
    const media = Array.from({ length: 135 }, (_, id) => ({ id, name: 'Movie ' + id }));
    render({ options: media, multiple: false });
    await fixture.whenStable();
    const choices = () => root.querySelectorAll('button[aria-pressed]');
    expect(choices()).toHaveLength(100);
    search('  MOVIE 134 ');
    expect(choices()).toHaveLength(1);
    expect(choices()[0].textContent).toContain('Movie 134');
    search('nothing');
    expect(root.querySelector('[role=status]')?.textContent).toContain('No matches');
    search('');
    root.querySelector<HTMLButtonElement>('button.choice:not([aria-pressed])')!.click();
    fixture.detectChanges();
    expect(choices()).toHaveLength(135);
    search('movie');
    expect(choices()).toHaveLength(100);
  });

  it('prevents applying an incomplete episode list without dropping preview IDs', () => {
    const selected = [11, 12];
    render({ episodeSelection: true, options: episodes.filter((option) => option.id !== 12), selected });
    expect(root.querySelector('[role=alert]')?.textContent).toContain('IDs 12');
    const checkboxes = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(checkboxes.length).toBeGreaterThan(0);
    for (const checkbox of checkboxes) expect(checkbox.disabled).toBe(true);
    const apply = root.querySelector<HTMLButtonElement>('.primary-button')!;
    expect(apply.disabled).toBe(true);
    apply.click();
    expect(close).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.cancel-button')!.click();
    expect(close.mock.calls[0][0]).toBeUndefined();
    expect(selected).toEqual([11, 12]);
  });

  it('keeps hidden selections when filtering by season and episode title', async () => {
    render({ episodeSelection: true, selected: [11] });
    await fixture.whenStable();
    const season = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatSelectHarness);
    expect(await season.getValueText()).toBe('All seasons');
    await season.clickOptions({ text: 'Season 2' });
    expect(root.querySelectorAll('mat-checkbox')).toHaveLength(2);
    search('fin');
    expect(root.querySelector('mat-checkbox')?.textContent).toContain('Finale');
    choose(0);
    await season.clickOptions({ text: 'All seasons' });
    root.querySelector<HTMLButtonElement>('app-search-clear button')!.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('mat-checkbox')).toHaveLength(4);
    root.querySelector<HTMLButtonElement>('.primary-button')!.click();
    expect(close).toHaveBeenCalledExactlyOnceWith([11, 22]);
  });

  it('previews equal episode groups in ARR order and rejects uneven assignments', () => {
    render({ episodeFiles: ['one.mkv', 'two.mkv'] });
    const apply = root.querySelector<HTMLButtonElement>('.primary-button')!;
    choose(3);
    expect(apply.disabled).toBe(true);
    choose(1);
    choose(2);
    expect(apply.disabled).toBe(true);
    choose(0);
    const plan = Array.from(root.querySelectorAll('.episode-plan > div'), (row) => row.textContent?.trim());
    expect(plan).toEqual(['one.mkv → 1x01 · Pilot, 1x02 · Bridge', 'two.mkv → 2x01 · Return, 2x02 · Finale']);
    apply.click();
    expect(close).toHaveBeenCalledExactlyOnceWith([11, 12, 21, 22]);
  });
});
