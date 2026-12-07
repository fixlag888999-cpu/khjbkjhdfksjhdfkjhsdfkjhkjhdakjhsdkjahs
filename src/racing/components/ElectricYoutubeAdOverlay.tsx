import React, { useEffect, useId, useState } from 'react';
import { GameBrandingSettings, gameSettingsStore } from '../utils/gameSettings';

interface ElectricYoutubeAdOverlayProps {
  className?: string;
  compact?: boolean;
  size?: 'full' | 'compact' | 'tile';
  previewSettings?: GameBrandingSettings;
}

const SleekYoutubePlayIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-3.5' }) => {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 28 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="28" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff2a4d" />
          <stop offset="100%" stopColor="#d90429" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="27" height="19" rx="5.5" fill={`url(#${gradId})`} />
      <path d="M11.5 6.2L18.2 10L11.5 13.8V6.2Z" fill="#ffffff" />
    </svg>
  );
};

export const ElectricYoutubeAdOverlay: React.FC<ElectricYoutubeAdOverlayProps> = ({
  className = '',
  compact = false,
  size,
  previewSettings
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

  if (!previewSettings && !settings.showRightAdOverlay) {
    return null;
  }

  const isEn = settings.contentLanguage === 'en';
  const hasAnyContent =
    settings.gameName.trim() ||
    settings.youtubeChannel.trim() ||
    Boolean(settings.channelLogoDataUrl);

  if (!hasAnyContent) return null;

  const resolvedSize = size || (compact ? 'compact' : 'full');
  const isTile = resolvedSize === 'tile';
  const isCompact = resolvedSize === 'compact';

  return (
    <div
      className={`pointer-events-none select-none ${className}`}
      aria-label="YouTube Channel Fixed Badge"
    >
      {/* Biểu tượng & Tên Kênh YouTube thanh mảnh, sắc nét, không khung viền ngoài */}
      <div
        className={`flex items-center drop-shadow-[0_1px_4px_rgba(0,0,0,0.92)] ${
          isTile ? 'gap-1.5 max-w-[118px]' : isCompact ? 'gap-1.5 max-w-[168px]' : 'gap-2 max-w-[205px]'
        }`}
      >
        {settings.channelLogoDataUrl ? (
          <img
            src={settings.channelLogoDataUrl}
            alt={settings.youtubeChannel || 'YouTube Logo'}
            className={`${
              isTile ? 'w-4 h-4' : isCompact ? 'w-[22px] h-[22px]' : 'w-[26px] h-[26px]'
            } rounded-full object-cover ring-1 ring-white/35 shadow-sm shrink-0`}
          />
        ) : (
          <SleekYoutubePlayIcon
            className={`shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)] ${
              isTile ? 'w-[14px] h-[10px]' : isCompact ? 'w-[18px] h-[13px]' : 'w-5 h-3.5'
            }`}
          />
        )}

        <div className="min-w-0 flex-1 text-left">
          <div
            className={`font-sans font-semibold uppercase text-rose-200/90 truncate [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] ${
              isTile ? 'text-[5px] tracking-[0.08em] leading-tight' : 'text-[6.5px] tracking-[0.12em] leading-tight'
            }`}
          >
            {isEn ? 'YOUTUBE CHANNEL' : 'KÊNH YOUTUBE'}
          </div>
          {settings.youtubeChannel.trim() && (
            <div
              className={`font-bold text-white tracking-tight truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.98)] ${
                isTile ? 'text-[8px] leading-tight' : isCompact ? 'text-[10.5px] leading-tight' : 'text-xs leading-tight'
              }`}
            >
              {settings.youtubeChannel}
            </div>
          )}
          {settings.gameName.trim() && (
            <div
              className={`font-semibold uppercase tracking-wide text-amber-200/95 truncate [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] ${
                isTile ? 'text-[6px] leading-tight' : 'text-[8.5px] leading-tight'
              }`}
            >
              {settings.gameName}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
