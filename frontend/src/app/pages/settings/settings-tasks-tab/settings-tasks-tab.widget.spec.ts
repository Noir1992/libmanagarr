import { formatAppDate } from '../../../utils/format-app-date';
import { signal } from '@angular/core';
import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ScheduledTaskSettings } from '../../../interfaces/settings/scheduled-task-settings';
import { AppI18nService } from '../../../services/app-i18n.service';
import { AppSettingsService } from '../../../services/app-settings.service';
import { ScheduledTaskService, ScheduledTaskState } from '../../../services/scheduled-task.service';
import { SettingsTasksTabWidget } from './settings-tasks-tab.widget';

describe('SettingsTasksTabWidget', () => {
  let fixture: ComponentFixture<SettingsTasksTabWidget>;
  const task = (taskKey: string, readOnly = false): ScheduledTaskSettings => ({
    taskKey,
    revision: 0,
    canDisable: true,
    canRunManually: true,
    enabled: true,
    readOnly,
    scheduleMode: 'Interval',
    intervalUnit: 'Hour',
    intervalValue: 1,
    timeHour: 0,
    timeMinute: 0,
    everyNDays: 1,
    lastRunAt: null,
    nextRunAt: null,
  });
  let service: Pick<ScheduledTaskService, 'tasks' | 'states' | 'loading' | 'loadError' | 'load' | 'save' | 'run'>;
  let dialog: Record<'open', MockInstance>;
  const tasks = signal<ScheduledTaskSettings[]>([]);
  const states = signal<Record<string, ScheduledTaskState>>({});

  beforeEach(async () => {
    states.set({});
    tasks.set([task('arrDataSync'), task('cleanup', true), task('thirdTask')]);
    service = {
      tasks,
      states,
      loading: signal(false),
      loadError: signal(null),
      load: vi.fn().mockResolvedValue(undefined),
      save: vi.fn().mockResolvedValue(undefined),
      run: vi.fn().mockResolvedValue(undefined),
    };
    dialog = {
      open: vi.fn<MatDialog['open']>(),
    };
    dialog.open.mockReturnValue({ afterClosed: () => of(true) } as never);
    await TestBed.configureTestingModule({
      imports: [SettingsTasksTabWidget],
      providers: [
        {
          provide: AppI18nService,
          useValue: {
            t: (key: string) =>
              ({
                'settings.tasks.dataSync.title': 'Data sync',
                'settings.tasks.cleanup.title': 'Cleanup',
              })[key] ?? key,
          },
        },
        {
          provide: AppSettingsService,
          useValue: {
            formatDate: (value: string | number | Date, format = 'mediumDate') => formatAppDate(value, format, 'en-US'),
            localeId: () => 'en-US',
          },
        },
        { provide: ScheduledTaskService, useValue: service },
        { provide: MatDialog, useValue: dialog },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SettingsTasksTabWidget);
    await fixture.whenStable();
  });

  it('allows toggling webhook checks only while idle', async () => {
    const row = task('webhookCheck');
    tasks.set([row]);
    fixture.detectChanges();
    await fixture.whenStable();
    const toggle = fixture.nativeElement.querySelector('mat-slide-toggle button') as HTMLButtonElement;
    states.set({ webhookCheck: { running: true } });
    await fixture.whenStable();
    expect(toggle.disabled).toBe(true);
    await fixture.componentInstance['toggleTaskEnabledAsync'](row, false);
    expect(service.save).not.toHaveBeenCalled();
    states.set({});
    await fixture.whenStable();
    expect(toggle.disabled).toBe(false);
    toggle.click();
    expect(service.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ...row, enabled: false }));
  });

  it('respects tasks that cannot be disabled', async () => {
    const row = { ...task('fixed'), canDisable: false };
    tasks.set([row]);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('mat-slide-toggle')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.task-actions > button')).toHaveLength(2);
    await fixture.componentInstance['toggleTaskEnabledAsync'](row, false);
    expect(service.save).not.toHaveBeenCalled();
  });

  it('renders all server tasks with a readable fallback and server capabilities', () => {
    const element = fixture.nativeElement as HTMLElement;
    const rows = element.querySelectorAll('tr.mat-mdc-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Cleanup');
    expect(rows[1].textContent).toContain('Data sync');
    expect(rows[2].textContent).toContain('third Task');
    expect(element.querySelectorAll('mat-slide-toggle')).toHaveLength(2);
    expect(element.querySelectorAll('.task-actions > button')).toHaveLength(5);
    expect(service.load).toHaveBeenCalledTimes(1);
  });

  it('runs cleanup manually while keeping its schedule read-only', async () => {
    const row = (fixture.nativeElement as HTMLElement).querySelectorAll('tr.mat-mdc-row')[0];
    const buttons = row.querySelectorAll<HTMLButtonElement>('.task-actions > button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain('play_arrow');
    expect(row.querySelector('mat-slide-toggle')).toBeNull();
    buttons[0].click();
    await fixture.whenStable();
    expect(service.run).toHaveBeenCalledExactlyOnceWith('cleanup');
    expect(service.save).not.toHaveBeenCalled();

    states.set({ cleanup: { running: true } });
    await fixture.whenStable();
    expect(row.querySelector('.task-actions button')).toBeNull();
    expect(row.querySelectorAll('.task-actions [role="progressbar"]')).toHaveLength(1);
  });

  it('updates and runs the selected third task', async () => {
    const third = service.tasks()[2];
    await fixture.componentInstance['toggleTaskEnabledAsync'](third, false);
    expect(service.save).toHaveBeenCalledExactlyOnceWith({ ...third, enabled: false });
    await fixture.componentInstance['runTaskNowAsync'](third);
    expect(service.run).toHaveBeenCalledExactlyOnceWith('thirdTask');
    const activeDialog = fixture.debugElement.injector.get(MatDialog);
    vi.spyOn(activeDialog, 'open').mockReturnValue({ afterClosed: () => of(true) } as never);
    await fixture.componentInstance['openTaskEditorAsync'](third);
    expect(activeDialog.open).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ data: third }));
  });

  it('keeps play hidden through progress and success, but only disables editing while running', async () => {
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('tr.mat-mdc-row');
    const actions = rows[1].querySelector('.task-actions')!;
    const edit = actions.querySelector<HTMLButtonElement>('.task-edit')!;
    const play = actions.querySelector<HTMLButtonElement>('button:not(.task-edit)')!;
    const playBox = play.getBoundingClientRect();

    states.set({ arrDataSync: { running: true } });
    await fixture.whenStable();
    expect(actions.textContent).not.toContain('play_arrow');
    expect(actions.querySelectorAll('.spinning')).toHaveLength(1);
    const progress = actions.querySelector('[role="progressbar"]')!.getBoundingClientRect();
    expect(progress.left + progress.width / 2).toBeCloseTo(playBox.left + playBox.width / 2, 0);
    expect(edit.disabled).toBe(true);
    expect(rows[1].querySelector('mat-slide-toggle button')?.hasAttribute('disabled')).toBe(true);
    expect(rows[2].querySelectorAll('.task-actions button:enabled')).toHaveLength(2);

    states.set({ arrDataSync: { success: true } });
    await fixture.whenStable();
    expect(actions.querySelector('[role="progressbar"]')).toBeNull();
    expect(actions.querySelector('.success')).not.toBeNull();
    expect(actions.textContent).not.toContain('play_arrow');
    expect(edit.disabled).toBe(false);

    states.set({ arrDataSync: { success: false } });
    fixture.detectChanges();
    expect(actions.querySelector('.success')).toBeNull();
    expect(actions.textContent).toContain('play_arrow');
  });

  it('restores task actions alongside an error after a failed run', async () => {
    states.set({ arrDataSync: { error: 'Task conflict' } });
    await fixture.whenStable();
    const actions = (fixture.nativeElement as HTMLElement).querySelectorAll('.task-actions')[1];
    expect(actions.querySelectorAll('button:enabled')).toHaveLength(2);
    expect(actions.textContent).toContain('Task conflict');
  });
  it.each([
    [true, 0, '0 ms'],
    [false, 1200, '1 s 200 ms'],
    [true, 3661000, '1 h 1 min 1 s'],
  ] as const)('shows attempt status %s and duration %d', (succeeded, durationMs, label) => {
    tasks.set([{ ...task('cleanup'), lastAttempt: { startedAt: '2026-01-01T10:00:00Z', succeeded, durationMs } }]);
    fixture.detectChanges();
    const status = fixture.nativeElement.querySelector(succeeded ? '.task-success' : '.task-failed');
    expect(status.textContent.trim()).toBe(succeeded ? 'settings.tasks.success' : 'settings.tasks.failed');
    expect(status.classList.contains(succeeded ? 'task-failed' : 'task-success')).toBe(false);
    expect(status.parentElement.textContent).toContain(label);
  });
});
