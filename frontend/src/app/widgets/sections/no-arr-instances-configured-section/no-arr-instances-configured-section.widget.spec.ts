import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { NoArrInstancesConfiguredSectionWidget } from './no-arr-instances-configured-section.widget';

describe('NoArrInstancesConfiguredSectionWidget', () => {
  let fixture: ComponentFixture<NoArrInstancesConfiguredSectionWidget>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoArrInstancesConfiguredSectionWidget],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(NoArrInstancesConfiguredSectionWidget);
    await fixture.whenStable();
  });

  it('shows the Arr setup prompt by default', () => {
    expect(fixture.nativeElement.textContent).toContain('No Sonarr/Radarr instances configured.');
    expect(fixture.nativeElement.textContent).toContain('Click here to configure Arr instances');
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/settings?tab=connections');
  });

  it('links to the requested settings tab', async () => {
    fixture.componentRef.setInput('settingsTab', 'symlinks');
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/settings?tab=symlinks');
  });
});
