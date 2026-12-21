import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

function shouldPromptRotate(): boolean {
  if (typeof window === 'undefined') return false;
  const isPortrait = window.matchMedia('(orientation: portrait)').matches;
  const isSmallWidth = window.matchMedia('(max-width: 767px)').matches;
  const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
  const isMediumTouchPortrait =
    isTouchDevice && window.matchMedia('(max-width: 900px)').matches;
  return isPortrait && (isSmallWidth || isMediumTouchPortrait);
}

export function RotateDeviceOverlay() {
  const [showOverlay, setShowOverlay] = useState<boolean>(() => shouldPromptRotate());

  useEffect(() => {
    const update = () => setShowOverlay(shouldPromptRotate());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  if (!showOverlay) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rotate-device-title"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#F3EBD9] px-6 text-center text-[#1F1A17]"
    >
      {/* Subtle archival border matching the photobook desk-mat */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-2xl border border-[#B89D76]/45"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-6 rounded-xl border border-dashed border-[#B89D76]/30"
      />

      <div className="relative z-10 max-w-xs flex flex-col items-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-2xl border border-[#D4A359]/60 bg-[#FDF9F1] shadow-[0_14px_30px_-18px_rgba(45,32,16,0.35)]">
          <Smartphone
            className="h-9 w-9 text-[#991B1B] animate-phone-rotate"
            aria-hidden="true"
          />
        </div>

        <p className="text-xs font-semibold tracking-wide text-[#991B1B]">
          Ký Ức Giáng Sinh
        </p>

        <h2
          id="rotate-device-title"
          className="mt-2 font-serif text-2xl font-semibold leading-snug text-[#1F1A17] [text-wrap:balance]"
        >
          Vui lòng xoay ngang điện thoại
        </h2>

        <p className="mt-3 text-sm leading-relaxed text-[#5C5147]">
          Photobook đôi hiển thị trọn vẹn và dễ xem nhất ở chế độ màn hình ngang. Hãy xoay điện
          thoại để mở trang sách.
        </p>
      </div>
    </div>
  );
}
