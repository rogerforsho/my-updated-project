import { useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { AppResult } from '@ojt/shared';
import { supabase } from './supabase';
import { postWebBff } from './webBff';
import { decodeBase64ToArrayBuffer } from './base64';

const BUCKET = 'profile-photos';
type Listener = (url: string | null) => void;

// One shared signed URL so the top bar on every tab and the Account screen show the same photo without refetching.
let current: string | null = null;
let checked = false;
let watching = false;
const listeners = new Set<Listener>();

function publish(url: string | null) { current = url; listeners.forEach((l) => l(url)); }

export async function refreshAvatar(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) { checked = false; publish(null); return; }
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(`${user.id}/avatar.jpg`, 3600);
  // A missing photo is a final answer; a network error is retried the next time a screen asks.
  checked = !error || /not found/i.test(error.message);
  publish(data?.signedUrl ?? null);
}

/** The signed URL of the student's own photo, or null (show the initial). shortcut: the URL lasts 1 h; an expired one fails to load and the UI falls back to the initial until the next refresh. */
export function useAvatarUrl(): string | null {
  const [url, setUrl] = useState(current);
  useEffect(() => {
    listeners.add(setUrl);
    if (!watching) {
      watching = true;
      supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') { checked = false; publish(null); } });
    }
    setUrl(current);
    if (!checked) void refreshAvatar().catch(() => {});
    return () => { listeners.delete(setUrl); };
  }, []);
  return url;
}

async function uploadAvatar(sourceUri: string): Promise<AppResult<null>> {
  try {
    // Square 512 px JPEG: also turns iPhone HEIC into JPEG, which is all the bucket accepts.
    const img = await manipulateAsync(sourceUri, [{ resize: { width: 512 } }], { compress: 0.8, format: SaveFormat.JPEG, base64: true });
    if (!img.base64) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Could not read the photo.' } };
    const ticket = await postWebBff<{ path: string; token: string }>('/api/mobile/profile-photo', {});
    if (ticket.error || !ticket.data) return { data: null, error: ticket.error ?? { code: 'SERVER_FAILURE', message: 'Could not prepare the photo upload.' } };
    const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(
      ticket.data.path, ticket.data.token, decodeBase64ToArrayBuffer(img.base64), { contentType: 'image/jpeg', upsert: true });
    if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to upload your photo. Try again.' } };
    checked = false;
    await refreshAvatar();
    return { data: null, error: null };
  } catch {
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Could not update your photo. Check your connection and try again.' } };
  }
}

/** Opens the library or camera, crops to a square and uploads. Resolves null when the student cancels. */
export async function chooseAndUploadAvatar(source: 'library' | 'camera'): Promise<AppResult<null> | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return { data: null, error: { code: 'FORBIDDEN', message: 'Allow camera access in your phone settings to take a photo.' } };
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  return uploadAvatar(result.assets[0].uri);
}
