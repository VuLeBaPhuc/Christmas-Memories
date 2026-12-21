import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, ArrowRight, Image as ImageIcon, Loader2, Trash2, X } from 'lucide-react';
import type { AlbumPhoto } from '../data/albumPhotos';

interface ZoomAlbumModalProps {
  photo: AlbumPhoto | null;
  currentIndex: number;
  totalCount: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onDeletePhoto?: (id: string) => Promise<void> | void;
}

export function ZoomAlbumModal({
  photo,
  currentIndex,
  totalCount,
  onClose,
  onPrev,
  onNext,
  onDeletePhoto,
}: ZoomAlbumModalProps) {
  const [imgError, setImgError] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (photo) {
      setImgError(false);
      setActionError('');
      setIsDeleting(false);
    }
  }, [photo]);

  useEffect(() => {
    if (!photo) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowLeft') {
        onPrev();
      } else if (event.key === 'ArrowRight') {
        onNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photo, onClose, onPrev, onNext]);

  const handleDeleteClick = async () => {
    if (!photo || !onDeletePhoto || isDeleting) return;
    setActionError('');
    setIsDeleting(true);
    try {
      await onDeletePhoto(photo.id);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setActionError(
        raw.includes('PERMISSION_DENIED') ||
          raw.includes('row-level security') ||
          raw.includes('42501')
          ? 'Supabase chưa mở quyền xóa công khai (chạy Migration 005).'
          : 'Không thể xóa ảnh lúc này. Vui lòng thử lại.'
      );
      setIsDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      {photo && (
        <motion.div
          key="zoom-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A17]/75 backdrop-blur-sm p-4 md:p-8"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh phóng to"
        >
          <motion.div
            key={photo.id}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex flex-col w-full max-w-4xl max-h-[92vh] rounded-2xl bg-[#FDF9F1] border border-[#DDD3C0] shadow-[0_32px_90px_-15px_rgba(31,26,23,0.45)] overflow-hidden"
          >
            {/* Minimal Top Controls */}
            <div className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-5 py-3 border-b border-[#1F1A17]/10 bg-white">
              <span className="text-xs font-semibold tabular-nums text-[#5C5147]">
                {String(currentIndex + 1).padStart(2, '0')} / {String(totalCount).padStart(2, '0')}
              </span>

              <div className="flex items-center gap-2">
                {totalCount > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={onPrev}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#352E28] hover:bg-[#1F1A17]/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] cursor-pointer"
                      aria-label="Ảnh trước"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#352E28] hover:bg-[#1F1A17]/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] cursor-pointer"
                      aria-label="Ảnh tiếp theo"
                    >
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </>
                )}

                {onDeletePhoto && (
                  <button
                    type="button"
                    onClick={handleDeleteClick}
                    disabled={isDeleting}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#991B1B]/25 px-3 text-xs font-medium text-[#991B1B] hover:bg-[#991B1B]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] cursor-pointer disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isDeleting ? 'Đang xóa...' : 'Xóa ảnh'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1F1A17] px-3 text-xs font-medium text-[#FAF6EE] hover:bg-[#352E28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] cursor-pointer"
                  aria-label="Đóng khung ảnh"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Đóng</span>
                </button>
              </div>
            </div>

            {actionError && (
              <div className="shrink-0 bg-[#991B1B]/10 px-5 py-2 text-xs font-medium text-[#991B1B]">
                {actionError}
              </div>
            )}

            {/* Unobstructed Zoomed Image */}
            <div className="flex-1 min-h-0 flex items-center justify-center bg-[#F3ECE0] p-4 sm:p-6">
              {!imgError ? (
                <img
                  src={photo.imageUrl}
                  alt={photo.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="max-h-[76vh] w-auto max-w-full rounded-lg object-contain shadow-[0_18px_40px_-14px_rgba(31,26,23,0.28)] bg-white p-1.5 border border-[#E6DEC8]"
                />
              ) : (
                <div className="flex h-64 w-full max-w-md flex-col items-center justify-center gap-3 rounded-xl bg-gradient-to-br from-[#1B3A2C] to-[#0F231B] p-6 text-center text-[#FBF7F0]">
                  <ImageIcon className="h-10 w-10 text-[#D4A359]" aria-hidden="true" />
                  <span className="font-serif text-base">Không tải được ảnh</span>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
