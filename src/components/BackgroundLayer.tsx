import { useState } from 'react';
import christmasBgImg from '../assets/images/christmas_minimal_bg_1797771321403.jpg';

export function BackgroundLayer() {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      data-layer="background"
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden bg-[#F5EFE2]"
      aria-hidden="true"
    >
      {/* Warm fallback gradient if image fails to load */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at center, #FBF7EF 0%, #EFE5D1 65%, #E3D5BC 100%)',
        }}
      />

      {/* Minimalist serene Christmas linen & golden bokeh background */}
      {!imgFailed && (
        <img
          src={christmasBgImg}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-center scale-[1.01]"
        />
      )}

      {/* Very light center veil to keep serif type effortlessly crisp */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 70% at 50% 48%, rgba(253, 249, 241, 0.28) 0%, rgba(253, 249, 241, 0.08) 60%, rgba(160, 134, 96, 0.06) 100%)',
        }}
      />

      {/* Soft warm edge vignette */}
      <div className="absolute inset-0 shadow-[inset_0_0_80px_rgba(120,96,64,0.12)]" />
    </div>
  );
}
