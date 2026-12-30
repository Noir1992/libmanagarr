import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { ScheduledTaskService } from '../../../../services/scheduled-task.service';
import { TaskEditorDialogComponent } from './task-editor-dialog.component';

describe('TaskEditorDialogComponent', () => {
  let fixture: ComponentFixture<TaskEditorDialogComponent>;
  let dialogRefSpy: Record<'close', MockInstance>;
  let settingsServiceSpy: Record<'save', MockInstance>;

  const states = signal<Record<string, { running: boolean }>>({});

  beforeEach(async () => {
    states.set({});
    dialogRefSpy = {
      close: vi.fn<MatDialogRef<TaskEditorDialogComponent>['close']>(),
    };
    settingsServiceSpy = {
      save: vi.fn<ScheduledTaskService['save']>(),
    };
    settingsServiceSpy.save.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [TaskEditorDialogComponent],
      providers: [
        { provide: MatDialogRef, useValue: dialogRefSpy },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            taskKey: 'thirdTask',
            revision: 3,
            canDisable: true,
            canRunManually: true,
            enabled: true,
            readOnly: false,
            scheduleMode: 'Interval',
            intervalUnit: 'Hour',
            intervalValue: 1,
            timeHour: 0,
            timeMinute: 0,
            everyNDays: 1,
            lastRunAt: '2026-05-25T10:00:00Z',
            nextRunAt: null,
          },
        },
        {
          provide: AppI18nService,
          useValue: {
            t: (key: string) =>
              ({
                'settings.tasks.scheduleMode.label': 'Schedule type',
                'settings.tasks.scheduleMode.label.info': 'Schedule type info',
                'settings.tasks.intervalValue': 'Interval value',
                'settings.tasks.intervalValue.info': 'Interval value info',
                'settings.tasks.intervalUnit.label': 'Interval unit',
                'settings.tasks.intervalUnit.label.info': 'Interval unit info',
                'settings.tasks.timeHour': 'Hour',
                'settings.tasks.timeHour.info': 'Hour info',
                'settings.tasks.timeMinute': 'Minute',
                'settings.tasks.timeMinute.info': 'Minute info',
                'settings.tasks.everyNDays': 'Every X days',
                'settings.tasks.everyNDays.info': 'Every X days info',
                'common.info': 'info',
              })[key] ?? key,
          },
        },
        { provide: ScheduledTaskService, useValue: { ...settingsServiceSpy, states } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskEditorDialogComponent);
  });

  it('locks a pending toggle if a task starts while editing and restores it afterwards', async () => {
    fixture.detectChanges();
    const dialog = fixture.componentInstance;
    const enabled = dialog['taskForm'].controls.enabled;
    enabled.setValue(false);
    states.set({ thirdTask: { running: true } });
    fixture.detectChanges();
    expect(enabled.disabled).toBe(true);
    await dialog['save']();
    expect(settingsServiceSpy.save).not.toHaveBeenCalled();
    states.set({});
    fixture.detectChanges();
    expect(enabled.enabled).toBe(true);
    await dialog['save']();
    expect(settingsServiceSpy.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ enabled: false }));
  });

  it('hides the switch and keeps the task enabled when saving a new schedule', async () => {
    TestBed.inject(MAT_DIALOG_DATA).canDisable = false;
    const view = TestBed.createComponent(TaskEditorDialogComponent);
    view.detectChanges();
    expect(view.nativeElement.querySelector('mat-slide-toggle')).toBeNull();
    expect(view.nativeElement.querySelector('label[for="task-enabled"]')).toBeNull();
    view.componentInstance['taskForm'].controls.intervalValue.setValue(6);
    await view.componentInstance['save']();
    expect(settingsServiceSpy.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ enabled: true, intervalValue: 6 }));
  });

  it('should only save when the user clicks save', async () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#task-enabled')).not.toBeNull();
    fixture.componentInstance['taskForm'].controls.intervalValue.setValue(3);
    expect(settingsServiceSpy.save).not.toHaveBeenCalled();

    await fixture.componentInstance['save']();

    expect(settingsServiceSpy.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ taskKey: 'thirdTask', revision: 3, intervalValue: 3 }),
    );
    expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
  });

  it('should close without saving when canceled', () => {
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.close-button').click();

    expect(settingsServiceSpy.save).not.toHaveBeenCalled();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
  });
});
