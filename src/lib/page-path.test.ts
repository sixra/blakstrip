import { describe, expect, it } from 'vitest';
import { pagePath } from './page-path';

describe('page path', () => {
  it('serves the home at /', () => {
    expect(pagePath('/index.html')).toBe('/');
  });

  it('serves a page without its .html suffix', () => {
    expect(pagePath('/pdf-redact.html')).toBe('/pdf-redact');
  });

  it('leaves a path that has no suffix as it is', () => {
    expect(pagePath('/')).toBe('/');
    expect(pagePath('/404')).toBe('/404');
  });
});
