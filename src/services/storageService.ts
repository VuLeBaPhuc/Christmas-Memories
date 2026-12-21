import { requireSupabase } from '../lib/supabase';

export const PHOTOBOOK_BUCKET = 'photobook-images';

export interface UploadedImageResult {
  publicUrl: string;
  storagePath: string;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Định dạng ảnh nén không hợp lệ.');
  }

  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /data:([^;]+);base64/i.exec(header);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], { type: mimeType });
}

function getExtensionForMime(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export async function uploadPhotoDataUrlToStorage(
  dataUrl: string,
  ownerUid: string,
  photoId: string
): Promise<UploadedImageResult> {
  const client = requireSupabase();
  const isGuestPrefix = !ownerUid || ownerUid.startsWith('guest-');
  const folder = isGuestPrefix
    ? 'public'
    : ownerUid.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64) || 'public';
  const safePhotoId = photoId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `photo-${Date.now()}`;
  const blob = dataUrlToBlob(dataUrl);
  const ext = getExtensionForMime(blob.type);
  const storagePath = `${folder}/${safePhotoId}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(PHOTOBOOK_BUCKET)
    .upload(storagePath, blob, {
      contentType: blob.type || 'image/jpeg',
      cacheControl: '31536000',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(
      uploadError.message.includes('row-level security') || uploadError.message.includes('policy')
        ? 'PERMISSION_DENIED: Storage chưa chạy Migration 005 mở quyền tải ảnh công khai.'
        : `Không thể tải ảnh lên Supabase Storage: ${uploadError.message}`
    );
  }

  const {
    data: { publicUrl },
  } = client.storage.from(PHOTOBOOK_BUCKET).getPublicUrl(storagePath);

  return {
    publicUrl,
    storagePath,
  };
}

export async function deleteStorageObjects(paths: (string | null | undefined)[]): Promise<void> {
  const cleanPaths = Array.from(
    new Set(paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0))
  );
  if (cleanPaths.length === 0) return;

  const client = requireSupabase();
  const { error } = await client.storage.from(PHOTOBOOK_BUCKET).remove(cleanPaths);
  if (error) {
    console.warn('Could not delete Supabase Storage object(s):', error.message);
  }
}
