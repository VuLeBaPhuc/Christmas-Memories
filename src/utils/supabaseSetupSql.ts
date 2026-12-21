import migration001 from '../../supabase/migrations/202612160001_initial_schema.sql?raw';
import migration002 from '../../supabase/migrations/202612160002_rls_policies.sql?raw';
import migration003 from '../../supabase/migrations/202612160003_storage_bucket.sql?raw';
import migration004 from '../../supabase/migrations/202612160004_yjs_collab_prep.sql?raw';
import migration005 from '../../supabase/migrations/202612190005_public_guest_access.sql?raw';

export const SUPABASE_GUEST_ACCESS_MIGRATION_SQL = [
  '-- ============================================================================',
  '-- Ký Ức Giáng Sinh — Migration 005 (Mở quyền chỉnh sửa công khai không cần đăng nhập)',
  '-- Dán và chạy trong Supabase Dashboard -> SQL Editor',
  '-- ============================================================================',
  migration005.trim(),
].join('\n\n');

export const SUPABASE_BOOTSTRAP_SQL = [
  '-- ============================================================================',
  '-- Ký Ức Giáng Sinh — Combined Supabase Setup SQL (Migrations 001 -> 005)',
  '-- Paste & Run in Supabase Dashboard -> SQL Editor',
  '-- ============================================================================',
  migration001.trim(),
  migration002.trim(),
  migration003.trim(),
  migration004.trim(),
  migration005.trim(),
].join('\n\n');
