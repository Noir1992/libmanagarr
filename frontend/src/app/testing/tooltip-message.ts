import { getDebugNode } from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';

export function tooltipMessage(element: Element | null | undefined): string {
  if (!element) throw new Error('Missing tooltip element');
  return getDebugNode(element)!.injector.get(MatTooltip).message;
}
