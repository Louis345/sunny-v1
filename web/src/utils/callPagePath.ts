/** The call's page. The server redirects /companions to /companions/ because the companion
 * models live in a folder of that name, so both spellings must open the call (BUGS.md 2026-11-07). */
export function isCompanionCallPath(pathname: string): boolean {
  return /^\/companions\/?$/.test(pathname);
}
