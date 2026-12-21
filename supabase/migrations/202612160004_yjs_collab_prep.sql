-- Migration 004: Phase 7 preparation for future Yjs + Supabase Realtime Broadcast collaboration
-- Separates CRDT binary state & incremental delta updates from ordinary album_pages records.

CREATE TABLE IF NOT EXISTS public.collaborative_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_key TEXT NOT NULL UNIQUE CHECK (document_key ~ '^album:shared:page:([0-9]|[1-9][0-9])$'),
  album_id TEXT NOT NULL DEFAULT 'shared' REFERENCES public.albums(id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL CHECK (page_index BETWEEN 0 AND 99),
  snapshot_state BYTEA,
  state_vector BYTEA,
  latest_seq BIGINT NOT NULL DEFAULT 0,
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_collab_docs_album_page UNIQUE (album_id, page_index)
);

CREATE TABLE IF NOT EXISTS public.collaborative_document_updates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES public.collaborative_documents(id) ON DELETE CASCADE,
  update_payload BYTEA NOT NULL CHECK (octet_length(update_payload) BETWEEN 1 AND 65536),
  author_id UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_collab_updates_doc_id
  ON public.collaborative_document_updates (document_id, id);

DROP TRIGGER IF EXISTS trg_collab_docs_updated_at ON public.collaborative_documents;
CREATE TRIGGER trg_collab_docs_updated_at
  BEFORE UPDATE ON public.collaborative_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.collaborative_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collaborative_document_updates ENABLE ROW LEVEL SECURITY;

-- Public read matches the shared photobook view-only model
DROP POLICY IF EXISTS collab_docs_select_shared ON public.collaborative_documents;
CREATE POLICY collab_docs_select_shared
  ON public.collaborative_documents FOR SELECT
  USING (album_id = 'shared');

DROP POLICY IF EXISTS collab_docs_insert_verified ON public.collaborative_documents;
CREATE POLICY collab_docs_insert_verified
  ON public.collaborative_documents FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND (updated_by IS NULL OR updated_by = auth.uid())
  );

DROP POLICY IF EXISTS collab_docs_update_verified ON public.collaborative_documents;
CREATE POLICY collab_docs_update_verified
  ON public.collaborative_documents FOR UPDATE
  USING (public.is_verified_user() AND album_id = 'shared')
  WITH CHECK (
    public.is_verified_user()
    AND album_id = 'shared'
    AND updated_by = auth.uid()
  );

DROP POLICY IF EXISTS collab_docs_delete_admin ON public.collaborative_documents;
CREATE POLICY collab_docs_delete_admin
  ON public.collaborative_documents FOR DELETE
  USING (public.is_admin() AND album_id = 'shared');

DROP POLICY IF EXISTS collab_updates_select_shared ON public.collaborative_document_updates;
CREATE POLICY collab_updates_select_shared
  ON public.collaborative_document_updates FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.collaborative_documents d
      WHERE d.id = document_id AND d.album_id = 'shared'
    )
  );

DROP POLICY IF EXISTS collab_updates_insert_verified ON public.collaborative_document_updates;
CREATE POLICY collab_updates_insert_verified
  ON public.collaborative_document_updates FOR INSERT
  WITH CHECK (
    public.is_verified_user()
    AND author_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.collaborative_documents d
      WHERE d.id = document_id AND d.album_id = 'shared'
    )
  );

DROP POLICY IF EXISTS collab_updates_delete_admin ON public.collaborative_document_updates;
CREATE POLICY collab_updates_delete_admin
  ON public.collaborative_document_updates FOR DELETE
  USING (public.is_admin());
