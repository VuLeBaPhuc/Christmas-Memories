-- Migration 005: Open public guest editing (no login required) scoped strictly to 'shared' album
-- Allows anonymous visitors (anon & authenticated) to view, upload, move, edit text, and delete photos
-- in album_id = 'shared' while keeping data validation CHECKs and storage MIME/size limits intact.

-- 1. Make author/owner UUID columns nullable and remove strict auth.users FK requirements
DO $$
BEGIN
  -- albums.owner_id
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'albums' AND column_name = 'owner_id'
  ) THEN
    ALTER TABLE public.albums DROP CONSTRAINT IF EXISTS albums_owner_id_fkey;
    ALTER TABLE public.albums ALTER COLUMN owner_id DROP NOT NULL;
  END IF;

  -- album_photos.author_id
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'album_photos' AND column_name = 'author_id'
  ) THEN
    ALTER TABLE public.album_photos DROP CONSTRAINT IF EXISTS album_photos_author_id_fkey;
    ALTER TABLE public.album_photos ALTER COLUMN author_id DROP NOT NULL;
  END IF;

  -- album_pages.updated_by
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'album_pages' AND column_name = 'updated_by'
  ) THEN
    ALTER TABLE public.album_pages DROP CONSTRAINT IF EXISTS album_pages_updated_by_fkey;
    ALTER TABLE public.album_pages ALTER COLUMN updated_by DROP NOT NULL;
  END IF;

  -- album_activities.actor_id & actor_email (allow empty email for anonymous guests)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'album_activities' AND column_name = 'actor_id'
  ) THEN
    ALTER TABLE public.album_activities DROP CONSTRAINT IF EXISTS album_activities_actor_id_fkey;
    ALTER TABLE public.album_activities ALTER COLUMN actor_id DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'album_activities' AND column_name = 'actor_email'
  ) THEN
    ALTER TABLE public.album_activities DROP CONSTRAINT IF EXISTS album_activities_actor_email_check;
    ALTER TABLE public.album_activities ALTER COLUMN actor_email SET DEFAULT '';
    ALTER TABLE public.album_activities
      ADD CONSTRAINT album_activities_actor_email_check CHECK (char_length(actor_email) <= 160);
  END IF;

  -- collaborative_documents.updated_by
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'collaborative_documents' AND column_name = 'updated_by'
  ) THEN
    ALTER TABLE public.collaborative_documents DROP CONSTRAINT IF EXISTS collaborative_documents_updated_by_fkey;
    ALTER TABLE public.collaborative_documents ALTER COLUMN updated_by DROP NOT NULL;
  END IF;

  -- collaborative_document_updates.author_id
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'collaborative_document_updates' AND column_name = 'author_id'
  ) THEN
    ALTER TABLE public.collaborative_document_updates DROP CONSTRAINT IF EXISTS collaborative_document_updates_author_id_fkey;
    ALTER TABLE public.collaborative_document_updates ALTER COLUMN author_id DROP NOT NULL;
  END IF;
END $$;

-- 2. Update immutability guards so guest edits/moves/resets succeed while locking immutable IDs
CREATE OR REPLACE FUNCTION public.guard_album_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable album identifier cannot be modified' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_album_photo_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.album_id <> OLD.album_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable photo identifier cannot be modified' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Replace RLS policies on shared album tables for open guest collaboration (scoped to 'shared')
-- albums
DROP POLICY IF EXISTS albums_insert_verified ON public.albums;
DROP POLICY IF EXISTS albums_update_verified ON public.albums;
DROP POLICY IF EXISTS albums_delete_admin ON public.albums;
DROP POLICY IF EXISTS albums_select_shared ON public.albums;
DROP POLICY IF EXISTS albums_insert_shared_guest ON public.albums;
DROP POLICY IF EXISTS albums_update_shared_guest ON public.albums;
DROP POLICY IF EXISTS albums_delete_shared_guest ON public.albums;

CREATE POLICY albums_select_shared
  ON public.albums FOR SELECT
  TO anon, authenticated
  USING (id = 'shared');

CREATE POLICY albums_insert_shared_guest
  ON public.albums FOR INSERT
  TO anon, authenticated
  WITH CHECK (id = 'shared');

CREATE POLICY albums_update_shared_guest
  ON public.albums FOR UPDATE
  TO anon, authenticated
  USING (id = 'shared')
  WITH CHECK (id = 'shared');

CREATE POLICY albums_delete_shared_guest
  ON public.albums FOR DELETE
  TO anon, authenticated
  USING (id = 'shared');

-- album_photos
DROP POLICY IF EXISTS album_photos_insert_verified ON public.album_photos;
DROP POLICY IF EXISTS album_photos_update_verified ON public.album_photos;
DROP POLICY IF EXISTS album_photos_delete_owner_or_admin ON public.album_photos;
DROP POLICY IF EXISTS album_photos_select_shared ON public.album_photos;
DROP POLICY IF EXISTS album_photos_insert_shared_guest ON public.album_photos;
DROP POLICY IF EXISTS album_photos_update_shared_guest ON public.album_photos;
DROP POLICY IF EXISTS album_photos_delete_shared_guest ON public.album_photos;

CREATE POLICY album_photos_select_shared
  ON public.album_photos FOR SELECT
  TO anon, authenticated
  USING (album_id = 'shared');

CREATE POLICY album_photos_insert_shared_guest
  ON public.album_photos FOR INSERT
  TO anon, authenticated
  WITH CHECK (album_id = 'shared');

CREATE POLICY album_photos_update_shared_guest
  ON public.album_photos FOR UPDATE
  TO anon, authenticated
  USING (album_id = 'shared')
  WITH CHECK (album_id = 'shared');

CREATE POLICY album_photos_delete_shared_guest
  ON public.album_photos FOR DELETE
  TO anon, authenticated
  USING (album_id = 'shared');

-- album_pages
DROP POLICY IF EXISTS album_pages_insert_verified ON public.album_pages;
DROP POLICY IF EXISTS album_pages_update_verified ON public.album_pages;
DROP POLICY IF EXISTS album_pages_delete_verified ON public.album_pages;
DROP POLICY IF EXISTS album_pages_select_shared ON public.album_pages;
DROP POLICY IF EXISTS album_pages_insert_shared_guest ON public.album_pages;
DROP POLICY IF EXISTS album_pages_update_shared_guest ON public.album_pages;
DROP POLICY IF EXISTS album_pages_delete_shared_guest ON public.album_pages;

CREATE POLICY album_pages_select_shared
  ON public.album_pages FOR SELECT
  TO anon, authenticated
  USING (album_id = 'shared');

CREATE POLICY album_pages_insert_shared_guest
  ON public.album_pages FOR INSERT
  TO anon, authenticated
  WITH CHECK (album_id = 'shared');

CREATE POLICY album_pages_update_shared_guest
  ON public.album_pages FOR UPDATE
  TO anon, authenticated
  USING (album_id = 'shared')
  WITH CHECK (album_id = 'shared');

CREATE POLICY album_pages_delete_shared_guest
  ON public.album_pages FOR DELETE
  TO anon, authenticated
  USING (album_id = 'shared');

-- album_activities (used by hidden Dev inspector panel; no personal email stored for guests)
DROP POLICY IF EXISTS album_activities_select_admin ON public.album_activities;
DROP POLICY IF EXISTS album_activities_insert_verified ON public.album_activities;
DROP POLICY IF EXISTS album_activities_delete_admin ON public.album_activities;
DROP POLICY IF EXISTS album_activities_select_shared_guest ON public.album_activities;
DROP POLICY IF EXISTS album_activities_insert_shared_guest ON public.album_activities;
DROP POLICY IF EXISTS album_activities_delete_shared_guest ON public.album_activities;

CREATE POLICY album_activities_select_shared_guest
  ON public.album_activities FOR SELECT
  TO anon, authenticated
  USING (album_id = 'shared');

CREATE POLICY album_activities_insert_shared_guest
  ON public.album_activities FOR INSERT
  TO anon, authenticated
  WITH CHECK (album_id = 'shared');

CREATE POLICY album_activities_delete_shared_guest
  ON public.album_activities FOR DELETE
  TO anon, authenticated
  USING (album_id = 'shared');

-- collaborative_documents (Yjs snapshots)
DROP POLICY IF EXISTS collab_docs_select_shared ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_insert_verified ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_update_verified ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_delete_admin ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_insert_shared_guest ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_update_shared_guest ON public.collaborative_documents;
DROP POLICY IF EXISTS collab_docs_delete_shared_guest ON public.collaborative_documents;

CREATE POLICY collab_docs_select_shared
  ON public.collaborative_documents FOR SELECT
  TO anon, authenticated
  USING (album_id = 'shared');

CREATE POLICY collab_docs_insert_shared_guest
  ON public.collaborative_documents FOR INSERT
  TO anon, authenticated
  WITH CHECK (album_id = 'shared');

CREATE POLICY collab_docs_update_shared_guest
  ON public.collaborative_documents FOR UPDATE
  TO anon, authenticated
  USING (album_id = 'shared')
  WITH CHECK (album_id = 'shared');

CREATE POLICY collab_docs_delete_shared_guest
  ON public.collaborative_documents FOR DELETE
  TO anon, authenticated
  USING (album_id = 'shared');

-- collaborative_document_updates (Yjs incremental binary deltas)
DROP POLICY IF EXISTS collab_updates_select_shared ON public.collaborative_document_updates;
DROP POLICY IF EXISTS collab_updates_insert_verified ON public.collaborative_document_updates;
DROP POLICY IF EXISTS collab_updates_delete_admin ON public.collaborative_document_updates;
DROP POLICY IF EXISTS collab_updates_insert_shared_guest ON public.collaborative_document_updates;
DROP POLICY IF EXISTS collab_updates_delete_shared_guest ON public.collaborative_document_updates;

CREATE POLICY collab_updates_select_shared
  ON public.collaborative_document_updates FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.collaborative_documents d
      WHERE d.id = document_id AND d.album_id = 'shared'
    )
  );

CREATE POLICY collab_updates_insert_shared_guest
  ON public.collaborative_document_updates FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.collaborative_documents d
      WHERE d.id = document_id AND d.album_id = 'shared'
    )
  );

CREATE POLICY collab_updates_delete_shared_guest
  ON public.collaborative_document_updates FOR DELETE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.collaborative_documents d
      WHERE d.id = document_id AND d.album_id = 'shared'
    )
  );

-- 4. Update Storage policies for photobook-images bucket (guest uploads under public/<photoId>.<ext>)
DROP POLICY IF EXISTS photobook_images_public_read ON storage.objects;
DROP POLICY IF EXISTS photobook_images_verified_insert ON storage.objects;
DROP POLICY IF EXISTS photobook_images_owner_or_admin_update ON storage.objects;
DROP POLICY IF EXISTS photobook_images_owner_or_admin_delete ON storage.objects;
DROP POLICY IF EXISTS photobook_images_guest_insert ON storage.objects;
DROP POLICY IF EXISTS photobook_images_guest_update ON storage.objects;
DROP POLICY IF EXISTS photobook_images_guest_delete ON storage.objects;

CREATE POLICY photobook_images_public_read
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'photobook-images');

CREATE POLICY photobook_images_guest_insert
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'photobook-images'
    AND (storage.foldername(name))[1] = 'public'
  );

CREATE POLICY photobook_images_guest_update
  ON storage.objects FOR UPDATE
  TO anon, authenticated
  USING (
    bucket_id = 'photobook-images'
    AND (storage.foldername(name))[1] = 'public'
  )
  WITH CHECK (
    bucket_id = 'photobook-images'
    AND (storage.foldername(name))[1] = 'public'
  );

CREATE POLICY photobook_images_guest_delete
  ON storage.objects FOR DELETE
  TO anon, authenticated
  USING (
    bucket_id = 'photobook-images'
    AND (
      (storage.foldername(name))[1] = 'public'
      OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

-- 5. Ensure explicit table privileges for anon/authenticated API roles
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.albums,
  public.album_photos,
  public.album_pages,
  public.album_activities,
  public.collaborative_documents,
  public.collaborative_document_updates
TO anon, authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.collaborative_document_updates_id_seq TO anon, authenticated;
