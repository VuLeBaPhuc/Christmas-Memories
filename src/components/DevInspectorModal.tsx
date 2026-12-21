import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Code2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { AlbumPhoto } from '../data/albumPhotos';
import {
  subscribeSharedActivities,
  type ActivityAction,
  type AlbumActivity,
  type AlbumPresence,
} from '../services/sharedAlbumService';

interface DevInspectorModalProps {
  isOpen: boolean;
  photos: AlbumPhoto[];
  pageTexts: Record<number, string>;
  totalSpreads: number;
  activePresences: AlbumPresence[];
  isResetting?: boolean;
  onResetAlbum?: () => void;
  onClose: () => void;
}

type DevTab = 'photos' | 'activities';
type PhotoFilter = 'all' | 'custom';
type ActivityFilter = 'all' | 'photo' | 'page' | 'album';

const ACTION_LABELS: Record<ActivityAction, string> = {
  photo_created: 'Đăng ảnh mới',
  photo_moved: 'Di chuyển ảnh',
  photo_wish_updated: 'Sửa lời chúc',
  photo_deleted: 'Xóa ảnh',
  page_text_updated: 'Chỉnh sửa văn bản',
  spread_expanded: 'Mở rộng trang',
  album_reset: 'Khôi phục mặc định',
};

function formatDateTimeVi(ms?: number): string {
  if (!ms || Number.isNaN(ms)) return 'Chưa đồng bộ';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

const DEV_ACCESS_HASH = '39954982849e3683bc4c9e91e1323da00bc3acb96f59a542fd62d1833639d0b7';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function DevInspectorModal({
  isOpen,
  photos,
  pageTexts,
  totalSpreads,
  activePresences,
  isResetting = false,
  onResetAlbum,
  onClose,
}: DevInspectorModalProps) {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const [activeTab, setActiveTab] = useState<DevTab>('photos');
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>('all');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [activities, setActivities] = useState<AlbumActivity[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  const [activitiesError, setActivitiesError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setIsUnlocked(false);
      setPasswordInput('');
      setShowPassword(false);
      setPasswordError('');
      setIsVerifying(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !isUnlocked) return;
    setIsLoadingActivities(true);
    setActivitiesError('');

    const unsubscribe = subscribeSharedActivities({
      onActivitiesUpdate: (items) => {
        setActivities(items);
        setIsLoadingActivities(false);
      },
      onError: () => {
        setActivitiesError('Không thể tải nhật ký chỉnh sửa. Vui lòng kiểm tra Migration 005 trên Supabase.');
        setIsLoadingActivities(false);
      },
    });

    return () => unsubscribe();
  }, [isOpen, isUnlocked]);

  const handleUnlockSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isVerifying) return;
    if (!passwordInput) {
      setPasswordError('Vui lòng nhập mật khẩu.');
      return;
    }
    setPasswordError('');
    setIsVerifying(true);
    try {
      const hashed = await sha256Hex(passwordInput);
      if (hashed === DEV_ACCESS_HASH) {
        setIsUnlocked(true);
        setPasswordInput('');
      } else {
        setPasswordError('Mật khẩu không đúng. Vui lòng thử lại.');
      }
    } catch {
      setPasswordError('Trình duyệt không hỗ trợ xác thực mật khẩu lúc này.');
    } finally {
      setIsVerifying(false);
    }
  };

  const customPhotosCount = useMemo(
    () => photos.filter((p) => Boolean(p.isCustom)).length,
    [photos]
  );

  const nonEmptyPagesCount = useMemo(
    () => Object.values(pageTexts).filter((text) => text.trim().length > 0).length,
    [pageTexts]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredPhotos = useMemo(() => {
    return photos
      .filter((p) => (photoFilter === 'custom' ? Boolean(p.isCustom) : true))
      .filter((p) => {
        if (!normalizedQuery) return true;
        const uploader = (p.authorName || (p.isCustom ? 'Thành viên' : 'Hệ thống')).toLowerCase();
        const pageStr = `trang ${p.pageIndex + 1}`;
        return (
          p.title.toLowerCase().includes(normalizedQuery) ||
          uploader.includes(normalizedQuery) ||
          p.location.toLowerCase().includes(normalizedQuery) ||
          pageStr.includes(normalizedQuery)
        );
      })
      .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
  }, [photos, photoFilter, normalizedQuery]);

  const filteredActivities = useMemo(() => {
    return activities
      .filter((a) => (activityFilter === 'all' ? true : a.targetType === activityFilter))
      .filter((a) => {
        if (!normalizedQuery) return true;
        return (
          a.actorName.toLowerCase().includes(normalizedQuery) ||
          a.actorEmail.toLowerCase().includes(normalizedQuery) ||
          a.targetLabel.toLowerCase().includes(normalizedQuery) ||
          ACTION_LABELS[a.action].toLowerCase().includes(normalizedQuery)
        );
      });
  }, [activities, activityFilter, normalizedQuery]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A17]/55 backdrop-blur-sm p-4 md:p-6 overflow-y-auto"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-inspector-title"
        >
          {!isUnlocked ? (
            <motion.form
              key="dev-lock"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleUnlockSubmit}
              className="w-full max-w-sm rounded-2xl bg-white text-[#1F1A17] border border-[#DDD3C0] shadow-2xl overflow-hidden my-auto"
            >
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#1F1A17]/10 bg-[#FAF6EE]">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1F1A17] text-white">
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="dev-inspector-title"
                      className="font-serif text-base font-semibold text-[#1F1A17]"
                    >
                      Mở khóa Dev
                    </h2>
                    <p className="text-[11px] text-[#6B5D52]">
                      Nhập mật khẩu để truy cập bảng thông số
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Đóng"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5C5147] hover:bg-[#1F1A17]/10 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <label
                    htmlFor="dev-password-input"
                    className="block text-xs font-medium text-[#352E28] mb-1.5"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <input
                      id="dev-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        if (passwordError) setPasswordError('');
                      }}
                      autoFocus
                      autoComplete="off"
                      placeholder="Nhập mật khẩu..."
                      className="w-full rounded-lg border border-[#DDD3C0] bg-[#FAF6EE]/50 pl-3 pr-10 py-2 text-sm text-[#1F1A17] focus:border-[#991B1B] focus:outline-none focus:ring-2 focus:ring-[#991B1B]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute inset-y-0 right-0 flex items-center justify-center w-9 text-[#6B5D52] hover:text-[#1F1A17] cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {passwordError && (
                    <p className="mt-1.5 text-xs font-medium text-[#991B1B]" role="alert">
                      {passwordError}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-[#DDD3C0] bg-white px-3.5 py-2 text-xs font-medium text-[#544639] hover:bg-[#FAF6EE] transition-colors cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isVerifying}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-4 py-2 text-xs font-medium text-white hover:bg-[#7F1D1D] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isVerifying && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    <span>Mở khóa</span>
                  </button>
                </div>
              </div>
            </motion.form>
          ) : (
          <motion.div
            key="dev-panel"
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl rounded-2xl bg-white text-[#1F1A17] border border-[#DDD3C0] shadow-2xl overflow-hidden my-auto"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#1F1A17]/10 bg-[#FAF6EE]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1F1A17] text-white">
                  <Code2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="dev-inspector-title"
                    className="font-serif text-lg font-semibold text-[#1F1A17] truncate"
                  >
                    Bảng Thông Số Dành Cho Dev
                  </h2>
                  <p className="text-xs text-[#6B5D52] truncate">
                    Theo dõi ảnh đã đăng, tác giả, thời điểm tải lên và nhật ký chỉnh sửa
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onResetAlbum && (
                  <button
                    type="button"
                    onClick={onResetAlbum}
                    disabled={isResetting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#991B1B]/30 bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#991B1B] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isResetting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isResetting ? 'Đang khôi phục...' : 'Khôi phục album mặc định'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Đóng bảng thông số Dev"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#574B42] hover:bg-[#1F1A17]/5 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* 4-Column Summary Strip (flat hairline dividers, tabular-nums) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#1F1A17]/10 border-b border-[#1F1A17]/10 bg-white">
              <div className="px-6 py-4">
                <p className="text-xs text-[#6B5D52]">Tổng số ảnh</p>
                <p className="mt-1 text-2xl font-semibold text-[#1F1A17] tabular-nums">
                  {photos.length}
                </p>
                <p className="mt-0.5 text-[11px] text-[#7A6B5D] tabular-nums">
                  {customPhotosCount} ảnh người dùng · {photos.length - customPhotosCount} ảnh mẫu
                </p>
              </div>

              <div className="px-6 py-4">
                <p className="text-xs text-[#6B5D52]">Trang đang mở</p>
                <p className="mt-1 text-2xl font-semibold text-[#1F1A17] tabular-nums">
                  {totalSpreads * 2}
                </p>
                <p className="mt-0.5 text-[11px] text-[#7A6B5D] tabular-nums">
                  {nonEmptyPagesCount} trang có văn bản
                </p>
              </div>

              <div className="px-6 py-4">
                <p className="text-xs text-[#6B5D52]">Lượt chỉnh sửa</p>
                <p className="mt-1 text-2xl font-semibold text-[#1F1A17] tabular-nums">
                  {isLoadingActivities ? '…' : activities.length}
                </p>
                <p className="mt-0.5 text-[11px] text-[#7A6B5D]">
                  Ghi nhận tối đa 100 thao tác gần nhất
                </p>
              </div>

              <div className="px-6 py-4">
                <p className="text-xs text-[#6B5D52]">Đang gõ trực tiếp</p>
                <p className="mt-1 text-2xl font-semibold text-[#1E4D38] tabular-nums">
                  {activePresences.length}
                </p>
                <p className="mt-0.5 text-[11px] text-[#7A6B5D] truncate">
                  {activePresences.length > 0
                    ? activePresences.map((p) => p.displayName).join(', ')
                    : 'Chưa có phiên chỉnh sửa đang mở'}
                </p>
              </div>
            </div>

            {/* Toolbar: Tabs + Filter + Search */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-[#1F1A17]/10 bg-[#FAF6EE]/60">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 rounded-lg bg-[#EFE7D8] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('photos')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'photos'
                        ? 'bg-white text-[#1F1A17] shadow-xs'
                        : 'text-[#5C5147] hover:text-[#1F1A17]'
                    }`}
                  >
                    Thông số ảnh ({photos.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activities')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'activities'
                        ? 'bg-white text-[#1F1A17] shadow-xs'
                        : 'text-[#5C5147] hover:text-[#1F1A17]'
                    }`}
                  >
                    Nhật ký chỉnh sửa ({activities.length})
                  </button>
                </div>

                {activeTab === 'photos' ? (
                  <div className="flex items-center gap-1 rounded-lg bg-[#EFE7D8] p-1">
                    <button
                      type="button"
                      onClick={() => setPhotoFilter('all')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        photoFilter === 'all'
                          ? 'bg-white text-[#991B1B] shadow-xs'
                          : 'text-[#5C5147] hover:text-[#1F1A17]'
                      }`}
                    >
                      Tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoFilter('custom')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        photoFilter === 'custom'
                          ? 'bg-white text-[#991B1B] shadow-xs'
                          : 'text-[#5C5147] hover:text-[#1F1A17]'
                      }`}
                    >
                      Thành viên đăng ({customPhotosCount})
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 rounded-lg bg-[#EFE7D8] p-1">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'photo', label: 'Ảnh' },
                        { id: 'page', label: 'Văn bản' },
                        { id: 'album', label: 'Trang sách' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActivityFilter(item.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          activityFilter === item.id
                            ? 'bg-white text-[#991B1B] shadow-xs'
                            : 'text-[#5C5147] hover:text-[#1F1A17]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#7A6B5D]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm ảnh, tên, email, trang..."
                  className="w-full rounded-lg border border-[#1F1A17]/15 bg-white pl-8 pr-3 py-1.5 text-xs text-[#1F1A17] placeholder:text-[#8A7968] focus:border-[#991B1B] focus:outline-none"
                />
              </div>
            </div>

            {/* Table Viewport */}
            <div className="max-h-[430px] overflow-y-auto">
              {activeTab === 'photos' ? (
                filteredPhotos.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <ImageIcon className="mx-auto h-8 w-8 text-[#98897A]" aria-hidden="true" />
                    <p className="mt-2 text-sm font-medium text-[#1F1A17]">
                      Chưa có ảnh nào khớp bộ lọc
                    </p>
                    <p className="mt-1 text-xs text-[#6B5D52]">
                      Thử xóa từ khóa tìm kiếm hoặc chuyển sang bộ lọc Tất cả.
                    </p>
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#FAF6EE] text-[#5C5147] border-b border-[#1F1A17]/10">
                      <tr>
                        <th className="py-2.5 pl-6 pr-3 font-medium">Ảnh & Tên kỷ niệm</th>
                        <th className="py-2.5 px-3 font-medium">Trang</th>
                        <th className="py-2.5 px-3 font-medium">Đăng lên bởi</th>
                        <th className="py-2.5 px-3 font-medium">Ngày đăng</th>
                        <th className="py-2.5 pl-3 pr-6 font-medium text-right">Cập nhật gần nhất</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F1A17]/10">
                      {filteredPhotos.map((photo) => {
                        const uploader =
                          photo.authorName || (photo.isCustom ? 'Thành viên' : 'Hệ thống');
                        return (
                          <tr
                            key={photo.id}
                            className="hover:bg-[#FAF6EE]/60 transition-colors"
                          >
                            <td className="py-2.5 pl-6 pr-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={photo.imageUrl}
                                  alt={photo.title}
                                  referrerPolicy="no-referrer"
                                  className="h-9 w-12 shrink-0 rounded border border-[#1F1A17]/10 object-cover bg-[#EFE7D8]"
                                />
                                <div className="min-w-0">
                                  <p className="font-medium text-[#1F1A17] truncate max-w-[220px]">
                                    {photo.title}
                                  </p>
                                  <p className="text-[11px] text-[#7A6B5D] truncate max-w-[220px]">
                                    {photo.isCustom ? 'Thành viên tải lên' : 'Ảnh mẫu mặc định'} ·{' '}
                                    {photo.location}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[#352E28] whitespace-nowrap">
                              Trang {String(photo.pageIndex + 1).padStart(2, '0')}
                            </td>
                            <td className="py-2.5 px-3 text-[#1F1A17] font-medium whitespace-nowrap">
                              {uploader}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[#5C5147] whitespace-nowrap">
                              {formatDateTimeVi(photo.createdAtMs)}
                            </td>
                            <td className="py-2.5 pl-3 pr-6 font-mono tabular-nums text-[#5C5147] text-right whitespace-nowrap">
                              {formatDateTimeVi(photo.updatedAtMs)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              ) : isLoadingActivities ? (
                <div className="px-6 py-12 flex items-center justify-center gap-2 text-xs text-[#5C5147]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#991B1B]" aria-hidden="true" />
                  <span>Đang tải nhật ký chỉnh sửa...</span>
                </div>
              ) : activitiesError ? (
                <div className="px-6 py-10 text-center text-xs font-medium text-[#991B1B]">
                  {activitiesError}
                </div>
              ) : filteredActivities.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <Code2 className="mx-auto h-8 w-8 text-[#98897A]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-[#1F1A17]">
                    Chưa có lịch sử chỉnh sửa nào được ghi nhận
                  </p>
                  <p className="mt-1 text-xs text-[#6B5D52]">
                    Khi có người thêm ảnh, kéo ảnh hoặc sửa văn bản trên trang, nhật ký sẽ hiện tại đây.
                  </p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#FAF6EE] text-[#5C5147] border-b border-[#1F1A17]/10">
                    <tr>
                      <th className="py-2.5 pl-6 pr-3 font-medium">Thời điểm</th>
                      <th className="py-2.5 px-3 font-medium">Người chỉnh sửa</th>
                      <th className="py-2.5 px-3 font-medium">Hành động</th>
                      <th className="py-2.5 pl-3 pr-6 font-medium">Chi tiết / Trang</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F1A17]/10">
                    {filteredActivities.map((act) => (
                      <tr
                        key={act.id}
                        className="hover:bg-[#FAF6EE]/60 transition-colors"
                      >
                        <td className="py-2.5 pl-6 pr-3 font-mono tabular-nums text-[#5C5147] whitespace-nowrap">
                          {formatDateTimeVi(act.createdAtMs)}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-medium text-[#1F1A17] whitespace-nowrap">
                            {act.actorName}
                          </p>
                          {act.actorEmail && (
                            <p className="text-[11px] text-[#7A6B5D] whitespace-nowrap">
                              {act.actorEmail}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-[#991B1B] whitespace-nowrap">
                          {ACTION_LABELS[act.action]}
                        </td>
                        <td className="py-2.5 pl-3 pr-6 text-[#352E28]">
                          <span className="line-clamp-1">{act.targetLabel}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
