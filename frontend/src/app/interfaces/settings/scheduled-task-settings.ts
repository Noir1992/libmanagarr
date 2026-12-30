import { SettingsIntervalUnit } from './settings-interval-unit';
import { SettingsScheduleMode } from './settings-schedule-mode';

export interface ScheduledTaskSettings {
  lastAttempt?: { startedAt: string; succeeded: boolean; durationMs: number } | null;
  taskKey: string;
  revision: number;
  canDisable: boolean;
  canRunManually: boolean;
  enabled: boolean;
  readOnly: boolean;
  scheduleMode: SettingsScheduleMode;
  intervalUnit: SettingsIntervalUnit;
  intervalValue: number;
  timeHour: number;
  timeMinute: number;
  everyNDays: number;
  lastRunAt: string | Date | null;
  nextRunAt: string | Date | null;
}
