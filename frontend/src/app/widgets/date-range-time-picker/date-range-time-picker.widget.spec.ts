import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { DateRangeTimePickerWidget } from './date-range-time-picker.widget';

describe('DateRangeTimePickerWidget', () => {
  let fixture: ComponentFixture<DateRangeTimePickerWidget>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DateRangeTimePickerWidget],
    }).compileComponents();

    fixture = TestBed.createComponent(DateRangeTimePickerWidget);
    fixture.componentRef.setInput('label', 'Date range');
    fixture.componentRef.setInput('startDate', new Date('2026-05-26T00:00:00'));
    fixture.componentRef.setInput('endDate', new Date('2026-05-27T23:59:00'));
    fixture.detectChanges();
  });

  it('keeps date and time inputs centered in 30px outlines', () => {
    const fields = fixture.nativeElement.querySelectorAll('.mat-mdc-text-field-wrapper') as NodeListOf<HTMLElement>;
    expect(fields).toHaveLength(3);
    for (const field of fields) {
      const bounds = field.getBoundingClientRect();
      expect(bounds.height).toBe(30);
      for (const input of field.querySelectorAll('input')) {
        const rect = input.getBoundingClientRect();
        expect(rect.height).toBe(30);
        expect(rect.top).toBeCloseTo(bounds.top);
      }
    }
  });

  it('should emit a new start date when the start date changes', () => {
    const emitSpy: MockInstance = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');

    fixture.componentInstance['onDateChanged']('start', new Date('2026-05-25T00:00:00'));

    expect(emitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: expect.any(Date),
        endDate: new Date('2026-05-27T23:59:00'),
      }),
    );

    const emitted = emitSpy.mock.calls[0]![0];
    expect(emitted.startDate.getFullYear()).toBe(2026);
    expect(emitted.startDate.getMonth()).toBe(4);
    expect(emitted.startDate.getDate()).toBe(25);
  });

  it('should emit a new end date when the end date changes', () => {
    const emitSpy: MockInstance = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');

    fixture.componentInstance['onDateChanged']('end', new Date('2026-06-01T00:00:00'));

    expect(emitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: new Date('2026-05-26T00:00:00'),
        endDate: expect.any(Date),
      }),
    );

    const emitted = emitSpy.mock.calls[0]![0];
    expect(emitted.endDate.getFullYear()).toBe(2026);
    expect(emitted.endDate.getMonth()).toBe(5);
    expect(emitted.endDate.getDate()).toBe(1);
  });

  it('should emit a new start date with merged time when the start time changes', () => {
    const emitSpy: MockInstance = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');

    const nextTime: Date = new Date();
    nextTime.setHours(8, 30, 0, 0);
    fixture.componentInstance['onTimeChanged']('start', nextTime);

    expect(emitSpy).toHaveBeenCalled();

    const emitted = emitSpy.mock.calls[0]![0];
    expect(emitted.startDate.getFullYear()).toBe(2026);
    expect(emitted.startDate.getMonth()).toBe(4);
    expect(emitted.startDate.getDate()).toBe(26);
    expect(emitted.startDate.getHours()).toBe(8);
    expect(emitted.startDate.getMinutes()).toBe(30);
  });

  it('should emit a new end date with merged time when the end time changes', () => {
    const emitSpy: MockInstance = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');

    const nextTime: Date = new Date();
    nextTime.setHours(18, 0, 0, 0);
    fixture.componentInstance['onTimeChanged']('end', nextTime);

    expect(emitSpy).toHaveBeenCalled();

    const emitted = emitSpy.mock.calls[0]![0];
    expect(emitted.endDate.getFullYear()).toBe(2026);
    expect(emitted.endDate.getMonth()).toBe(4);
    expect(emitted.endDate.getDate()).toBe(27);
    expect(emitted.endDate.getHours()).toBe(18);
    expect(emitted.endDate.getMinutes()).toBe(0);
  });

  it('does not emit unchanged values from the date and time inputs', () => {
    const emitSpy = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');
    fixture.componentInstance['onDateChanged']('start', new Date('2026-05-26T00:00:00'));
    const time = new Date();
    time.setHours(23, 59, 0, 0);
    fixture.componentInstance['onTimeChanged']('end', time);
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it.each(['start', 'end'] as const)('clears only the %s date when its input is emptied', (boundary) => {
    const picker = fixture.componentInstance;
    const emit = vi.spyOn(picker.rangeChange, 'emit');
    const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll('mat-date-range-input input');
    const input = inputs[boundary === 'start' ? 0 : 1] as HTMLInputElement;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    expect(emit).toHaveBeenCalledWith({
      startDate: boundary === 'start' ? null : picker.startDate(),
      endDate: boundary === 'end' ? null : picker.endDate(),
    });
  });

  it('keeps the previous date for invalid text', () => {
    const emitSpy: MockInstance = vi.spyOn(fixture.componentInstance.rangeChange, 'emit');

    fixture.componentInstance['onDateChanged']('start', null, 'invalid');

    expect(emitSpy).not.toHaveBeenCalled();
  });
});
