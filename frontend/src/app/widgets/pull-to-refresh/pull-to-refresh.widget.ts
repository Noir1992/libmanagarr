import { ChangeDetectionStrategy, Component, output, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

const REFRESH_DISTANCE = 90;

@Component({
  selector: 'app-pull-to-refresh',
  imports: [MatIcon],
  templateUrl: './pull-to-refresh.widget.html',
  styleUrl: './pull-to-refresh.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(touchstart)': 'start($event)',
    '(touchmove)': 'move($event)',
    '(touchend)': 'finish()',
    '(touchcancel)': 'reset()',
  },
})
export class PullToRefreshWidget {
  readonly refresh = output<void>();
  protected readonly progress = signal(0);
  private origin?: Touch;

  protected start(event: TouchEvent): void {
    this.reset();
    if (event.touches.length !== 1 || (event.target as Element).closest('input, textarea, select, [contenteditable]')) return;

    // Scrolling back to the top of a nested list must not reload the page.
    for (const element of event.composedPath()) {
      if (element instanceof Element && element.scrollTop > 0) return;
      if (element === event.currentTarget) break;
    }
    this.origin = event.touches[0];
  }

  protected move(event: TouchEvent): void {
    if (!this.origin) return;
    if (event.touches.length !== 1) return this.reset();

    const touch = event.touches[0];
    const distance = touch.clientY - this.origin.clientY;
    const horizontal = Math.abs(touch.clientX - this.origin.clientX);
    if (Math.max(Math.abs(distance), horizontal) < 8) {
      this.progress.set(0);
      return;
    }
    if (distance <= horizontal) return this.reset();
    this.progress.set(Math.min(distance / REFRESH_DISTANCE, 1));
  }

  protected finish(): void {
    const ready = this.progress() === 1;
    this.reset();
    if (ready) this.refresh.emit();
  }

  protected reset(): void {
    this.origin = undefined;
    this.progress.set(0);
  }
}
