-- Migration 002: PostgreSQL Row Level Security (RLS) and immutability guards
-- Mirrors and hardens security invariants from Firestore rules

-- 1. Security helper functions
CREATE OR REPLACE FUNCTION public.is_verified_user()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_verified BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT (u.email_confirmed_at IS NOT NULL)
      OR COALESCE((u.raw_user_meta_data ->> 'email_verified')::BOOLEAN, FALSE)
    INTO v_verified
  FROM auth.users u
  WHERE u.id = v_uid;

  RETURN COALESCE(v_verified, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF NOT public.is_verified_user() THEN
    RETURN FALSE;
  END IF;

  SELECT LOWER(COALESCE(u.email, '')) INTO v_email
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_email = 'phucba2007@gmail.com' THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.user_id = v_uid
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '';
  END IF;

  SELECT LOWER(COALESCE(u.email, '')) INTO v_email
  FROM auth.users u
  WHERE u.id = v_uid;

  RETURN COALESCE(v_email, '');
END;
$$;

-- 2. Column-level immutability & transition guards (prevents update-gap bypasses)
CREATE OR REPLACE FUNCTION public.guard_album_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable album metadata cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  -- Non-admins may only initialize an uninitialized album or monotonically increase spread_count
  IF OLD.initialized = FALSE AND NEW.initialized = TRUE AND NEW.spread_count = OLD.spread_count THEN
    RETURN NEW;
  END IF;

  IF NEW.initialized = OLD.initialized AND NEW.spread_count >= OLD.spread_count THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Insufficient permissions to modify album metadata' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_album_update ON public.albums;
CREATE TRIGGER trg_guard_album_update
  BEFORE UPDATE ON public.albums
  FOR EACH ROW EXECUTE FUNCTION public.guard_album_update();

CREATE OR REPLACE FUNCTION public.guard_album_photo_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_only_position BOOLEAN;
  v_only_wish BOOLEAN;
BEGIN
  IF NEW.id <> OLD.id
     OR NEW.album_id <> OLD.album_id
     OR NEW.author_id <> OLD.author_id
     OR NEW.author_name <> OLD.author_name
     OR NEW.is_custom <> OLD.is_custom
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Immutable photo fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  v_only_position :=
    NEW.title = OLD.title
    AND NEW.category = OLD.category
    AND NEW.category_label = OLD.category_label
    AND NEW.date_label = OLD.date_label
    AND NEW.location = OLD.location
    AND NEW.image_url = OLD.image_url
    AND NEW.storage_path IS NOT DISTINCT FROM OLD.storage_path
    AND NEW.wish_heading = OLD.wish_heading
    AND NEW.wish_message = OLD.wish_message
    AND NEW.sender = OLD.sender
    AND NEW.tilt_deg = OLD.tilt_deg;

  v_only_wish :=
    NEW.title = OLD.title
    AND NEW.category = OLD.category
    AND NEW.category_label = OLD.category_label
    AND NEW.date_label = OLD.date_label
    AND NEW.location = OLD.location
    AND NEW.image_url = OLD.image_url
    AND NEW.storage_path IS NOT DISTINCT FROM OLD.storage_path
    AND NEW.tilt_deg = OLD.tilt_deg
    AND NEW.page_index = OLD.page_index
    AND NEW.pos_x = OLD.pos_x
    AND NEW.pos_y = OLD.pos_y;

  IF v_only_position OR v_only_wish THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Collaborators may only move photos or update wishes' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_album_photo_update ON public.album_photos;
CREATE TRIGGER trg_guard_album_photo_update
  BEFORE UPDATE ON public.album_photos
  FOR EACH ROW EXECUTE FUNCTION public.guard_album_photo_update();

-- 3. Enable Row Level Security on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_activities ENABLE ROW LEVEL SECURITY;

-- 4. Profiles policies (public display_name/avatar_url only, zero email)
DROP POLICY IF EXISTS profiles_select_public ON public.profiles;
CREATE POLICY profiles_select_public
  ON public.profiles FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 5. Admin users policies (owner read-only, no client writes)
DROP POLICY IF EXISTS admin_users_select_self ON public.admin_users;
CREATE POLICY admin_users_select_self
  ON public.admin_users FOR SELECT
  USING (auth.uid() = user_id);

-- 6. Albums policies
DROP POLICY IF EXISTS albums_select_shared ON public.albums;
CREATE POLICY albums_select_shared
  ON public.albums FOR SELECT
  USING (id = 'shared');

DROP POLICY IF EXISTS albums_insert_verified ON public.albums;
CREATE POLICY albums_insert_verified
  ON public.albums FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND id = 'shared'
    AND owner_id = auth.uid()
  );

DROP POLICY IF EXISTS albums_update_verified ON public.albums;
CREATE POLICY albums_update_verified
  ON public.albums FOR UPDATE
  USING (public.is_verified_user() AND id = 'shared')
  WITH CHECK (public.is_verified_user() AND id = 'shared');

DROP POLICY IF EXISTS albums_delete_admin ON public.albums;
CREATE POLICY albums_delete_admin
  ON public.albums FOR DELETE
  USING (public.is_admin() AND id = 'shared');

-- 7. Album photos policies
DROP POLICY IF EXISTS album_photos_select_shared ON public.album_photos;
CREATE POLICY album_photos_select_shared
  ON public.album_photos FOR SELECT
  USING (album_id = 'shared');

DROP POLICY IF EXISTS album_photos_insert_verified ON public.album_photos;
CREATE POLICY album_photos_insert_verified
  ON public.album_photos FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND author_id = auth.uid()
  );

DROP POLICY IF EXISTS album_photos_update_verified ON public.album_photos;
CREATE POLICY album_photos_update_verified
  ON public.album_photos FOR UPDATE
  USING (public.is_verified_user() AND album_id = 'shared')
  WITH CHECK (public.is_verified_user() AND album_id = 'shared');

DROP POLICY IF EXISTS album_photos_delete_owner_or_admin ON public.album_photos;
CREATE POLICY album_photos_delete_owner_or_admin
  ON public.album_photos FOR DELETE
  USING (
    public.is_verified_user()
    AND album_id = 'shared'
    AND (
      public.is_admin()
      OR (is_custom = TRUE AND author_id = auth.uid())
    )
  );

-- 8. Album pages policies
DROP POLICY IF EXISTS album_pages_select_shared ON public.album_pages;
CREATE POLICY album_pages_select_shared
  ON public.album_pages FOR SELECT
  USING (album_id = 'shared');

DROP POLICY IF EXISTS album_pages_insert_verified ON public.album_pages;
CREATE POLICY album_pages_insert_verified
  ON public.album_pages FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND updated_by = auth.uid()
  );

DROP POLICY IF EXISTS album_pages_update_verified ON public.album_pages;
CREATE POLICY album_pages_update_verified
  ON public.album_pages FOR UPDATE
  USING (public.is_verified_user() AND album_id = 'shared')
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND updated_by = auth.uid()
  );

DROP POLICY IF EXISTS album_pages_delete_verified ON public.album_pages;
CREATE POLICY album_pages_delete_verified
  ON public.album_pages FOR DELETE
  USING (public.is_verified_user() AND album_id = 'shared');

-- 9. Album activities policies (contains actor_email PII: strictly admin-only SELECT & DELETE; append-only INSERT)
DROP POLICY IF EXISTS album_activities_select_admin ON public.album_activities;
CREATE POLICY album_activities_select_admin
  ON public.album_activities FOR SELECT
  USING (public.is_admin() AND album_id = 'shared');

DROP POLICY IF EXISTS album_activities_insert_verified ON public.album_activities;
CREATE POLICY album_activities_insert_verified
  ON public.album_activities FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND actor_id = auth.uid()
    AND LOWER(actor_email) = public.current_user_email()
    AND public.current_user_email() <> ''
  );

DROP POLICY IF EXISTS album_activities_delete_admin ON public.album_activities;
CREATE POLICY album_activities_delete_admin
  ON public.album_activities FOR DELETE
  USING (public.is_admin() AND album_id = 'shared');
