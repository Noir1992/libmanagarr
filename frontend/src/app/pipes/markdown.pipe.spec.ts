import { TestBed } from '@angular/core/testing';
import { MarkdownPipe } from './markdown.pipe';

describe('MarkdownPipe', () => {
  let pipe: MarkdownPipe;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [MarkdownPipe] });
    pipe = TestBed.inject(MarkdownPipe);
  });

  it('renders markdown into html elements', () => {
    const html: string = pipe.transform('**Fixed** the calendar\n- second line');

    expect(html).toContain('<strong>Fixed</strong>');
    expect(html).toContain('<li>second line</li>');
  });

  it('opens notes links in a new tab without leaking the opener', () => {
    const html: string = pipe.transform('See [the release](https://github.com/Noir1992/libmanagarr/releases)');

    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener"');
  });

  it('drops script tags and inline event handlers from hostile notes', () => {
    const html: string = pipe.transform('<img src=x onerror="alert(1)"><script>alert(2)</script>safe');

    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).toContain('safe');
  });

  it('returns an empty string for a missing note', () => {
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform('')).toBe('');
  });
});
