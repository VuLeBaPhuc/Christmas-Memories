-- Migration 003: Supabase Storage bucket & RLS policies for photobook image uploads

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'photobook-images',
  'photobook-images',
  TRUE,
  5242880, -- 5 MiB limit per uploaded compressed image
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for viewing the shared photobook
DROP POLICY IF EXISTS photobook_images_public_read ON storage.objects;
CREATE POLICY photobook_images_public_read
  ON storage.objects FOR SELECT
  USING (bucket_id = 'photobook-images');

-- Verified editors may upload only into their own UID folder: <auth.uid()>/<filename>
DROP POLICY IF EXISTS photobook_images_verified_insert ON storage.objects;
CREATE POLICY photobook_images_verified_insert
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'photobook-images'
    AND public.is_verified_user()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Owner or admin may replace/update objects in their folder
DROP POLICY IF EXISTS photobook_images_owner_or_admin_update ON storage.objects;
CREATE POLICY photobook_images_owner_or_admin_update
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'photobook-images'
    AND public.is_verified_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  )
  WITH CHECK (
    bucket_id = 'photobook-images'
    AND public.is_verified_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

-- Owner or admin may delete uploaded objects when a photo is deleted or album is reset
DROP POLICY IF EXISTS photobook_images_owner_or_admin_delete ON storage.objects;
CREATE POLICY photobook_images_owner_or_admin_delete
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'photobook-images'
    AND public.is_verified_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );
