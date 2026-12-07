import * as THREE from 'three';
import { createSeededPRNG } from '../utils/prng';

export interface TrackVisualTheme {
  trackColor: number;
  centerLineWidth: number;
  centerLineColor: number;
  bollardReflectorColor: number;
  lampColor: number;
  archColor: number;
}

const DEFAULT_THEME: TrackVisualTheme = {
  trackColor: 0xf8fafc,
  centerLineWidth: 0.35,
  centerLineColor: 0xffffff,
  bollardReflectorColor: 0xffaa00,
  lampColor: 0x38bdf8,
  archColor: 0x0284c7
};

const THEMES: Record<string, TrackVisualTheme> = {
  GRAND_PRIX_OVAL: {
    trackColor: 0xf8fafc,
    centerLineWidth: 0.4,
    centerLineColor: 0xffffff,
    bollardReflectorColor: 0xf59e0b,
    lampColor: 0x60a5fa,
    archColor: 0x2563eb
  },
  MONZA_TEMPLE_OF_SPEED: {
    trackColor: 0xf8fafc,
    centerLineWidth: 0.35,
    centerLineColor: 0xffffff,
    bollardReflectorColor: 0xef4444,
    lampColor: 0x38bdf8,
    archColor: 0xd97706
  },
  TOKYO_EXPRESSWAY_RING: {
    trackColor: 0xf1f5f9,
    centerLineWidth: 0.45,
    centerLineColor: 0xfacc15,
    bollardReflectorColor: 0xec4899,
    lampColor: 0xa855f7,
    archColor: 0xec4899
  },
  NEON_TUNNEL_METRO: {
    trackColor: 0xf1f5f9,
    centerLineWidth: 0.5,
    centerLineColor: 0x22d3ee,
    bollardReflectorColor: 0xf43f5e,
    lampColor: 0x06b6d4,
    archColor: 0x8b5cf6
  },
  MOUNTAIN_HAIRPIN_PASS: {
    trackColor: 0xf8fafc,
    centerLineWidth: 0.3,
    centerLineColor: 0xfde047,
    bollardReflectorColor: 0xf97316,
    lampColor: 0xfbbf24,
    archColor: 0xca8a04
  },
  COASTAL_CLIFF_HIGHWAY: {
    trackColor: 0xf8fafc,
    centerLineWidth: 0.35,
    centerLineColor: 0xffffff,
    bollardReflectorColor: 0x06b6d4,
    lampColor: 0x67e8f9,
    archColor: 0x0891b2
  },
  DESERT_CANYON_DUNES: {
    trackColor: 0xfefce8,
    centerLineWidth: 0.4,
    centerLineColor: 0xfef08a,
    bollardReflectorColor: 0xea580c,
    lampColor: 0xf59e0b,
    archColor: 0xb45309
  },
  NURBURGRING_ROLLER_COASTER: {
    trackColor: 0xf8fafc,
    centerLineWidth: 0.35,
    centerLineColor: 0xffffff,
    bollardReflectorColor: 0x22c55e,
    lampColor: 0x86efac,
    archColor: 0x16a34a
  },
  FUTURISTIC_HYPERLOOP: {
    trackColor: 0xf1f5f9,
    centerLineWidth: 0.5,
    centerLineColor: 0x38bdf8,
    bollardReflectorColor: 0x6366f1,
    lampColor: 0x818cf8,
    archColor: 0x4f46e5
  }
};

export function getTrackVisualTheme(layoutKey?: string): TrackVisualTheme {
  if (!layoutKey || typeof layoutKey !== 'string') return DEFAULT_THEME;
  return THEMES[layoutKey] || DEFAULT_THEME;
}

export function createRoadTexture(theme: TrackVisualTheme, seed: number = 42): THREE.CanvasTexture {
  const rng = createSeededPRNG(seed, 5150);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  // Nền trung tính sáng vừa (#c2cad4) giúp 50 màu đường tươi rõ tự nhiên, không tối và không chói lóa
  ctx.fillStyle = '#c2cad4';
  ctx.fillRect(0, 0, 512, 512);

  // Vệt bám lốp nhẹ tinh tế giúp mặt đường có chiều sâu chân thực
  const rubberGradient = ctx.createLinearGradient(0, 0, 512, 0);
  rubberGradient.addColorStop(0.0, 'rgba(0, 0, 0, 0.05)');
  rubberGradient.addColorStop(0.24, 'rgba(0, 0, 0, 0.14)');
  rubberGradient.addColorStop(0.38, 'rgba(0, 0, 0, 0.04)');
  rubberGradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.06)');
  rubberGradient.addColorStop(0.62, 'rgba(0, 0, 0, 0.04)');
  rubberGradient.addColorStop(0.76, 'rgba(0, 0, 0, 0.14)');
  rubberGradient.addColorStop(1.0, 'rgba(0, 0, 0, 0.05)');
  ctx.fillStyle = rubberGradient;
  ctx.fillRect(0, 0, 512, 512);

  // Hạt nhựa đường sắc nét vừa phải
  for (let i = 0; i < 4000; i++) {
    const x = rng.next() * 512;
    const y = rng.next() * 512;
    const alpha = rng.next() * 0.07;
    ctx.fillStyle = rng.next() > 0.45 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Hai vạch biên trắng dịu sắc nét chạy dọc hai bên mặt đường
  ctx.fillStyle = '#e8edf3';
  ctx.fillRect(10, 0, 12, 512);
  ctx.fillRect(512 - 22, 0, 12, 512);

  // Vạch đứt giữa đường
  const centerHex = '#' + theme.centerLineColor.toString(16).padStart(6, '0');
  ctx.fillStyle = centerHex;
  const dashLength = 70;
  const gapLength = 40;
  let yPos = 0;
  while (yPos < 512) {
    ctx.fillRect(256 - 4, yPos, 8, dashLength);
    yPos += dashLength + gapLength;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * 50 MÀU SẮC TƯƠI SÁNG, RỰC RỠ, ĐỘC ĐÁO CHO CON ĐƯỜNG ĐUA (50 Distinct Bright Racing Road Colors)
 * Toàn bộ 50 màu đều có độ sáng cao, sống động và bắt mắt trên cả Nhà Máy Video lẫn Chế Độ Lái Xe 3D.
 */
export const TRACK_50_COLORS: { name: string; hex: number }[] = [
  { name: 'Cyber Cyan Bright', hex: 0x22d3ee },
  { name: 'Emerald Radiant Green', hex: 0x34d399 },
  { name: 'Ferrari Vivid Red', hex: 0xf87171 },
  { name: 'Electric Orchid Purple', hex: 0xc084fc },
  { name: 'Solar Amber Gold', hex: 0xfbbf24 },
  { name: 'Sky Cobalt Blue', hex: 0x60a5fa },
  { name: 'Sunset Tangerine Orange', hex: 0xfb923c },
  { name: 'Hot Neon Pink', hex: 0xf472b6 },
  { name: 'Spring Lime Glow', hex: 0xa3e635 },
  { name: 'Aqua Marine Turquoise', hex: 0x2dd4bf },
  { name: 'Periwinkle Indigo Bright', hex: 0x818cf8 },
  { name: 'Rose Coral Glow', hex: 0xfb7185 },
  { name: 'Glacier Ice Blue', hex: 0x7dd3fc },
  { name: 'Crimson Berry Bright', hex: 0xf43f5e },
  { name: 'Mint Meadow Jade', hex: 0x4ade80 },
  { name: 'Ultraviolet Neon', hex: 0xa855f7 },
  { name: 'Honeycomb Gold', hex: 0xfcd34d },
  { name: 'Azure Ocean Blue', hex: 0x38bdf8 },
  { name: 'Caribbean Teal', hex: 0x14b8a6 },
  { name: 'Scarlet Flame Red', hex: 0xef4444 },
  { name: 'Laser Lemon Yellow', hex: 0xfde047 },
  { name: 'Lavender Dream', hex: 0xd8b4fe },
  { name: 'Electric Cerulean', hex: 0x0ea5e9 },
  { name: 'Pistachio Fresh Green', hex: 0x86efac },
  { name: 'Apricot Peach Glow', hex: 0xfdba74 },
  { name: 'Fuchsia Shock Pink', hex: 0xe879f9 },
  { name: 'Spearmint Aurora', hex: 0x6ee7b7 },
  { name: 'Sapphire Sky Bright', hex: 0x3b82f6 },
  { name: 'Mango Flare Orange', hex: 0xf97316 },
  { name: 'Amethyst Violet', hex: 0x8b5cf6 },
  { name: 'Chartreuse Electric', hex: 0xbef264 },
  { name: 'Lagoon Cyan Light', hex: 0x67e8f9 },
  { name: 'Flamingo Pink', hex: 0xf9a8d4 },
  { name: 'Sunburst Yellow', hex: 0xfacc15 },
  { name: 'Coral Reef Orange', hex: 0xff7b54 },
  { name: 'Seafoam Mint', hex: 0x5eead4 },
  { name: 'Cornflower Blue', hex: 0x93c5fd },
  { name: 'Magenta Bloom', hex: 0xd946ef },
  { name: 'Canary Gold', hex: 0xfef08a },
  { name: 'Watermelon Red', hex: 0xff4d6d },
  { name: 'Key Lime Vivid', hex: 0x84cc16 },
  { name: 'Bluebell Iris', hex: 0xa5b4fc },
  { name: 'Melon Sorbet', hex: 0xfecdd3 },
  { name: 'Tropical Paradise Teal', hex: 0x06b6d4 },
  { name: 'Clementine Bright', hex: 0xff9f1c },
  { name: 'Bubblegum Rose', hex: 0xff70a6 },
  { name: 'Arctic Frost Blue', hex: 0xbae6fd },
  { name: 'Emerald Oasis', hex: 0x10b981 },
  { name: 'Heliotrope Lilac', hex: 0xe9d5ff },
  { name: 'Champagne Gold', hex: 0xfde68a }
];

export const TRACK_30_COLORS = TRACK_50_COLORS;

export function getTrack50ColorAtProgress(progress: number): THREE.Color {
  const normP = ((progress % 1.0) + 1.0) % 1.0;
  const total = TRACK_50_COLORS.length;
  const pFloat = normP * total;
  const idx1 = Math.floor(pFloat) % total;
  const idx2 = (idx1 + 1) % total;
  const frac = pFloat - Math.floor(pFloat);

  const blend = THREE.MathUtils.smoothstep(frac, 0.70, 1.0);
  const c1 = new THREE.Color(TRACK_50_COLORS[idx1].hex);
  const c2 = new THREE.Color(TRACK_50_COLORS[idx2].hex);
  return c1.lerp(c2, blend);
}

export const getTrack30ColorAtProgress = getTrack50ColorAtProgress;

/**
 * Lấy 1 màu tươi sáng độc nhất trong 50 màu sắc cho từng con đường / từng luồng chạy
 */
export function getTrackColorForInstance(instanceId: number = 1, seed: number = 0): { name: string; hex: number } {
  const rng = createSeededPRNG(seed || 101, instanceId * 7919 + 17);
  // Phân bổ đều trên bảng 50 màu để các luồng song song luôn có màu sắc rực rỡ khác biệt
  const offset = rng.int(0, TRACK_50_COLORS.length - 1);
  const baseIdx = (offset + (Math.max(1, instanceId) - 1) * 7) % TRACK_50_COLORS.length;
  const base = TRACK_50_COLORS[baseIdx];
  const col = new THREE.Color(base.hex);
  const hsl = { h: 0, s: 0, l: 0 };
  col.getHSL(hsl);

  // Cân bằng độ sáng vừa phải (0.35 - 0.48) để 50 màu đường tươi sáng rõ nét, không tối và không chói
  const shiftedH = ((hsl.h + rng.float(-0.04, 0.04)) % 1 + 1) % 1;
  const shiftedS = Math.max(0.60, Math.min(0.88, hsl.s * 0.92 + rng.float(-0.04, 0.04)));
  const shiftedL = Math.max(0.35, Math.min(0.48, hsl.l * 0.74 + rng.float(-0.03, 0.03)));
  col.setHSL(shiftedH, shiftedS, shiftedL);

  return {
    name: `${base.name} #${rng.int(100, 999)}`,
    hex: col.getHex()
  };
}

export interface SkyGroundPalette {
  id: string;
  name: string;
  sky: number;
  ground: number;
  fog: number;
  ambient: number;
  light: number;
  theme: string;
}

/**
 * 50 BẢNG MÀU BẦU TRỜI & MẶT NỀN SÁNG ĐẸP, TƯƠI TẮN BỔ SUNG (50 Extra Bright & Vivid Sky + Ground Palettes)
 * Mỗi bảng phối màu được cân chỉnh độ sáng cao, hài hòa tự nhiên và nổi bật trên cả 50 màu đường đua.
 */
export const SKY_GROUND_50_EXTRA_PALETTES: SkyGroundPalette[] = [
  { id: 'sky_meadow_01', name: 'Trời Ngọc Bích & Thảo Nguyên Xanh', sky: 0x38bdf8, ground: 0x4ade80, fog: 0xe0f2fe, ambient: 0xdcfce7, light: 2.4, theme: 'Thảo Nguyên Nắng Sáng' },
  { id: 'sky_maldives_02', name: 'Maldives Xanh Lơ & Cát Trắng Ngà', sky: 0x22d3ee, ground: 0xfde68a, fog: 0xecfeff, ambient: 0xfef9c3, light: 2.5, theme: 'Biển Đảo Rực Nắng' },
  { id: 'sky_sakura_03', name: 'Bầu Trời Phấn Hồng & Cỏ Xuân Mượt', sky: 0xf9a8d4, ground: 0x86efac, fog: 0xfdf2f8, ambient: 0xfce7f3, light: 2.4, theme: 'Mùa Xuân Anh Đào Sáng' },
  { id: 'sky_azure_04', name: 'Xanh Thiên Thanh & Đồng Lúa Mạ', sky: 0x60a5fa, ground: 0xa3e635, fog: 0xeff6ff, ambient: 0xecfccb, light: 2.4, theme: 'Đồng Quê Nắng Vàng' },
  { id: 'sky_apricot_05', name: 'Bình Minh Mơ Vàng & Đồi Cát Mịn', sky: 0xfdba74, ground: 0xfcd34d, fog: 0xfff7ed, ambient: 0xfef3c7, light: 2.4, theme: 'Bình Minh Ấm Áp' },
  { id: 'sky_glacier_06', name: 'Trời Băng Xanh & Tuyết Trắng Bạc', sky: 0x7dd3fc, ground: 0xf8fafc, fog: 0xf0f9ff, ambient: 0xe0f2fe, light: 2.5, theme: 'Đỉnh Tuyết Pha Lê' },
  { id: 'sky_lavender_07', name: 'Trời Oải Hương & Bãi Cỏ Bạc Hà', sky: 0xc4b5fd, ground: 0x6ee7b7, fog: 0xf5f3ff, ambient: 0xd1fae5, light: 2.4, theme: 'Oải Hương Ban Mai' },
  { id: 'sky_turquoise_08', name: 'Ngọc Lam Rực Rỡ & San Hô Vàng', sky: 0x2dd4bf, ground: 0xfbbf24, fog: 0xf0fdfa, ambient: 0xfef3c7, light: 2.5, theme: 'Vịnh Ngọc Lam Nắng' },
  { id: 'sky_periwinkle_09', name: 'Xanh Lưu Ly & Rừng Thông Non', sky: 0x818cf8, ground: 0x34d399, fog: 0xeef2ff, ambient: 0xd1fae5, light: 2.4, theme: 'Rừng Thông Trời Trong' },
  { id: 'sky_coral_10', name: 'San Hô Hồng Phấn & Cát Cam Sáng', sky: 0xfda4af, ground: 0xfb923c, fog: 0xfff1f2, ambient: 0xffedd5, light: 2.4, theme: 'Hoàng Hôn San Hô Sáng' },
  { id: 'sky_cerulean_11', name: 'Thanh Thiên Sáng & Đồi Cỏ Xanh Chanh', sky: 0x0ea5e9, ground: 0xbef264, fog: 0xe0f2fe, ambient: 0xf7fee7, light: 2.5, theme: 'Đồi Cỏ Nắng Ban Trưa' },
  { id: 'sky_mint_12', name: 'Bầu Trời Bạc Hà & Đồng Cỏ Lục Bảo', sky: 0x5eead4, ground: 0x22c55e, fog: 0xf0fdfa, ambient: 0xdcfce7, light: 2.4, theme: 'Bạc Hà Tươi Mát' },
  { id: 'sky_peach_13', name: 'Chân Trời Đào Tiên & Sa Thảo Vàng', sky: 0xfecdd3, ground: 0xfacc15, fog: 0xfff1f2, ambient: 0xfef9c3, light: 2.4, theme: 'Bình Minh Đào Tiên' },
  { id: 'sky_cobalt_14', name: 'Coban Sáng Trong & Thảm Đá Bạch Kim', sky: 0x3b82f6, ground: 0xe2e8f0, fog: 0xeff6ff, ambient: 0xf1f5f9, light: 2.5, theme: 'Đô Thị Bạch Kim Sáng' },
  { id: 'sky_lilac_15', name: 'Tím Tử Đinh Hương & Bãi Cát Kem', sky: 0xd8b4fe, ground: 0xfef08a, fog: 0xfaf5ff, ambient: 0xfef9c3, light: 2.4, theme: 'Cồn Cát Hoàng Hôn Sáng' },
  { id: 'sky_aqua_16', name: 'Xanh Thủy Tinh & Bãi Cỏ Non Tươi', sky: 0x67e8f9, ground: 0x84cc16, fog: 0xecfeff, ambient: 0xecfccb, light: 2.5, theme: 'Thung Lũng Nắng Mai' },
  { id: 'sky_rose_17', name: 'Hồng Phấn Bình Minh & Sỏi Xám Sáng', sky: 0xf472b6, ground: 0xcbd5e1, fog: 0xfdf2f8, ambient: 0xf1f5f9, light: 2.4, theme: 'Thành Phố Hồng Mai' },
  { id: 'sky_sunburst_18', name: 'Nắng Vàng Rạng Rỡ & Đồi Xanh Lục', sky: 0xfef08a, ground: 0x4ade80, fog: 0xfefce8, ambient: 0xdcfce7, light: 2.5, theme: 'Nắng Hạ Rực Rỡ' },
  { id: 'sky_iceberg_19', name: 'Băng Xanh Bắc Cực & Tuyết Phấn Sáng', sky: 0xbae6fd, ground: 0xdbeafe, fog: 0xf8fafc, ambient: 0xeff6ff, light: 2.5, theme: 'Bắc Cực Nắng Trong' },
  { id: 'sky_tangerine_20', name: 'Cam Quýt Tươi Sáng & Đồng Cỏ Vàng', sky: 0xfb923c, ground: 0xa3e635, fog: 0xfff7ed, ambient: 0xf7fee7, light: 2.4, theme: 'Hoàng Hôn Thảo Nguyên' },
  { id: 'sky_iris_21', name: 'Xanh Diên Vĩ & Ngọc Bích Sáng', sky: 0xa5b4fc, ground: 0x2dd4bf, fog: 0xeef2ff, ambient: 0xccfbf1, light: 2.4, theme: 'Hồ Ngọc Diên Vĩ' },
  { id: 'sky_pistachio_22', name: 'Trời Hạnh Nhân & Cỏ Hạt Dẻ Cười', sky: 0x93c5fd, ground: 0xbef264, fog: 0xf0fdf4, ambient: 0xdcfce7, light: 2.4, theme: 'Cao Nguyên Nắng Nhẹ' },
  { id: 'sky_flamingo_23', name: 'Hồng Hạc Rực Sáng & Biển Xanh Lơ', sky: 0xf9a8d4, ground: 0x38bdf8, fog: 0xfdf2f8, ambient: 0xe0f2fe, light: 2.4, theme: 'Vịnh Hồng Hạc' },
  { id: 'sky_canary_24', name: 'Vàng Yến Tươi & Đá Phiến Sáng', sky: 0xfde047, ground: 0x94a3b8, fog: 0xfefce8, ambient: 0xf1f5f9, light: 2.5, theme: 'Hẻm Núi Ánh Vàng' },
  { id: 'sky_seafoam_25', name: 'Bọt Biển Xanh & Cỏ Bạc Hà Tươi', sky: 0x99f6e4, ground: 0x34d399, fog: 0xf0fdfa, ambient: 0xd1fae5, light: 2.5, theme: 'Duyên Hải Xanh Mát' },
  { id: 'sky_cornflower_26', name: 'Xanh Thanh Cúc & Cánh Đồng Lúa Mạch', sky: 0x93c5fd, ground: 0xfde047, fog: 0xeff6ff, ambient: 0xfef9c3, light: 2.5, theme: 'Cánh Đồng Lúa Vàng' },
  { id: 'sky_orchid_27', name: 'Lan Tím Sáng & Bãi Cỏ Ngọc Trai', sky: 0xe9d5ff, ground: 0x6ee7b7, fog: 0xfaf5ff, ambient: 0xd1fae5, light: 2.4, theme: 'Thung Lũng Hoa Lan' },
  { id: 'sky_champagne_28', name: 'Ánh Sâm Panh & Đồi Đất Đỏ Sáng', sky: 0xfde68a, ground: 0xfb923c, fog: 0xfffbeb, ambient: 0xffedd5, light: 2.4, theme: 'Hẻm Núi Hoàng Kim' },
  { id: 'sky_teal_29', name: 'Xanh Mòng Két Sáng & Đồi Xanh Lá', sky: 0x14b8a6, ground: 0x86efac, fog: 0xf0fdfa, ambient: 0xdcfce7, light: 2.4, theme: 'Rừng Nhiệt Đới Sáng' },
  { id: 'sky_melon_30', name: 'Hồng Dưa Lưới & Cát Vàng Sáng', sky: 0xfecaca, ground: 0xfcd34d, fog: 0xfff1f2, ambient: 0xfef3c7, light: 2.4, theme: 'Hoàng Hôn Sa Mạc Hồng' },
  { id: 'sky_skyline_31', name: 'Xanh Da Trời Sáng & Bãi Đá Bạc', sky: 0x38bdf8, ground: 0xcbd5e1, fog: 0xf0f9ff, ambient: 0xe2e8f0, light: 2.5, theme: 'Đô Thị Ánh Sáng' },
  { id: 'sky_jade_32', name: 'Ngọc Lục Nhạt & Cỏ Non Mùa Hạ', sky: 0xa7f3d0, ground: 0x4ade80, fog: 0xecfdf5, ambient: 0xdcfce7, light: 2.5, theme: 'Thung Lũng Lục Bảo' },
  { id: 'sky_amber_33', name: 'Hổ Phách Nắng Sớm & Cỏ Xanh Oliu', sky: 0xfcd34d, ground: 0xa3e635, fog: 0xfffbeb, ambient: 0xf7fee7, light: 2.5, theme: 'Nắng Sớm Oliu' },
  { id: 'sky_cyanmist_34', name: 'Sương Lam Ngọc & Tuyết Bạc Sáng', sky: 0xa5f3fc, ground: 0xe0f2fe, fog: 0xecfeff, ambient: 0xf0f9ff, light: 2.5, theme: 'Sông Băng Lam Ngọc' },
  { id: 'sky_blossom_35', name: 'Tím Cẩm Tú & Cỏ Xanh Mát', sky: 0xc084fc, ground: 0x86efac, fog: 0xfaf5ff, ambient: 0xdcfce7, light: 2.4, theme: 'Vườn Cẩm Tú Cầu' },
  { id: 'sky_horizon_36', name: 'Xanh Chân Trời & Cát Hồng Sáng', sky: 0x7dd3fc, ground: 0xfdba74, fog: 0xf0f9ff, ambient: 0xffedd5, light: 2.5, theme: 'Bãi Biển Cát Vàng' },
  { id: 'sky_limecloud_37', name: 'Trời Bạc Hà Sáng & Thảo Nguyên Chanh', sky: 0x6ee7b7, ground: 0xd9f99d, fog: 0xecfdf5, ambient: 0xf7fee7, light: 2.5, theme: 'Thảo Nguyên Tươi Sáng' },
  { id: 'sky_sunsetgold_38', name: 'Cam Hoàng Hôn & Đá Hồng Sa Thạch', sky: 0xfca5a5, ground: 0xfdba74, fog: 0xfff7ed, ambient: 0xffedd5, light: 2.4, theme: 'Sa Thạch Hoàng Hôn' },
  { id: 'sky_oceanic_39', name: 'Đại Dương Sáng & Bờ Cỏ Biển', sky: 0x06b6d4, ground: 0x5eead4, fog: 0xecfeff, ambient: 0xccfbf1, light: 2.5, theme: 'Cầu Vượt Đại Dương' },
  { id: 'sky_pastelblue_40', name: 'Xanh Phấn Nhạt & Hoa Cải Vàng', sky: 0xbfdbfe, ground: 0xfacc15, fog: 0xeff6ff, ambient: 0xfef9c3, light: 2.5, theme: 'Cánh Đồng Hoa Cải' },
  { id: 'sky_aurora_41', name: 'Cực Quang Xanh Tươi & Đồng Tuyết', sky: 0x34d399, ground: 0xf1f5f9, fog: 0xecfdf5, ambient: 0xe2e8f0, light: 2.5, theme: 'Cực Quang Ban Ngày' },
  { id: 'sky_clementine_42', name: 'Vàng Quýt & Cao Nguyên Xanh Tươi', sky: 0xfdba74, ground: 0x4ade80, fog: 0xfff7ed, ambient: 0xdcfce7, light: 2.4, theme: 'Cao Nguyên Nắng Chiều' },
  { id: 'sky_violetice_43', name: 'Tím Băng Giá & Mặt Hồ Bạc', sky: 0xd8b4fe, ground: 0xbae6fd, fog: 0xf5f3ff, ambient: 0xe0f2fe, light: 2.5, theme: 'Hồ Băng Ánh Tím' },
  { id: 'sky_mintsky_44', name: 'Xanh Lơ Ngọc Bích & Đá Vôi Sáng', sky: 0x5eead4, ground: 0xfef9c3, fog: 0xf0fdfa, ambient: 0xfefce8, light: 2.5, theme: 'Vịnh Đá Vôi Sáng' },
  { id: 'sky_rosewater_45', name: 'Hồng Phấn Sáng & Đồng Cỏ Mượt', sky: 0xfbcfe8, ground: 0x6ee7b7, fog: 0xfdf2f8, ambient: 0xd1fae5, light: 2.5, theme: 'Cánh Đồng Mùa Xuân' },
  { id: 'sky_sunazure_46', name: 'Xanh Thiên Hà Sáng & Cát Trắng', sky: 0x38bdf8, ground: 0xfef3c7, fog: 0xf0f9ff, ambient: 0xfef9c3, light: 2.5, theme: 'Bờ Biển Nắng Rực' },
  { id: 'sky_emeraldsky_47', name: 'Lục Bảo Nhạt & Đồi Thông Xanh', sky: 0x86efac, ground: 0x22c55e, fog: 0xf0fdf4, ambient: 0xdcfce7, light: 2.4, theme: 'Rừng Thông Nắng Mới' },
  { id: 'sky_coralbay_48', name: 'Hồng Cam Nhiệt Đới & Nước Ngọc', sky: 0xfb7185, ground: 0x2dd4bf, fog: 0xfff1f2, ambient: 0xccfbf1, light: 2.4, theme: 'Vịnh Nhiệt Đới Sáng' },
  { id: 'sky_pearlsky_49', name: 'Ngọc Trai Sáng & Thảm Cỏ Xanh Non', sky: 0xe0f2fe, ground: 0x84cc16, fog: 0xf8fafc, ambient: 0xecfccb, light: 2.5, theme: 'Thảo Nguyên Ngọc Trai' },
  { id: 'sky_goldsky_50', name: 'Ánh Dương Rực Rỡ & Biển Xanh Trong', sky: 0xfef08a, ground: 0x38bdf8, fog: 0xfefce8, ambient: 0xe0f2fe, light: 2.5, theme: 'Cầu Vượt Biển Nắng Vàng' }
];

export function getSkyGroundPaletteForInstance(instanceId: number = 1, seed: number = 0): SkyGroundPalette {
  const rng = createSeededPRNG(seed || 101, instanceId * 4099 + 29);
  const offset = rng.int(0, SKY_GROUND_50_EXTRA_PALETTES.length - 1);
  const idx = (offset + (Math.max(1, instanceId) - 1) * 7) % SKY_GROUND_50_EXTRA_PALETTES.length;
  return SKY_GROUND_50_EXTRA_PALETTES[idx];
}

