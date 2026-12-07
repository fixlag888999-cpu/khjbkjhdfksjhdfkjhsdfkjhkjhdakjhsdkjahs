import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, Globe, Image as ImageIcon, Settings, Sparkles, Trophy, Upload, X, Youtube, Zap } from 'lucide-react';
import { GameBrandingSettings, gameSettingsStore } from '../utils/gameSettings';
import { ElectricYoutubeAdOverlay } from './ElectricYoutubeAdOverlay';
import { BottomSubscribeBanner } from './BottomSubscribeBanner';
import { generateRacePrize } from '../engine/racePrizeGenerator';

interface GameSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sampleSeed?: number;
}

export const GameSettingsModal: React.FC<GameSettingsModalProps> = ({
  isOpen,
  onClose,
  sampleSeed = 632585
}) => {
  const [draft, setDraft] = useState<GameBrandingSettings>(gameSettingsStore.getSettings());
  const [savedNotice, setSavedNotice] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(gameSettingsStore.getSettings());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isEn = draft.contentLanguage === 'en';
  const samplePrize = generateRacePrize(sampleSeed, 1, draft.contentLanguage);

  const handleSave = () => {
    gameSettingsStore.updateSettings(draft);
    setSavedNotice(true);
    setTimeout(() => {
      setSavedNotice(false);
      onClose();
    }, 650);
  };

  const handleApplyLive = (updates: Partial<GameBrandingSettings>) => {
    const next = { ...draft, ...updates };
    setDraft(next);
    gameSettingsStore.updateSettings(next);
  };

  const handleUploadChannelLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result as string;
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const c = document.createElement('canvas');
          c.width = size;
          c.height = size;
          const cx = c.getContext('2d');
          if (cx) {
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            cx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            const compressed = c.toDataURL('image/png');
            handleApplyLive({ channelLogoDataUrl: compressed });
          } else {
            handleApplyLive({ channelLogoDataUrl: src });
          }
        } catch {
          handleApplyLive({ channelLogoDataUrl: src });
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  const ctaPresets = [
    'Subscribe to the channel and click the bell icon to show your support!',
    'Subscribe & hit the bell for daily 650 KM/H racing!',
    'Like, share & subscribe to our racing channel!'
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-cyan-500/40 rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col shadow-[0_0_50px_rgba(6,182,212,0.25)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/25 to-amber-500/25 border border-cyan-400/50 flex items-center justify-center text-cyan-300">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-white uppercase tracking-wide flex items-center gap-2">
                <span>Cài Đặt Game & Quảng Cáo Kênh YouTube</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/40 font-mono">
                  10,000,000+ GIẢI THƯỞNG
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Tùy chỉnh Tên Game, Kênh YouTube & Logo cố định góc phải trong từng màn hình game, Lời Kêu Gọi Subscribe giữa màn hình & Ngôn ngữ (Việt / Anh)
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-5 gap-5">
          {/* Left Form (3 cols) */}
          <div className="lg:col-span-3 space-y-4">
            {/* 1. Chọn Ngôn Ngữ Toàn Hệ Thống (Tiếng Việt / English) */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
              <label className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-sky-400" />
                Ngôn Ngữ Giải Thưởng, Tên Video, Phụ Đề & Quảng Cáo:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleApplyLive({ contentLanguage: 'vi' });
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    draft.contentLanguage === 'vi'
                      ? 'bg-emerald-950 border-emerald-400 text-emerald-200 shadow-md shadow-emerald-950/60'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span>🇻🇳 Tiếng Việt (Tên Video & Giải Thưởng Việt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleApplyLive({ contentLanguage: 'en' });
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    draft.contentLanguage === 'en'
                      ? 'bg-sky-950 border-sky-400 text-sky-200 shadow-md shadow-sky-950/60'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span>🇬🇧 English (English Video Titles & Prizes)</span>
                </button>
              </div>
            </div>

            {/* 2. Tên Game */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-400" />
                Tên Game (Cố định không nhấp nháy ở góc phải màn hình & video tải xuống):
              </label>
              <input
                type="text"
                value={draft.gameName}
                onChange={(e) => handleApplyLive({ gameName: e.target.value })}
                placeholder="VD: SIÊU XE ĐẠI CHIẾN 3D / HYPER RACING GP"
                className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-xl px-3.5 py-2 text-sm font-bold text-white outline-none transition"
              />
            </div>

            {/* 3. Kênh YouTube Chính & Logo Kênh */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
              <label className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                <Youtube className="w-4 h-4 text-rose-400" />
                Tên Kênh YouTube Chính & Logo Kênh (Hiện To Góc Bên Phải Trong Game & Video Tải Xuống):
              </label>
              <input
                type="text"
                value={draft.youtubeChannel}
                onChange={(e) => handleApplyLive({ youtubeChannel: e.target.value })}
                placeholder="VD: @SpeedKingRacing"
                className="w-full bg-slate-900 border border-slate-700 focus:border-rose-400 rounded-xl px-3.5 py-2 text-sm font-bold text-white outline-none transition"
              />

              <div className="flex items-center gap-3 pt-1">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadChannelLogo}
                  className="hidden"
                />
                {draft.channelLogoDataUrl ? (
                  <img
                    src={draft.channelLogoDataUrl}
                    alt="YouTube Channel Logo"
                    className="w-12 h-12 rounded-full object-cover border-2 border-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.65)] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-red-600 to-rose-700 border-2 border-amber-300/70 flex items-center justify-center shrink-0">
                    <Youtube className="w-6 h-6 text-white" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{draft.channelLogoDataUrl ? 'Đổi Ảnh Logo Kênh' : 'Tải Ảnh Logo Kênh (Tùy Chọn)'}</span>
                  </button>
                  {draft.channelLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => handleApplyLive({ channelLogoDataUrl: '' })}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Dùng Logo YouTube Mặc Định</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 4. Lời Kêu Gọi Subscribe YouTube (Hiện ngắn ~6s góc phải bên dưới) */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-yellow-400" />
                Lời Kêu Gọi Subscribe & Bấm Chuông (Hiện ngắn giữa video ở góc phải bên dưới):
              </label>
              <input
                type="text"
                value={draft.subscribeCallToAction}
                onChange={(e) => handleApplyLive({ subscribeCallToAction: e.target.value })}
                placeholder="Subscribe to the channel and click the bell icon to show your support!"
                className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl px-3.5 py-2 text-sm font-bold text-amber-200 outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {ctaPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleApplyLive({ subscribeCallToAction: preset })}
                    className="text-[10.5px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer transition"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggle hiển thị cố định góc phải */}
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                Hiển thị cố định Bảng Logo Kênh YouTube & Tên Game góc bên phải (không nhấp nháy)
              </span>
              <input
                type="checkbox"
                checked={draft.showRightAdOverlay}
                onChange={(e) => handleApplyLive({ showRightAdOverlay: e.target.checked })}
                className="w-4 h-4 accent-cyan-500 rounded"
              />
            </label>
          </div>

          {/* Right Live Preview (2 cols) */}
          <div className="lg:col-span-2 flex flex-col gap-4">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex-1 flex flex-col items-center justify-between relative overflow-hidden min-h-[260px]">
              <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-cyan-400">
                Bảng Cố Định Góc Phải Màn Hình & Video
              </div>
              <ElectricYoutubeAdOverlay previewSettings={draft} />
              <div className="w-full pt-3 border-t border-slate-800/80 flex flex-col items-center gap-1.5">
                <span className="text-[9.5px] font-mono uppercase text-amber-300 font-bold">
                  Dòng Subscribe (Hiện ngắn ~6s góc phải bên dưới):
                </span>
                <BottomSubscribeBanner previewSettings={draft} forceVisible={true} className="scale-90" />
              </div>
            </div>

            {/* Sample 10M Prize & Video Title Preview */}
            <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-500/35 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <Trophy className="w-4 h-4 text-amber-400" />
                Mẫu Giải Thưởng & Tên Video ({isEn ? 'English' : 'Tiếng Việt'}):
              </div>
              <div className="text-xs font-bold text-white leading-snug">
                {samplePrize.bannerText}
              </div>
              <div className="text-[11px] text-cyan-300 font-mono truncate">
                Tên Video: {samplePrize.videoTitle}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            Mọi thay đổi được lưu tự động và áp dụng ngay cho cả Nhà Máy Video lẫn Chế Độ Lái Xe 3D.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{savedNotice ? 'ĐÃ LƯU CÀI ĐẶT!' : 'LƯU & ÁP DỤNG NGAY'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
