/**
 * The address a page is served at, from the path Astro builds it under.
 *
 * `build.format: 'file'` builds the home as /index.html and a tool as
 * /pdf-redact.html, and both are served without the suffix.
 */
export function pagePath(pathname: string): string {
  return pathname.replace(/\/index\.html$/, '').replace(/\.html$/, '') || '/';
}
