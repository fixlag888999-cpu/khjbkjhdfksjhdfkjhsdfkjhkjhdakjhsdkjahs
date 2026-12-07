import React, { useEffect, useState } from 'react';
import { Bell, Youtube } from 'lucide-react';
import { GameBrandingSettings, gameSettingsStore } from '../utils/gameSettings';

interface BottomSubscribeBannerProps {
  elapsedSecs?: number;
  totalSecs?: number;
  progressRatio?: number;
  forceVisible?: boolean;
  size?: 'full' | 'tile';
  previewSettings?: GameBrandingSettings;
  className?: string;
}

export const BottomSubscribeBanner: React.FC<BottomSubscribeBannerProps> = ({
  elapsedSecs = 0,
  totalSecs = 60,
  progressRatio,
  forceVisible = false,
  size = 'full',
  previewSettings,
  className = ''
}) => {
  const [settings, setSettings] = useState<GameBrandingSettings>(
    previewSettings || gameSettingsStore.getSettings()
  );

  useEffect(() => {
    if (previewSettings) {
      setSettings(previewSettings);
      return;
    }
    return gameSettingsStore.subscribe(setSettings);
  }, [previewSettings]);

  const subCta = (settings.subscribeCallToAction || '').trim();
  if (!subCta) return null;

  let isMidVideo = forceVisible;
  if (!isMidVideo) {
    if (typeof progressRatio === 'number') {
      const p = Math.min(1, Math.max(0, progressRatio));
      isMidVideo = p >= 0.44 && p <= 0.54;
    } else if (totalSecs > 0) {
      const winHalf = Math.min(3.5, Math.max(2.2, totalSecs * 0.055));
      const mid = totalSecs * 0.5;
      isMidVideo = elapsedSecs >= mid - winHalf && elapsedSecs <= mid + winHalf;
    }
  }
  if (!isMidVideo) return null;

  const isTile = size === 'tile';

  return (
    <div
      className={`pointer-events-none select-none flex ${className}`}
      aria-label="Mid-Video Subscribe Banner"
    >
      <div
        className={`inline-flex items-center rounded-full bg-gradient-to-r from-red-700 via-rose-600 to-amber-500 border-yellow-300/90 shadow-[0_4px_16px_rgba(0,0,0,0.88)] max-w-full ${
          isTile
            ? 'gap-1 px-2 py-0.5 border'
            : 'gap-2 px-4 py-1.5 border max-w-[92vw]'
        }`}
      >
        <Youtube className={`${isTile ? 'w-2.5 h-2.5' : 'w-4 h-4'} text-white shrink-0`} />
        <span
          className={`font-bold tracking-wide text-white truncate ${
            isTile ? 'text-[7px] sm:text-[8px]' : 'text-[11px] sm:text-xs'
          }`}
        >
          {subCta}
        </span>
        <Bell className={`${isTile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} text-yellow-200 shrink-0`} />
      </div>
    </div>
  );
};
