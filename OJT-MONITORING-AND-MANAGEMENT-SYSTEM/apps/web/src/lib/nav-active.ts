/**
 * The one menu item that is active for a path: the longest href that equals the path or is a parent of it.
 * A bare startsWith lit up both "My Advisees" (/advisor) and "Messages" (/advisor/messages).
 * /dashboard matches only itself, so it does not stay lit on every nested page.
 */
export function activeHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    const match = pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
    if (match && (best === null || href.length > best.length)) best = href;
  }
  return best;
}
