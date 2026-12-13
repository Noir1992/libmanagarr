import { formatDate, registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import localeFr from '@angular/common/locales/fr';
import { AppSettingsService } from '../../services/app-settings.service';
import { TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { DownloadActivityWidget } from './download-activity.widget';
import { AppI18nService } from '../../services/app-i18n.service';
import { DownloadState } from '../../interfaces/library/download-activity';

describe('DownloadActivityWidget', () => {
  it.each<[DownloadState, string]>([
    ['queued', 'Queued'],
    ['loading', 'Downloading'],
    ['importPending', 'Waiting to import'],
    ['importing', 'Importing'],
    ['importBlocked', 'Import blocked'],
    ['manualIntervention', 'Manual action required'],
    ['stale', 'Status unknown'],
  ])('renders %s with its matching label and explanatory tooltip', async (state, label) => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', { state, observedAt: '2026-12-11T12:00:00Z', correlated: true });
    await fixture.whenStable();
    const badge = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
    const visibleLabel = state === 'importBlocked' || state === 'manualIntervention' ? 'Import problem' : label;
    expect(badge.querySelector('.download-activity-label')?.textContent?.trim()).toBe(visibleLabel);
    expect(badge.hasAttribute('title')).toBe(false);
    const info = badge.querySelector<HTMLButtonElement>('app-info-icon button');
    expect(badge.dataset['state']).toBe(state);
    const expectedHint =
      state === 'stale' ? `${label}\nNo confirmation received for 24 hours. The current download status is unknown.` : label;
    expect(info?.getAttribute('aria-label') ?? null).toBe(state === 'loading' ? null : expectedHint);
    TestBed.inject(AppI18nService).setLanguage('de');
    await fixture.whenStable();
    expect(badge.querySelector('.download-activity-label')?.textContent).not.toBe(label);
  });

  it.each([false, true])('opens the shared tooltip without activating its containing card (iconOnly: %s)', async (iconOnly) => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', {
      state: 'queued',
      observedAt: '2026-12-11T12:00:00Z',
      correlated: true,
      queue: { status: 'delay', delayedUntil: '2026-12-12T20:30:00Z', messages: ['Delay profile'] },
    });
    await fixture.whenStable();
    fixture.componentRef.setInput('iconOnly', iconOnly);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const onClick = vi.fn();
    const onKeydown = vi.fn();
    host.addEventListener('click', onClick);
    host.addEventListener('keydown', onKeydown);
    const label = host.querySelector('.download-activity-label') as HTMLElement;
    const button = host.querySelector('app-info-icon button') as HTMLButtonElement;
    expect(label?.textContent?.trim() ?? null).toBe(iconOnly ? null : 'Queued');
    expect(label?.getAttribute('title') ?? null).toBeNull();
    expect(button.closest('.download-activity')?.getAttribute('title')).toBeNull();
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    button.click();
    await fixture.whenStable();
    const tooltip = TestBed.inject(OverlayContainer).getContainerElement().querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toContain('Delayed until');
    expect(tooltip?.textContent).toContain('Reason: Delay profile');
    expect(onClick).not.toHaveBeenCalled();
    expect(onKeydown).not.toHaveBeenCalled();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it.each([
    ['importPending', 'Waiting to import', 'hourglass_top'],
    ['importing', 'Importing', 'drive_file_move'],
    ['importBlocked', 'Import blocked', 'warning'],
  ] as const)('shows %s with a stationary episode icon and import reasons behind the info icon', async (state, label, symbol) => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    const reason = 'Not a Custom Format upgrade. New: (31000) do not improve on Existing: (31001)';
    fixture.componentRef.setInput('activity', {
      state,
      observedAt: '2026-12-11T12:00:00Z',
      correlated: true,
      queue: { status: 'completed', trackedDownloadState: 'importPending', trackedDownloadStatus: 'warning', messages: [reason] },
    });
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.download-activity-label')?.textContent?.trim()).toBe(state === 'importBlocked' ? 'Import problem' : label);
    expect(host.querySelector('app-info-icon button')?.getAttribute('aria-label')).toBe(`${label}\nReason: ${reason}`);
    fixture.componentRef.setInput('iconOnly', true);
    await fixture.whenStable();
    expect(host.querySelector('app-info-icon button')?.getAttribute('aria-label')).toBe(label);
    expect(host.querySelector('.material-symbols-outlined')?.textContent?.trim()).toBe(symbol);
    expect(host.querySelector('.spinning')).toBeNull();
  });

  it('renders a waiting icon without the downloading animation', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', { state: 'queued', observedAt: '2026-12-11T12:00:00Z', correlated: true });
    fixture.componentRef.setInput('iconOnly', true);
    await fixture.whenStable();
    const icon = fixture.nativeElement.querySelector('app-info-icon button') as HTMLElement;
    expect(icon.getAttribute('aria-label')).toBe('Queued');
    expect(icon.textContent?.trim()).toBe('schedule');
    expect(icon.querySelector('.spinning')).toBeNull();
  });

  it.each([
    ['en', 'Queued', 'Paused', 'Delayed', 'Delayed until', 'Reason:', 'en-US'],
    ['de', 'In Warteschlange', 'Pausiert', 'Verzögert', 'Verzögert bis', 'Grund:', 'de'],
    ['fr', 'En attente', 'En pause', 'Différé', 'Différé jusqu’au', 'Motif :', 'fr'],
  ] as const)(
    'shows localized queue context and delay deadline in %s',
    async (language, queued, paused, delayed, until, reason, locale) => {
      const fixture = TestBed.createComponent(DownloadActivityWidget);
      TestBed.inject(AppI18nService).setLanguage(language);
      registerLocaleData(localeDe);
      registerLocaleData(localeFr);
      vi.spyOn(TestBed.inject(AppSettingsService), 'localeId').mockReturnValue(locale);
      fixture.componentRef.setInput('iconOnly', true);
      const deadline = '2026-12-12T20:30:00Z';
      for (const [status, label] of [
        ['queued', queued],
        ['paused', paused],
        ['delay', delayed],
      ]) {
        fixture.componentRef.setInput('activity', {
          state: 'queued',
          observedAt: '2026-12-11T12:00:00Z',
          correlated: true,
          queue: { status, messages: ['Download client message'], delayedUntil: status === 'delay' ? deadline : null },
        });
        await fixture.whenStable();
        const icon = fixture.nativeElement.querySelector('app-info-icon button') as HTMLElement;
        expect(icon.getAttribute('aria-label')).toBe(label);
        const expectedStatus = status === 'delay' ? `${until} ${formatDate(deadline, 'medium', locale)}` : label;
        expect(icon.getAttribute('aria-description')!.split('\n')).toEqual([expectedStatus, `${reason} Download client message`]);
        expect(icon.getAttribute('aria-description')!).toContain(`${reason} Download client message`);
        expect(icon.hasAttribute('title')).toBe(false);
        expect(icon.getAttribute('aria-description')!.includes(`${until} ${formatDate(deadline, 'medium', locale)}`)).toBe(
          status === 'delay',
        );
      }
    },
  );

  it('updates tooltips when the language or queue details change and clears old reasons', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('iconOnly', true);
    fixture.componentRef.setInput('activity', {
      state: 'queued',
      observedAt: '2026-12-11T12:00:00Z',
      correlated: true,
      queue: { status: 'paused', messages: ['Paused by user'] },
    });
    await fixture.whenStable();
    const icon = fixture.nativeElement.querySelector('app-info-icon button') as HTMLElement;
    expect(icon.getAttribute('aria-description')!).toContain('Paused');
    TestBed.inject(AppI18nService).setLanguage('de');
    await fixture.whenStable();
    expect(icon.getAttribute('aria-description')!).toContain('Pausiert');
    expect(icon.getAttribute('aria-description')!).toContain('Grund: Paused by user');
    fixture.componentRef.setInput('activity', {
      state: 'loading',
      observedAt: '2026-12-11T12:01:00Z',
      correlated: true,
      queue: { status: 'downloading' },
    });
    await fixture.whenStable();
    expect(icon.getAttribute('aria-description')!).toContain('Wird geladen');
    expect(icon.getAttribute('aria-description')!).not.toContain('Paused by user');
    expect(icon.getAttribute('aria-description')!).not.toContain('Grund:');
  });

  it.each([null, 'invalid'])('handles an unavailable delay deadline (%s)', async (delayedUntil) => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', {
      state: 'queued',
      observedAt: '2026-12-11T12:00:00Z',
      correlated: true,
      queue: { status: 'delay', delayedUntil },
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-info-icon button').getAttribute('aria-label')).toContain('Delay end time unavailable.');
    expect(fixture.nativeElement.querySelector('app-info-icon button').getAttribute('aria-label')).not.toContain('Invalid Date');
  });

  it('does not present stale queue details as current', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', {
      state: 'stale',
      observedAt: '2026-12-11T12:00:00Z',
      correlated: true,
      queue: { status: 'delay', delayedUntil: '2026-12-12T20:30:00Z', messages: ['Old reason'] },
    });
    await fixture.whenStable();
    const hint = fixture.nativeElement.querySelector('app-info-icon button').getAttribute('aria-label');
    expect(hint).toContain('Status unknown');
    expect(hint).not.toContain('Delayed until');
    expect(hint).not.toContain('Old reason');
  });

  it('does not claim a status when no observation exists', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    await fixture.whenStable();
    const badge = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
    expect(badge.dataset['state']).toBeUndefined();
    expect(badge.title).toBe('');
    expect(badge.querySelector('app-info-icon')).toBeNull();
  });

  it('renders an accessible loading icon without visible status text', async () => {
    const fixture = TestBed.createComponent(DownloadActivityWidget);
    fixture.componentRef.setInput('activity', { state: 'loading', observedAt: '2026-12-11T12:00:00Z', correlated: true });
    fixture.componentRef.setInput('iconOnly', true);
    await fixture.whenStable();
    const icon = fixture.nativeElement.querySelector('app-info-icon button') as HTMLElement;
    expect(icon.getAttribute('aria-label')).toBe('Downloading');
    const spinner = icon.querySelector('.spinning') as SVGSVGElement;
    expect(spinner).not.toBeNull();
    const animation = spinner.getAnimations()[0];
    animation.pause();
    const slot = icon.getBoundingClientRect();
    for (const time of [0, 300, 600, 900]) {
      animation.currentTime = time;
      const bounds = spinner.getBoundingClientRect();
      expect(bounds.x + bounds.width / 2).toBeCloseTo(slot.x + slot.width / 2, 1);
      expect(bounds.y + bounds.height / 2).toBeCloseTo(slot.y + slot.height / 2, 1);
    }
    expect(icon.textContent).not.toContain('Downloading');
    expect(icon.getAttribute('aria-description')!).toContain('Downloading');
    fixture.componentRef.setInput('activity', { state: 'queued', observedAt: '2026-12-11T12:01:00Z', correlated: true });
    await fixture.whenStable();
    expect(icon.querySelector('.spinning')).toBeNull();
    expect(icon.getAttribute('aria-label')).toBe('Queued');
  });
});
