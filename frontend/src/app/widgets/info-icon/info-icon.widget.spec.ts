import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InfoIconWidget } from './info-icon.widget';

describe('InfoIconWidget', () => {
  let fixture: ComponentFixture<InfoIconWidget>;
  let overlayContainer: OverlayContainer;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InfoIconWidget],
    }).compileComponents();

    fixture = TestBed.createComponent(InfoIconWidget);
    overlayContainer = TestBed.inject(OverlayContainer);
    fixture.componentRef.setInput('messageText', 'Log path info message');
    fixture.detectChanges();
  });

  afterEach(() => {
    overlayContainer.ngOnDestroy();
  });

  it('renders a small info trigger', () => {
    const button: HTMLButtonElement | null = fixture.nativeElement.querySelector('button');

    expect(button).not.toBeNull();
    expect(button?.textContent?.trim()).toBe('info');
  });

  it('supports a warning trigger while retaining the info default', () => {
    fixture.componentRef.setInput('iconName', 'warning');
    fixture.componentRef.setInput('tone', 'warning');
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('warning');
    expect(button.classList).toContain('warning');
    expect(button.getAttribute('aria-label')).toBe('Log path info message');
    fixture.componentRef.setInput('iconColor', 'rebeccapurple');
    fixture.componentRef.setInput('ariaLabel', 'Import blocked');
    fixture.detectChanges();
    expect(getComputedStyle(button).color).toBe('rgb(102, 51, 153)');
    expect(button.getAttribute('aria-label')).toBe('Import blocked');
    expect(button.getAttribute('aria-description')).toBe('Log path info message');
  });

  it('places the popover below the icon when neither side fits', () => {
    const component = fixture.componentInstance;

    const layout = component['computeLayout'](
      { left: 20, right: 80, top: 100, bottom: 140 },
      { width: 280, height: 60 },
      { width: 300, height: 800 },
    );

    expect(layout.placement).toBe('below');
    expect(layout.panelX).toBe(5);
    expect(layout.panelY).toBe(152);
    expect(layout.arrowOffset).toBe(45);
  });

  it('places the popover above the icon when neither side fits and there is more room above', () => {
    const component = fixture.componentInstance;

    const layout = component['computeLayout'](
      { left: 20, right: 80, top: 600, bottom: 640 },
      { width: 280, height: 60 },
      { width: 300, height: 800 },
    );

    expect(layout.placement).toBe('above');
    expect(layout.panelY).toBe(528);
    expect(layout.arrowOffset).toBe(45);
  });

  it.each([
    { top: 288, bottom: 312, placement: 'below', y: 324, maxHeight: 271 },
    { top: 300, bottom: 324, placement: 'above', y: 5, maxHeight: 283 },
  ])('fits a long panel $placement the trigger on mobile', ({ top, bottom, placement, y, maxHeight }) => {
    const layout = fixture.componentInstance['computeLayout'](
      { left: 180, right: 204, top, bottom },
      { width: 380, height: 318 },
      { width: 390, height: 600 },
    );
    expect(layout).toMatchObject({ placement, panelY: y, maxHeight });
  });

  it('keeps the panel five pixels from the viewport edge and tracks the arrow along the panel', () => {
    const component = fixture.componentInstance;

    const layout = component['computeLayout'](
      { left: 400, right: 430, top: 8, bottom: 34 },
      { width: 280, height: 60 },
      { width: 1000, height: 600 },
    );

    expect(layout.placement).toBe('right');
    expect(layout.panelX).toBe(442);
    expect(layout.panelY).toBe(5);
    expect(layout.arrowOffset).toBe(16);
  });

  it('opens the popover right of the trigger with an arrow pointing at the icon', async () => {
    // The panel is clamped inside the viewport and the arrow only follows along its facing edge, so
    // the arrow can point at the icon only while the icon is inside the viewport. Nodes earlier
    // specs left in the page push this fixture down the body, which would let the page position
    // decide the test instead of the layout it is here to measure.
    const host: HTMLElement = fixture.nativeElement;
    host.style.position = 'fixed';
    host.style.top = '100px';
    host.style.left = '100px';

    const button: HTMLButtonElement | null = fixture.nativeElement.querySelector('button');
    button?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const panel: Element | null = overlayContainer.getContainerElement().querySelector('.info-popover');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Log path info message');
    expect(panel?.classList).toContain('info-popover--right');
    const buttonRect = (button as HTMLButtonElement).getBoundingClientRect();
    const panelRect = (panel as Element).getBoundingClientRect();
    expect(panelRect.left).toBeGreaterThanOrEqual(buttonRect.right);

    const arrow = panel?.querySelector('.info-popover-arrow') as HTMLElement;
    expect(arrow).not.toBeNull();
    expect(arrow.style.top).not.toBe('');
    const arrowRect = arrow.getBoundingClientRect();
    const arrowCenterY = arrowRect.top + arrowRect.height / 2;
    const buttonCenterY = buttonRect.top + buttonRect.height / 2;
    expect(Math.abs(arrowCenterY - buttonCenterY)).toBeLessThanOrEqual(2);
  });

  it('keeps the measured width when the popover opens to the left of the icon', async () => {
    fixture.componentRef.setInput('wide', true);
    fixture.componentRef.setInput(
      'messageText',
      'Not a Custom Format. This episode could not be matched automatically. Review the selected series and episode before importing this file.',
    );
    const host: HTMLElement = fixture.nativeElement;
    Object.assign(host.style, { position: 'fixed', top: '100px', right: '10px' });
    fixture.detectChanges();

    const button = host.querySelector('button')!;
    const ghost = host.querySelector<HTMLElement>('.info-popover-ghost')!;
    ghost.style.width = '240px'; // Leave enough room on the left in the unit test viewport.
    const measured = ghost.offsetWidth;
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const panel = overlayContainer.getContainerElement().querySelector<HTMLElement>('.info-popover')!;
    expect(panel.classList).toContain('info-popover--left');
    expect(panel.offsetWidth).toBe(measured);
    expect(button.getBoundingClientRect().left - panel.getBoundingClientRect().right).toBeCloseTo(12, 0);
  });

  it('closes the popover on backdrop click', async () => {
    const button: HTMLButtonElement | null = fixture.nativeElement.querySelector('button');
    button?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const backdrop: Element | null = overlayContainer.getContainerElement().querySelector('.cdk-overlay-backdrop');
    expect(backdrop).not.toBeNull();
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(overlayContainer.getContainerElement().querySelector('.info-popover')).toBeNull();
  });
});
