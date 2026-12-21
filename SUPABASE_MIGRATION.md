# Hướng Dẫn Cấu Hình & Vận Hành Supabase (Ký Ức Giáng Sinh)

Ứng dụng đã hoàn tất chuyển đổi toàn bộ backend từ Firebase sang **Supabase** (PostgreSQL, Supabase Auth Google OAuth, Supabase Storage, Supabase Realtime, Row Level Security) và chuẩn bị sẵn kiến trúc **Yjs + Supabase Realtime Broadcast** cho giai đoạn cộng tác văn bản nâng cao.

## 1. Biến Môi Trường Bắt Buộc

Thiết lập hai biến môi trường công khai sau trong môi trường chạy (Vite / AI Studio Secrets):

- `VITE_SUPABASE_URL`: Project URL trong Supabase Dashboard (**Project Settings → API**)
- `VITE_SUPABASE_ANON_KEY`: `anon` / `publishable` key công khai

> **Bảo mật**: Tuyệt đối không đưa `service_role` key hoặc mật khẩu database vào mã nguồn frontend.

## 2. Áp Dụng Các File SQL Migration

Chạy lần lượt 4 file migration trong thư mục `supabase/migrations/` qua Supabase CLI (`supabase db push`) hoặc SQL Editor của Supabase Dashboard theo đúng thứ tự:

1. `202612160001_initial_schema.sql` — Tạo bảng `profiles`, `admin_users`, `albums`, `album_photos`, `album_pages`, `album_activities`, trigger tự động đồng bộ hồ sơ/quản trị viên và bật `supabase_realtime`.
2. `202612160002_rls_policies.sql` — Bật Row Level Security (RLS), hàm kiểm tra `is_verified_user()` / `is_admin()`, trigger khóa cột bất biến và bảo vệ `actor_email` PII chỉ dành cho quản trị viên.
3. `202612160003_storage_bucket.sql` — Tạo bucket công khai `photobook-images` cùng chính sách upload theo thư mục `<auth.uid()>` và xóa theo chủ sở hữu / quản trị viên.
4. `202612160004_yjs_collab_prep.sql` — Chuẩn bị bảng `collaborative_documents` và `collaborative_document_updates` phục vụ đồng bộ CRDT Yjs + Supabase Realtime Broadcast trong tương lai.

## 3. Cấu Hình Google OAuth Trên Supabase

1. Trong Supabase Dashboard, vào **Authentication → Providers → Google**, bật Google Provider và điền Google OAuth Client ID / Client Secret của bạn.
2. Trong **Authentication → URL Configuration**:
   - Đặt **Site URL** là URL ứng dụng của bạn.
   - Thêm URL preview và URL chia sẻ vào danh sách **Redirect URLs**.

## 4. Kiến Trúc Cộng Tác Yjs Đã Chuẩn Bị (Phase 7)

- Supabase Realtime Broadcast và Presence **không tự cung cấp cơ chế CRDT chống xung đột**; mọi bản cập nhật văn bản cộng tác tương lai sẽ được tạo qua **Yjs** (`src/services/collaborativeDocService.ts`), truyền delta nhị phân qua kênh `collab:album:shared:page:<n>` và lưu tăng dần vào `collaborative_document_updates` kèm nén snapshot định kỳ vào `collaborative_documents`.
