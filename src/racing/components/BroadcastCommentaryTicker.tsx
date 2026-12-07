import React, { useEffect, useMemo, useRef, useState } from 'react';
import { commentaryEngine, CommentaryMessage } from '../engine/commentaryEngine';
import { commentarySoundManager } from '../engine/commentarySoundManager';
import { gameSettingsStore } from '../utils/gameSettings';
import { Mic } from 'lucide-react';

interface BroadcastCommentaryTickerProps {
  className?: string;
  size?: 'full' | 'tile';
  instanceId?: number;
  seed?: number;
  elapsedSecs?: number;
  totalSecs?: number;
  drivers?: string[];
  trackName?: string;
}

const WORDS_PER_CHUNK = 6;

export function BroadcastCommentaryTicker({
  className = '',
  size = 'full',
  instanceId,
  seed,
  elapsedSecs,
  totalSecs,
  drivers,
  trackName
}: BroadcastCommentaryTickerProps) {
  const isPerInstance = instanceId !== undefined && elapsedSecs !== undefined && totalSecs !== undefined;

  const [message, setMessage] = useState<CommentaryMessage | null>(null);
  const [isEnabled, setIsEnabled] = useState<boolean>(() => commentaryEngine.getIsEnabled());
  const [lang, setLang] = useState<'vi' | 'en'>(() => commentaryEngine.getLanguage());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const syncRef = useRef<{ elapsed: number; wallMs: number }>({
    elapsed: elapsedSecs || 0,
    wallMs: Date.now()
  });

  useEffect(() => {
    if (elapsedSecs !== undefined) {
      syncRef.current = { elapsed: elapsedSecs, wallMs: Date.now() };
    }
  }, [elapsedSecs]);

  useEffect(() => {
    setIsEnabled(commentaryEngine.getIsEnabled());
    setLang(commentaryEngine.getLanguage());
    const unsubLang = commentaryEngine.onLanguageChange(setLang);
    const unsubBrand = gameSettingsStore.subscribe((s) => {
      if (s.contentLanguage === 'vi' || s.contentLanguage === 'en') {
        setLang(s.contentLanguage);
      }
      setIsEnabled(commentaryEngine.getIsEnabled());
    });
    const unsubscribe = isPerInstance
      ? () => {}
      : commentaryEngine.subscribe(msg => {
          setMessage(msg);
          if (msg) {
            setNowMs(Date.now());
          }
        });
    return () => {
      unsubLang();
      unsubBrand();
      unsubscribe();
    };
  }, [isPerInstance]);

  useEffect(() => {
    if (!isEnabled) return;
    if (!isPerInstance && !message) return;
    const timer = setInterval(() => {
      setIsEnabled(commentaryEngine.getIsEnabled());
      setNowMs(Date.now());
    }, 60);
    return () => clearInterval(timer);
  }, [isEnabled, isPerInstance, message]);

  const driversKey = drivers ? drivers.join('|') : '';
  const instanceTimeline = useMemo(() => {
    if (!isPerInstance || !instanceId || !totalSecs) return null;
    return commentarySoundManager.getTimelineForInstance(
      instanceId,
      seed || 632585,
      totalSecs,
      lang,
      drivers,
      trackName
    );
  }, [isPerInstance, instanceId, seed, totalSecs, lang, driversKey, trackName]);

  const activeMessage: { id: string; text: string; lang: 'vi' | 'en'; elapsedMs: number; speakDurationMs: number } | null = useMemo(() => {
    if (!isEnabled) return null;

    if (isPerInstance && instanceTimeline) {
      const smoothElapsed =
        syncRef.current.elapsed + Math.min(0.25, Math.max(0, (nowMs - syncRef.current.wallMs) / 1000));
      let activeEvt = null;
      for (const evt of instanceTimeline) {
        if (smoothElapsed >= evt.startSec && smoothElapsed < evt.startSec + evt.durationSec) {
          activeEvt = evt;
          break;
        }
      }
      if (!activeEvt || !activeEvt.text) return null;
      const clip = activeEvt.clipId ? commentarySoundManager.getClip(activeEvt.clipId) : undefined;
      const speakDurSec = Math.max(
        2.2,
        Math.min(
          activeEvt.durationSec || 6.0,
          clip?.audioBuffer?.duration || activeEvt.audioBuffer?.duration || activeEvt.durationSec * 0.88
        )
      );
      return {
        id: `${instanceId}_${activeEvt.clipId}_${activeEvt.startSec}`,
        text: activeEvt.text,
        lang,
        elapsedMs: Math.max(0, (smoothElapsed - activeEvt.startSec) * 1000),
        speakDurationMs: speakDurSec * 1000
      };
    }

    if (!message || !message.text) return null;
    return {
      id: message.id,
      text: message.text,
      lang: message.lang || lang,
      elapsedMs: Math.max(0, nowMs - message.timestamp),
      speakDurationMs: Math.max(1800, message.durationMs * 0.88)
    };
  }, [isEnabled, isPerInstance, instanceTimeline, instanceId, lang, message, nowMs]);

  const wordSchedule = useMemo(() => {
    if (!activeMessage) return { words: [] as string[], cumulativeEnds: [] as number[] };
    const words = activeMessage.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return { words: [], cumulativeEnds: [] };

    const weights = words.map(w => {
      const cleanLen = w.replace(/[^\p{L}\p{N}]/gu, '').length;
      return Math.max(2, cleanLen + 1.5);
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    const cumulativeEnds = weights.map(w => {
      acc += w / totalWeight;
      return acc;
    });
    return { words, cumulativeEnds };
  }, [activeMessage?.id, activeMessage?.text]);

  if (!activeMessage || wordSchedule.words.length === 0) {
    return null;
  }

  const progress = Math.min(0.9999, activeMessage.elapsedMs / activeMessage.speakDurationMs);

  let activeWordIdx = 0;
  for (let i = 0; i < wordSchedule.cumulativeEnds.length; i++) {
    if (progress <= wordSchedule.cumulativeEnds[i]) {
      activeWordIdx = i;
      break;
    }
    activeWordIdx = i;
  }

  const chunkWords = size === 'tile' ? 5 : WORDS_PER_CHUNK;
  const chunkStart = Math.floor(activeWordIdx / chunkWords) * chunkWords;
  const visibleWords = wordSchedule.words.slice(chunkStart, activeWordIdx + 1);
  const isTile = size === 'tile';

  return (
    <div className={`pointer-events-none flex justify-center ${className}`}>
      <div
        className={`inline-flex items-center rounded-full bg-slate-950/90 backdrop-blur-md border border-cyan-400/55 shadow-[0_4px_16px_rgba(0,0,0,0.88)] max-w-full ${
          isTile ? 'gap-1.5 px-2 py-0.5' : 'gap-2 px-3 py-1 max-w-[90vw]'
        }`}
      >
        <span
          className={`inline-flex items-center gap-0.5 rounded-full bg-red-600/95 text-white font-black uppercase tracking-wider shrink-0 ${
            isTile ? 'px-1 py-0.5 text-[6.5px]' : 'px-1.5 py-0.5 text-[9px] gap-1'
          }`}
        >
          <Mic className={isTile ? 'w-2 h-2' : 'w-2.5 h-2.5'} />
          <span>{activeMessage.lang === 'en' ? 'LIVE' : 'BLV'}</span>
        </span>

        <div
          className={`flex items-center flex-wrap font-extrabold tracking-wide leading-tight overflow-hidden ${
            isTile ? 'gap-x-1 text-[8px] sm:text-[9px] py-0' : 'gap-x-1.5 text-xs sm:text-sm leading-none py-0.5'
          }`}
        >
          {visibleWords.map((word, idx) => {
            const globalIdx = chunkStart + idx;
            const isCurrent = globalIdx === activeWordIdx;
            return (
              <span
                key={`${activeMessage.id}_${globalIdx}`}
                className={
                  isCurrent
                    ? 'text-yellow-300 drop-shadow-[0_0_8px_rgba(253,224,71,0.85)] animate-word-pop'
                    : 'text-white/95'
                }
              >
                {word}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
