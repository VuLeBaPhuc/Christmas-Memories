-- Migration 001: Core PostgreSQL schema mapping Firestore (/albums/shared, photos, pages, activities)
-- Target: Supabase PostgreSQL 15+

-- 1. Public user profiles (no PII emails exposed publicly)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  avatar_url TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Admin marker table (replaces Firestore /admins/{uid})
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Shared photobook metadata (replaces Firestore /albums/{albumId})
CREATE TABLE IF NOT EXISTS public.albums (
  id TEXT PRIMARY KEY CHECK (id = 'shared'),
  spread_count INTEGER NOT NULL DEFAULT 2 CHECK (spread_count BETWEEN 2 AND 50),
  initialized BOOLEAN NOT NULL DEFAULT FALSE,
  owner_id UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Shared photobook photo cards (replaces Firestore /albums/shared/photos/{photoId})
CREATE TABLE IF NOT EXISTS public.album_photos (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  album_id TEXT NOT NULL DEFAULT 'shared' REFERENCES public.albums(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK (category IN ('gathering', 'winter', 'lights', 'gifts')),
  category_label TEXT NOT NULL CHECK (char_length(category_label) BETWEEN 1 AND 40),
  date_label TEXT NOT NULL CHECK (char_length(date_label) BETWEEN 1 AND 60),
  location TEXT NOT NULL CHECK (char_length(location) BETWEEN 1 AND 80),
  image_url TEXT NOT NULL CHECK (char_length(image_url) BETWEEN 1 AND 450000),
  storage_path TEXT CHECK (storage_path IS NULL OR char_length(storage_path) <= 512),
  wish_heading TEXT NOT NULL CHECK (char_length(wish_heading) BETWEEN 1 AND 140),
  wish_message TEXT NOT NULL CHECK (char_length(wish_message) BETWEEN 1 AND 1500),
  sender TEXT NOT NULL DEFAULT '' CHECK (char_length(sender) <= 80),
  tilt_deg NUMERIC(4,1) NOT NULL CHECK (tilt_deg BETWEEN -25 AND 25),
  page_index INTEGER NOT NULL CHECK (page_index BETWEEN 0 AND 99),
  pos_x NUMERIC(5,1) NOT NULL CHECK (pos_x BETWEEN 0 AND 100),
  pos_y NUMERIC(5,1) NOT NULL CHECK (pos_y BETWEEN 0 AND 100),
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  author_id UUID NOT NULL REFERENCES auth.users(id),
  author_name TEXT NOT NULL DEFAULT 'Thành viên' CHECK (char_length(author_name) BETWEEN 1 AND 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_album_photos_album_page
  ON public.album_photos (album_id, page_index, pos_y, id);

CREATE INDEX IF NOT EXISTS idx_album_photos_author
  ON public.album_photos (author_id);

-- 5. Inline Word-flow text per page (replaces Firestore /albums/shared/pages/{pageId})
CREATE TABLE IF NOT EXISTS public.album_pages (
  id TEXT PRIMARY KEY CHECK (id ~ '^page_([0-9]|[1-9][0-9])$'),
  album_id TEXT NOT NULL DEFAULT 'shared' REFERENCES public.albums(id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL CHECK (page_index BETWEEN 0 AND 99),
  text TEXT NOT NULL DEFAULT '' CHECK (char_length(text) <= 10000),
  updated_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by_name TEXT NOT NULL DEFAULT 'Thành viên' CHECK (char_length(updated_by_name) BETWEEN 1 AND 80),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_album_pages_album_page_index UNIQUE (album_id, page_index),
  CONSTRAINT chk_album_pages_id_matches_index CHECK (id = 'page_' || page_index::text)
);

-- 6. Admin-only audit activity log (replaces Firestore /albums/shared/activities/{activityId})
CREATE TABLE IF NOT EXISTS public.album_activities (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  album_id TEXT NOT NULL DEFAULT 'shared' REFERENCES public.albums(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (
    action IN (
      'photo_created',
      'photo_moved',
      'photo_wish_updated',
      'photo_deleted',
      'page_text_updated',
      'spread_expanded',
      'album_reset'
    )
  ),
  target_type TEXT NOT NULL CHECK (target_type IN ('photo', 'page', 'album')),
  target_id TEXT NOT NULL CHECK (char_length(target_id) BETWEEN 1 AND 128),
  target_label TEXT NOT NULL CHECK (char_length(target_label) BETWEEN 1 AND 140),
  page_index INTEGER NOT NULL CHECK (page_index BETWEEN -1 AND 99),
  actor_id UUID NOT NULL REFERENCES auth.users(id),
  actor_name TEXT NOT NULL CHECK (char_length(actor_name) BETWEEN 1 AND 80),
  actor_email TEXT NOT NULL CHECK (char_length(actor_email) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_album_activities_album_created
  ON public.album_activities (album_id, created_at DESC);

-- 7. Timestamp & profile sync triggers
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_albums_updated_at ON public.albums;
CREATE TRIGGER trg_albums_updated_at
  BEFORE UPDATE ON public.albums
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_album_photos_updated_at ON public.album_photos;
CREATE TRIGGER trg_album_photos_updated_at
  BEFORE UPDATE ON public.album_photos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_album_pages_updated_at ON public.album_pages;
CREATE TRIGGER trg_album_pages_updated_at
  BEFORE UPDATE ON public.album_pages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_auth_user_upsert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_display_name TEXT;
  v_avatar_url TEXT;
  v_verified BOOLEAN;
BEGIN
  v_display_name := LEFT(
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'name'), ''),
      NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
      'Thành viên'
    ),
    80
  );
  v_avatar_url := NEW.raw_user_meta_data ->> 'avatar_url';
  v_verified := (NEW.email_confirmed_at IS NOT NULL)
    OR COALESCE((NEW.raw_user_meta_data ->> 'email_verified')::BOOLEAN, FALSE);

  INSERT INTO public.profiles (id, display_name, avatar_url, email_verified)
  VALUES (NEW.id, v_display_name, v_avatar_url, v_verified)
  ON CONFLICT (id) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    avatar_url = EXCLUDED.avatar_url,
    email_verified = EXCLUDED.email_verified,
    updated_at = NOW();

  IF v_verified AND LOWER(COALESCE(NEW.email, '')) = 'phucba2007@gmail.com' THEN
    INSERT INTO public.admin_users (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_upsert ON auth.users;
CREATE TRIGGER on_auth_user_upsert
  AFTER INSERT OR UPDATE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_upsert();

-- 8. Realtime replication identity & publication (Presence moves to Supabase Realtime Presence)
ALTER TABLE public.albums REPLICA IDENTITY FULL;
ALTER TABLE public.album_photos REPLICA IDENTITY FULL;
ALTER TABLE public.album_pages REPLICA IDENTITY FULL;
ALTER TABLE public.album_activities REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.albums;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.album_photos;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.album_pages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.album_activities;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
