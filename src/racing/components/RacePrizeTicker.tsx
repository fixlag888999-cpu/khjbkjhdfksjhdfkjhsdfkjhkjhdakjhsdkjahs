import React, { useEffect, useState } from 'react';
import { Trophy, Sparkles } from 'lucide-react';
import { generateRacePrize } from '../engine/racePrizeGenerator';
import { GameBrandingSettings, gameSettingsStore } from '../utils/gameSettings';

interface RacePrizeTickerProps {
  seed: number;
  instanceId?: number;
  size?: 'full' | 'tile';
  className?: string;
}

export const RacePrizeTicker: React.FC<RacePrizeTickerProps> = ({
  seed,
  instanceId = 1,
  size = 'full',
  className = ''
}) => {
  const [settings, setSettings] = useState<GameBrandingSettings>(gameSettingsStore.getSettings());

  useEffect(() => {
    return gameSettingsStore.subscribe(setSettings);
  }, []);

  const prize = generateRacePrize(seed || 632585, instanceId, settings.contentLanguage);
  const isTile = size === 'tile';

  return (
    <div className={`pointer-events-none select-none ${className}`}>
      <div
        className={`animate-prize-notice inline-flex items-center rounded-full bg-slate-950/85 backdrop-blur-md border border-amber-400/55 shadow-[0_0_16px_rgba(245,158,11,0.32)] max-w-full ${
          isTile ? 'gap-1 px-2 py-0.5' : 'gap-2 px-3.5 py-1 max-w-[92vw]'
        }`}
      >
        <Trophy className={`${isTile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} text-amber-400 shrink-0`} />
        <span
          className={`font-extrabold tracking-wide bg-gradient-to-r from-amber-200 via-yellow-300 to-cyan-300 bg-clip-text text-transparent truncate ${
            isTile ? 'text-[7.5px] sm:text-[8.5px]' : 'text-[11px] sm:text-xs'
          }`}
        >
          {prize.bannerText}
        </span>
        <Sparkles className={`${isTile ? 'w-2 h-2' : 'w-3 h-3'} text-cyan-300 shrink-0`} />
      </div>
    </div>
  );
};
