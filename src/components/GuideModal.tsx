import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeftRight, BookOpen, ImagePlus, Move, PenLine, X } from 'lucide-react';

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const GUIDE_ITEMS = [
  {
    icon: PenLine,
    title: 'Tự động sang trang khi đầy',
    description:
      'Không cần đăng nhập. Nhấp đúp vào nền giấy để viết trực tiếp; khi văn bản đầy một trang sẽ tự động chuyển tiếp sang trang sau thay vì kéo dài trang.',
  },
  {
    icon: ImagePlus,
    title: 'Tải 1 hoặc nhiều ảnh cùng lúc',
    description:
      'Bấm “Thêm ảnh” ở góc trên để chọn một hoặc nhiều ảnh trực tiếp từ thiết bị. Ảnh dư (quá 2 ảnh/trang) sẽ tự động dàn sang các trang kế tiếp.',
  },
  {
    icon: Move,
    title: 'Kéo thả xuyên trang & bấm để phóng to',
    description:
      'Giữ chuột để di chuyển ảnh quanh trang; kéo ra sát mép bìa 0,5 giây để tự lật trang. Bấm nhẹ vào ảnh để xem phóng to hoặc xóa ảnh.',
  },
  {
    icon: ArrowLeftRight,
    title: 'Lật trang & đồng bộ tức thì',
    description:
      'Dùng hai nút mũi tên cuối sách để chuyển trang (tự động mở thêm trang khi sang cuối). Mọi thay đổi được lưu và cập nhật ngay cho mọi người.',
  },
];

export function GuideModal({ isOpen, onClose }: GuideModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A17]/50 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white text-[#1F1A17] border border-[#E6DEC8] shadow-2xl overflow-hidden my-auto"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1F1A17]/10 bg-[#FAF6EE]">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#991B1B] text-white">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="guide-modal-title" className="font-serif text-lg font-semibold text-[#1F1A17]">
                    Hướng Dẫn Sử Dụng Photobook
                  </h2>
                  <p className="text-[11px] text-[#6B5D52]">
                    Lưu giữ khoảnh khắc & câu chuyện mùa Giáng sinh
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#574B42] hover:bg-[#1F1A17]/5 transition-colors cursor-pointer"
                aria-label="Đóng hướng dẫn"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Guide Steps */}
            <div className="p-6 space-y-4">
              {GUIDE_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-3.5">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D8CBB4] bg-[#FAF6EE] text-[#991B1B]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#1F1A17]">{item.title}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#5C5147]">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}

              <div className="pt-3 border-t border-[#1F1A17]/10 flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#7A6B5D]">
                  Mọi thay đổi được đồng bộ trực tiếp cho tất cả mọi người.
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#991B1B] px-5 py-2 text-xs font-medium text-white shadow-sm hover:bg-[#7F1D1D] transition-colors cursor-pointer shrink-0"
                >
                  Bắt đầu ngay
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
