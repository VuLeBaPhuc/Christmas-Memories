import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { AlbumPhoto } from '../data/albumPhotos';

interface PhotoFrameCardProps {
  photo: AlbumPhoto;
  index: number;
  isDragging?: boolean;
  isOverlayPreview?: boolean;
  layoutMode?: 'absolute' | 'float';
  onSelect: (photo: AlbumPhoto) => void;
  onDragStart?: (
    photo: AlbumPhoto,
    index: number,
    startRect: DOMRect,
    clientX: number,
    clientY: number,
    grabClientX?: number,
    grabClientY?: number
  ) => void;
}

const PIN_COLORS = [
  'bg-[#991B1B] ring-[#7F1D1D]/40',
  'bg-[#1E4D38] ring-[#143527]/40',
  'bg-[#B88635] ring-[#8A6220]/40',
];

export function PhotoFrameCard({
  photo,
  index,
  isDragging = false,
  isOverlayPreview = false,
  layoutMode = 'absolute',
  onSelect,
  onDragStart,
}: PhotoFrameCardProps) {
  const [imgError, setImgError] = useState(false);

  const cleanupWindowListenersRef = useRef<(() => void) | null>(null);
  const didDragRef = useRef<boolean>(false);

  useEffect(() => {
    setImgError(false);
  }, [photo.imageUrl]);

  useEffect(() => {
    return () => {
      cleanupWindowListenersRef.current?.();
      cleanupWindowListenersRef.current = null;
    };
  }, []);

  const pinClass = PIN_COLORS[index % PIN_COLORS.length];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isOverlayPreview) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    didDragRef.current = false;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = e.currentTarget.getBoundingClientRect();

    cleanupWindowListenersRef.current?.();

    const handleMove = (moveEvt: PointerEvent) => {
      if (moveEvt.pointerId !== pointerId) return;
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      if (Math.hypot(dx, dy) > 6) {
        didDragRef.current = true;
        cleanup();
        onDragStart?.(photo, index, startRect, moveEvt.clientX, moveEvt.clientY, startX, startY);
      }
    };

    const handleUpOrCancel = (endEvt: PointerEvent) => {
      if (endEvt.pointerId !== pointerId) return;
      cleanup();
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUpOrCancel);
      window.removeEventListener('pointercancel', handleUpOrCancel);
      cleanupWindowListenersRef.current = null;
    };

    cleanupWindowListenersRef.current = cleanup;
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUpOrCancel);
    window.addEventListener('pointercancel', handleUpOrCancel);
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isOverlayPreview) return;
    e.stopPropagation();
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    onSelect(photo);
  };

  const isFloatMode = layoutMode === 'float';

  return (
    <div
      data-photo-card={photo.id}
      role={isOverlayPreview ? undefined : 'button'}
      tabIndex={isOverlayPreview ? -1 : 0}
      aria-label={isOverlayPreview ? undefined : `Xem phóng to ảnh ${photo.title}`}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (!isOverlayPreview && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(photo);
        }
      }}
      style={{
        ...(isFloatMode || isOverlayPreview
          ? {}
          : {
              left: `${photo.posX}%`,
              top: `${photo.posY}%`,
            }),
        transform: isOverlayPreview
          ? 'scale(1.05) rotate(0deg)'
          : `rotate(${photo.tiltDeg}deg)`,
        zIndex: isOverlayPreview ? 60 : 15,
      }}
      className={`group pointer-events-auto ${
        isOverlayPreview
          ? 'relative pointer-events-none cursor-grabbing'
          : isFloatMode
          ? 'relative'
          : 'absolute'
      } w-[150px] sm:w-[178px] lg:w-[202px] select-none touch-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] ${
        isOverlayPreview
          ? ''
          : isDragging
          ? 'opacity-0 pointer-events-none'
          : 'cursor-pointer transition-transform duration-200 ease-out hover:z-30 hover:scale-[1.03]'
      }`}
    >
      {/* Subtle 3D Pushpin / Photo Tack */}
      <div
        className={`pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-30 transition-transform duration-200 ${
          isOverlayPreview ? '-translate-y-1.5 scale-110 opacity-75' : ''
        }`}
        aria-hidden="true"
      >
        <div className="relative">
          <span className="absolute top-1.5 left-1.5 w-2.5 h-3.5 rounded-full bg-[#1F1408]/30 blur-[1.5px] rotate-[26deg]" />
          <span className="absolute left-1/2 top-2.5 -translate-x-1/2 w-[2px] h-1.5 bg-[#5E5245] rounded-full" />
          <div
            className={`relative w-3.5 h-3.5 rounded-full ${pinClass} ring-2 shadow-[0_4px_6px_rgba(0,0,0,0.42),inset_0_-2px_3px_rgba(0,0,0,0.28)]`}
          >
            <span className="absolute top-0.5 left-1 w-1 h-1 rounded-full bg-white/75" />
          </div>
        </div>
      </div>

      {/* Minimal Archival White Photo Border */}
      <div
        className={`relative w-full rounded-lg bg-[#FFFEFB] border border-[#D8CBB4] p-2 ${
          isOverlayPreview
            ? 'shadow-[0_28px_46px_-10px_rgba(42,28,12,0.45),0_12px_20px_-6px_rgba(42,28,12,0.25)]'
            : 'shadow-[0_14px_24px_-10px_rgba(42,28,12,0.3),0_6px_12px_-6px_rgba(42,28,12,0.18),inset_0_1px_0_rgba(255,255,255,0.95)]'
        }`}
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded bg-[#E6DDD0] ring-1 ring-black/10">
          {!imgError ? (
            <img
              src={photo.imageUrl}
              alt={photo.title}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover pointer-events-none"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#1B3A2C] to-[#0F231B] p-2 text-center text-[#FBF7F0]">
              <ImageIcon className="h-5 w-5 text-[#D4A359]" aria-hidden="true" />
              <span className="font-serif text-[11px] font-medium truncate max-w-full">
                {photo.title}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
