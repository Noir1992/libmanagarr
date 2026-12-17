import { DOCUMENT } from '@angular/common';
import { DestroyRef, effect, inject, signal, Signal } from '@angular/core';

/** Mirror the two sidebar indicators on the browser tab, leaving the installed app icon alone. */
export function bindFavicon(authenticated: () => boolean, updateAvailable: Signal<boolean>, pending: Signal<boolean>): void {
  const document = inject(DOCUMENT);
  const icon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) return;

  const original = icon.href;
  const logo = new Image();
  const loaded = signal(false);
  logo.onload = () => loaded.set(true);
  logo.src = original;

  const restore = () => {
    if (icon.href === original) return;
    icon.type = 'image/svg+xml';
    icon.href = original;
  };
  inject(DestroyRef).onDestroy(restore);

  effect(() => {
    if (!loaded()) return;
    const signedIn = authenticated();
    const update = signedIn && updateAvailable();
    const activity = signedIn && pending();
    if (!update && !activity) {
      restore();
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) return;

    // Draw in 16px tab coordinates at 4x resolution for high-density screens.
    context.scale(4, 4);
    context.drawImage(logo, 0, 0, 16, 16);
    const dot = (y: number, color: string) => {
      context.beginPath();
      context.arc(13, y, 2.5, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
      context.strokeStyle = '#09294a';
      context.stroke();
    };
    if (update) dot(3, '#4ade80');
    if (activity) dot(13, '#facc15');
    icon.type = 'image/png';
    icon.href = canvas.toDataURL();
  });
}
