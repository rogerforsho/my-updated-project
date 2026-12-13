// Profile Photo rules shared by the upload action, the Settings card and tests (ADR 0016). No framework imports.

export const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PROFILE_PHOTO_SIZE = 512;
/** Roles that set a photo on the web; students use the mobile app and Super Admin has none. */
export const PROFILE_PHOTO_WEB_ROLES = ['Coordinator', 'Supervisor', 'Advisor'] as const;

export const canSetProfilePhoto = (role: string | null | undefined) =>
  (PROFILE_PHOTO_WEB_ROLES as readonly string[]).includes(String(role));

/** A JPEG starts with FF D8 FF; the bucket also checks the MIME type, this stops a renamed file. */
export const looksLikeJpeg = (bytes: Uint8Array) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** The largest centred square of a picture, so a wide photo is cropped, never stretched. */
export function centredSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
}

/** Fired on window after the signed-in person uploads or removes their own photo, so the header can reload it. */
export const PROFILE_PHOTO_CHANGED = 'profile-photo-changed';
