import { Pipe, PipeTransform } from '@angular/core';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Release notes are read next to the release they came from, so a link inside them must never
// replace the page; every surviving anchor is pinned to its own tab.
DOMPurify.addHook('afterSanitizeAttributes', (node: Element): void => {
  if (node.nodeName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener');
  }
});

@Pipe({
  name: 'markdown',
  pure: true,
})
export class MarkdownPipe implements PipeTransform {
  transform(value: string | null): string {
    if (value === null || value.length === 0) {
      return '';
    }

    // marked renders synchronously with async disabled; DOMPurify strips everything a release
    // note could smuggle in (scripts, event handlers, javascript: urls) before Angular sanitizes the bound HTML.
    return DOMPurify.sanitize(marked.parse(value, { async: false, gfm: true, breaks: true }));
  }
}
