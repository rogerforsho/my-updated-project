// Dark mode is a signed-in-portal choice. Public pages (landing, auth, certificate check, downloads) are always light.
// Allow-list on purpose: a new public page is light by default.
export const DARK_ALLOWED_PATH = /^\/(?:admin|advisor|coordinator|supervisor|dashboard|settings|map|program-head)(?:\/|$)/;
