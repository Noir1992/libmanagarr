import { TestBed } from '@angular/core/testing';
import { DownloadActivityWidget } from './download-activity.widget';
import { AppI18nService } from '../../services/app-i18n.service';
import { DownloadState } from '../../interfaces/library/download-activity';

describe('DownloadActivityWidget', () => {
  it.each<[DownloadState, string]>([
    ['loading', 'Downloading'],
    ['completed', 'Downloaded'],
    ['upgraded', 'Upgraded'],
    ['manualIntervention', 'Manual action required'],
    ['stale', 'Status unknown'],
  ])('renders %s with its matching label and explanatory tooltip', async (state, label) => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', { state, observedAt: '2026-12-11T12:00:00Z', correlated: true });
    await fixture.whenStable();
    const badge = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
    expect(badge.textContent).toBe(label);
    expect(badge.dataset['state']).toBe(state);
    expect(badge.title).toContain(state === 'stale' ? '24 hours' : 'Last observed download activity');
    TestBed.inject(AppI18nService).setLanguage('de');
    await fixture.whenStable();
    expect(badge.textContent).not.toBe(label);
  });

  it('does not claim a status when no observation exists', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    await fixture.whenStable();
    const badge = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
    expect(badge.dataset['state']).toBeUndefined();
    expect(badge.title).toBe('');
  });
});
