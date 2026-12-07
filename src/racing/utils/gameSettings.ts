/**
 * Game Branding, YouTube Channels, Logo, Subscribe CTA & Bilingual Language Store
 * Lưu trữ bền vững trong localStorage và đồng bộ tức thì giữa Bảng Cài Đặt Game,
 * Màn Hình Chạy Live (Nhà Máy Video & Lái Xe 3D), và Bộ Kết Xuất Video 60 FPS.
 */
import { commentaryEngine } from '../engine/commentaryEngine';

export interface GameBrandingSettings {
  gameName: string;
  youtubeChannel: string;
  gamingYoutubeChannel: string;
  extraGamingChannels: string[];
  subscribeCallToAction: string;
  contentLanguage: 'vi' | 'en';
  showRightAdOverlay: boolean;
  channelLogoDataUrl?: string;
}

const STORAGE_KEY = 'racing_factory_game_branding_v1';

const DEFAULT_SETTINGS: GameBrandingSettings = {
  gameName: 'SIÊU XE ĐẠI CHIẾN 3D',
  youtubeChannel: '@SpeedKingRacing',
  gamingYoutubeChannel: '@SpeedKingGaming',
  extraGamingChannels: ['@TurboPlayGaming', '@F1HyperArena'],
  subscribeCallToAction: 'Subscribe to the channel and click the bell icon to show your support!',
  contentLanguage: commentaryEngine.getLanguage() || 'vi',
  showRightAdOverlay: true,
  channelLogoDataUrl: ''
};

type BrandingListener = (settings: GameBrandingSettings) => void;

const logoImageCache = new Map<string, { img: HTMLImageElement; ready: boolean }>();

export function getCachedChannelLogoImage(dataUrl?: string): HTMLImageElement | null {
  if (!dataUrl || typeof Image === 'undefined') return null;
  const cached = logoImageCache.get(dataUrl);
  if (cached) {
    return cached.ready ? cached.img : null;
  }
  const img = new Image();
  const entry = { img, ready: false };
  logoImageCache.set(dataUrl, entry);
  img.onload = () => {
    entry.ready = true;
  };
  img.src = dataUrl;
  if (img.complete && img.naturalWidth > 0) {
    entry.ready = true;
    return img;
  }
  return null;
}

class GameSettingsStore {
  private settings: GameBrandingSettings;
  private listeners: Set<BrandingListener> = new Set();

  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const legacyDefaults = new Set([
          'ĐĂNG KÝ KÊNH & BẤM CHUÔNG ỦNG HỘ NHÉ!',
          'SUBSCRIBE & HIT THE BELL FOR DAILY RACES!',
          ''
        ]);
        const migratedCta =
          typeof parsed.subscribeCallToAction === 'string' &&
          !legacyDefaults.has(parsed.subscribeCallToAction.trim())
            ? parsed.subscribeCallToAction
            : DEFAULT_SETTINGS.subscribeCallToAction;
        this.settings = {
          ...DEFAULT_SETTINGS,
          ...parsed,
          subscribeCallToAction: migratedCta,
          extraGamingChannels: Array.isArray(parsed.extraGamingChannels)
            ? parsed.extraGamingChannels.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
            : DEFAULT_SETTINGS.extraGamingChannels
        };
      }
      if (this.settings.contentLanguage === 'en' || this.settings.contentLanguage === 'vi') {
        commentaryEngine.setLanguage(this.settings.contentLanguage);
      }
      if (this.settings.channelLogoDataUrl) {
        getCachedChannelLogoImage(this.settings.channelLogoDataUrl);
      }
    } catch {
      // Ignore storage errors
    }
    try {
      commentaryEngine.onLanguageChange((lang) => {
        this.syncLanguageOnly(lang);
      });
    } catch {}
  }

  public getSettings(): GameBrandingSettings {
    return this.settings;
  }

  public updateSettings(updates: Partial<GameBrandingSettings>): GameBrandingSettings {
    const next: GameBrandingSettings = {
      ...this.settings,
      ...updates,
      extraGamingChannels: updates.extraGamingChannels !== undefined
        ? updates.extraGamingChannels.map(s => s.trim()).filter(Boolean)
        : this.settings.extraGamingChannels
    };
    this.settings = next;

    if (next.channelLogoDataUrl) {
      getCachedChannelLogoImage(next.channelLogoDataUrl);
    }

    if (updates.contentLanguage && (updates.contentLanguage === 'vi' || updates.contentLanguage === 'en')) {
      if (commentaryEngine.getLanguage() !== updates.contentLanguage) {
        commentaryEngine.setLanguage(updates.contentLanguage);
      }
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage errors
    }

    this.notify();
    return this.settings;
  }

  public syncLanguageOnly(lang: 'vi' | 'en') {
    if (this.settings.contentLanguage === lang) return;
    this.settings = { ...this.settings, contentLanguage: lang };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {}
    this.notify();
  }

  public subscribe(listener: BrandingListener): () => void {
    this.listeners.add(listener);
    listener(this.settings);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach(l => l(this.settings));
  }
}

export const gameSettingsStore = new GameSettingsStore();
