import type { CSSProperties } from 'react';
import {
  AccentColorId,
  ArabicFontId,
  ClockFontId,
  ColorMode,
  CustomThemeColors,
  DisplaySizeOption,
  LayoutId,
  PrayerTimeEntry,
  ThemeId,
  UiFontId,
} from '../types/jws';

export type GlassKind = 'dark' | 'light' | 'clear' | 'transparent';

export interface ThemeTokens {
  id: ThemeId;
  name: string;
  description: string;
  isLight: boolean;
  isGlass?: boolean;
  glassKind?: GlassKind;
  cardBg?: string;
  swatchBg: string;
  swatchAccent: string;
  rootBg: string;
  headerBg: string;
  headerBorder: string;
  surfaceBg: string;
  surfaceBorder: string;
  primaryText: string;
  secondaryText: string;
  mutedText: string;
  clockText: string;
  accentText: string;
  accentBg: string;
  accentActiveCard: string;
  accentActiveText: string;
  accentActiveSub: string;
  passedText: string;
  marqueeBg: string;
  marqueeText: string;
  marqueeBorder: string;
}

export interface AccentPresetMeta {
  id: AccentColorId;
  label: string;
  swatchClass: string;
}

export interface LayoutPresetMeta {
  id: LayoutId;
  name: string;
  shortName: string;
  description: string;
}

export const LAYOUT_PRESETS: LayoutPresetMeta[] = [
  {
    id: 'classic',
    name: 'Klasik Bawah (JASMA)',
    shortName: 'Klasik Bawah',
    description:
      'Slide jumbotron penuh di tengah dengan jadwal sholat berjejer horizontal di bagian bawah.',
  },
  {
    id: 'sidebar',
    name: 'Sidebar Kiri Modern',
    shortName: 'Sidebar Kiri',
    description:
      'Daftar jadwal sholat vertikal di sisi kiri dan area jumbotron multimedia lebar di sisi kanan.',
  },
  {
    id: 'sidebar-right',
    name: 'Sidebar Kanan Elegan',
    shortName: 'Sidebar Kanan',
    description:
      'Area jumbotron lebar di sisi kiri dengan daftar jadwal sholat vertikal rapi di sisi kanan.',
  },
  {
    id: 'top-strip',
    name: 'Bar Jadwal Atas',
    shortName: 'Jadwal Atas',
    description:
      'Jadwal sholat horizontal di bagian atas tepat di bawah header agar mudah dibaca dari shaf belakang.',
  },
  {
    id: 'floating-glass',
    name: 'Jumbotron Penuh (Kaca Melayang)',
    shortName: 'Kaca Melayang',
    description:
      'Latar multimedia memenuhi seluruh layar dengan kartu jadwal sholat kaca transparan di bawah.',
  },
  {
    id: 'clock-focus',
    name: 'Fokus Jam Besar & Hitung Mundur',
    shortName: 'Fokus Jam Besar',
    description:
      'Panel jam digital ekstra besar dan kartu hitung mundur menonjol di sisi kiri untuk jarak pandang jauh.',
  },
];

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  {
    id: 'default',
    label: 'Ikuti Tema',
    swatchClass: 'bg-gradient-to-br from-amber-300 to-emerald-600',
  },
  { id: 'gold', label: 'Emas Klasik', swatchClass: 'bg-amber-400' },
  { id: 'emerald', label: 'Zamrud Cerah', swatchClass: 'bg-emerald-400' },
  { id: 'sky', label: 'Biru Langit', swatchClass: 'bg-sky-400' },
  { id: 'cyan', label: 'Pirus Toska', swatchClass: 'bg-cyan-400' },
  { id: 'amber', label: 'Tembaga', swatchClass: 'bg-orange-400' },
  { id: 'rose', label: 'Delima', swatchClass: 'bg-rose-400' },
  { id: 'violet', label: 'Lembayung', swatchClass: 'bg-violet-400' },
];

export const THEMES: Record<ThemeId, ThemeTokens> = {
  emerald: {
    id: 'emerald',
    name: 'Zamrud Masjid',
    description: 'Gelap zamrud & emas hangat khas papan digital masjid',
    isLight: false,
    swatchBg: 'bg-[#0A1D18]',
    swatchAccent: 'bg-amber-300',
    rootBg: 'bg-[#071411] text-stone-100',
    headerBg: 'bg-[#0A1D18]/95',
    headerBorder: 'border-emerald-900/60',
    surfaceBg: 'bg-[#0B201B]',
    surfaceBorder: 'border-emerald-900/50',
    primaryText: 'text-stone-50',
    secondaryText: 'text-emerald-100/80',
    mutedText: 'text-emerald-200/55',
    clockText: 'text-amber-300',
    accentText: 'text-amber-300',
    accentBg: 'bg-amber-400',
    accentActiveCard: 'bg-emerald-800/90 border-amber-400/70',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-emerald-100',
    passedText: 'text-stone-400/60',
    marqueeBg: 'bg-[#05100D]',
    marqueeText: 'text-stone-200',
    marqueeBorder: 'border-emerald-900/60',
  },
  midnight: {
    id: 'midnight',
    name: 'Malam Nabawi',
    description: 'Biru malam tenang & aksen kuningan lembut untuk ruangan gelap',
    isLight: false,
    swatchBg: 'bg-[#0D1425]',
    swatchAccent: 'bg-amber-200',
    rootBg: 'bg-[#090E1A] text-slate-100',
    headerBg: 'bg-[#0D1425]/95',
    headerBorder: 'border-slate-800/80',
    surfaceBg: 'bg-[#10182B]',
    surfaceBorder: 'border-slate-800/70',
    primaryText: 'text-slate-50',
    secondaryText: 'text-slate-300',
    mutedText: 'text-slate-400',
    clockText: 'text-amber-200',
    accentText: 'text-amber-300',
    accentBg: 'bg-amber-400',
    accentActiveCard: 'bg-slate-800/95 border-amber-300/70',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-slate-200',
    passedText: 'text-slate-500',
    marqueeBg: 'bg-[#060A13]',
    marqueeText: 'text-slate-200',
    marqueeBorder: 'border-slate-800/80',
  },
  kaabah: {
    id: 'kaabah',
    name: 'Kiswah Emas',
    description: 'Hitam arang mewah & emas kontras tinggi, tajam di layar LED/OLED',
    isLight: false,
    swatchBg: 'bg-[#121110]',
    swatchAccent: 'bg-yellow-300',
    rootBg: 'bg-[#08080A] text-zinc-100',
    headerBg: 'bg-[#111010]/95',
    headerBorder: 'border-amber-500/25',
    surfaceBg: 'bg-[#131211]',
    surfaceBorder: 'border-amber-500/20',
    primaryText: 'text-zinc-50',
    secondaryText: 'text-zinc-300',
    mutedText: 'text-zinc-400',
    clockText: 'text-yellow-300',
    accentText: 'text-amber-300',
    accentBg: 'bg-amber-400',
    accentActiveCard: 'bg-amber-950/70 border-amber-400/80',
    accentActiveText: 'text-yellow-300',
    accentActiveSub: 'text-amber-100',
    passedText: 'text-zinc-500',
    marqueeBg: 'bg-[#050506]',
    marqueeText: 'text-amber-100',
    marqueeBorder: 'border-amber-500/25',
  },
  aqsa: {
    id: 'aqsa',
    name: 'Safir Al-Aqsa',
    description: 'Biru safir dalam & pirus cerah yang sejuk dan menenangkan',
    isLight: false,
    swatchBg: 'bg-[#0A1E2E]',
    swatchAccent: 'bg-cyan-300',
    rootBg: 'bg-[#06131E] text-sky-50',
    headerBg: 'bg-[#0A1E2E]/95',
    headerBorder: 'border-cyan-900/60',
    surfaceBg: 'bg-[#0B2234]',
    surfaceBorder: 'border-cyan-900/50',
    primaryText: 'text-sky-50',
    secondaryText: 'text-sky-200/80',
    mutedText: 'text-cyan-300/60',
    clockText: 'text-cyan-300',
    accentText: 'text-cyan-300',
    accentBg: 'bg-cyan-400',
    accentActiveCard: 'bg-cyan-950/90 border-cyan-400/80',
    accentActiveText: 'text-cyan-200',
    accentActiveSub: 'text-sky-100',
    passedText: 'text-slate-400/60',
    marqueeBg: 'bg-[#040E17]',
    marqueeText: 'text-sky-100',
    marqueeBorder: 'border-cyan-900/60',
  },
  andalusia: {
    id: 'andalusia',
    name: 'Kubah Andalusia',
    description: 'Marun klasik hangat & emas tembaga bernuansa arsitektur Islam',
    isLight: false,
    swatchBg: 'bg-[#211015]',
    swatchAccent: 'bg-amber-300',
    rootBg: 'bg-[#15090D] text-stone-100',
    headerBg: 'bg-[#211015]/95',
    headerBorder: 'border-rose-950/80',
    surfaceBg: 'bg-[#241217]',
    surfaceBorder: 'border-rose-950/75',
    primaryText: 'text-stone-50',
    secondaryText: 'text-rose-100/80',
    mutedText: 'text-rose-200/55',
    clockText: 'text-amber-300',
    accentText: 'text-amber-300',
    accentBg: 'bg-amber-400',
    accentActiveCard: 'bg-rose-950/90 border-amber-400/75',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-rose-100',
    passedText: 'text-stone-400/55',
    marqueeBg: 'bg-[#100609]',
    marqueeText: 'text-amber-100/95',
    marqueeBorder: 'border-rose-950/80',
  },
  forest: {
    id: 'forest',
    name: 'Raudhah Hijau',
    description: 'Hijau zaitun sejuk & aksen mint lembut terinspirasi Raudhah',
    isLight: false,
    swatchBg: 'bg-[#0E2419]',
    swatchAccent: 'bg-emerald-300',
    rootBg: 'bg-[#08170F] text-emerald-50',
    headerBg: 'bg-[#0E2419]/95',
    headerBorder: 'border-emerald-800/50',
    surfaceBg: 'bg-[#112A1D]',
    surfaceBorder: 'border-emerald-800/45',
    primaryText: 'text-emerald-50',
    secondaryText: 'text-emerald-200/80',
    mutedText: 'text-emerald-300/60',
    clockText: 'text-emerald-300',
    accentText: 'text-emerald-300',
    accentBg: 'bg-emerald-400',
    accentActiveCard: 'bg-emerald-900/90 border-emerald-300/75',
    accentActiveText: 'text-emerald-200',
    accentActiveSub: 'text-emerald-50',
    passedText: 'text-emerald-200/40',
    marqueeBg: 'bg-[#06120B]',
    marqueeText: 'text-emerald-100',
    marqueeBorder: 'border-emerald-800/55',
  },
  alabaster: {
    id: 'alabaster',
    name: 'Marmar Terang',
    description: 'Latar terang bersih & hijau tua dengan visibilitas siang hari tinggi',
    isLight: true,
    swatchBg: 'bg-[#F5F6F4]',
    swatchAccent: 'bg-emerald-800',
    rootBg: 'bg-[#F5F6F4] text-stone-900',
    headerBg: 'bg-white',
    headerBorder: 'border-stone-200',
    surfaceBg: 'bg-white',
    surfaceBorder: 'border-stone-200',
    primaryText: 'text-stone-900',
    secondaryText: 'text-stone-600',
    mutedText: 'text-stone-500',
    clockText: 'text-emerald-900',
    accentText: 'text-emerald-800',
    accentBg: 'bg-emerald-800',
    accentActiveCard: 'bg-emerald-900 border-emerald-900 text-white',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-emerald-100',
    passedText: 'text-stone-400',
    marqueeBg: 'bg-emerald-950',
    marqueeText: 'text-stone-100',
    marqueeBorder: 'border-emerald-900',
  },
  madinah: {
    id: 'madinah',
    name: 'Pasir Madinah',
    description: 'Krem hangat & cokelat kayu elegan untuk interior masjid terang',
    isLight: true,
    swatchBg: 'bg-[#F7F1E5]',
    swatchAccent: 'bg-amber-800',
    rootBg: 'bg-[#F7F1E5] text-stone-900',
    headerBg: 'bg-[#FFFDF8]',
    headerBorder: 'border-amber-200/90',
    surfaceBg: 'bg-[#FFFDF8]',
    surfaceBorder: 'border-amber-200/80',
    primaryText: 'text-stone-900',
    secondaryText: 'text-stone-700',
    mutedText: 'text-amber-900/65',
    clockText: 'text-amber-950',
    accentText: 'text-amber-800',
    accentBg: 'bg-amber-800',
    accentActiveCard: 'bg-amber-900 border-amber-900 text-white',
    accentActiveText: 'text-amber-200',
    accentActiveSub: 'text-amber-100',
    passedText: 'text-stone-400',
    marqueeBg: 'bg-[#3D2514]',
    marqueeText: 'text-amber-50',
    marqueeBorder: 'border-amber-900',
  },
  'glass-dark': {
    id: 'glass-dark',
    name: 'Glass Gelap',
    description: 'Kaca buram gelap elegan ala Control Center iPhone mode malam',
    isLight: false,
    isGlass: true,
    glassKind: 'dark',
    cardBg:
      'bg-white/[0.09] border-white/20 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]',
    swatchBg: 'bg-gradient-to-br from-slate-800/90 via-slate-700/75 to-black/90',
    swatchAccent: 'bg-white/85',
    rootBg: 'bg-[#090D14] text-white',
    headerBg:
      'bg-black/40 backdrop-blur-2xl shadow-[inset_0_-1px_0_rgba(255,255,255,0.14)]',
    headerBorder: 'border-white/15',
    surfaceBg:
      'bg-black/42 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]',
    surfaceBorder: 'border-white/15',
    primaryText: 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]',
    secondaryText: 'text-white/80',
    mutedText: 'text-white/60',
    clockText: 'text-white drop-shadow-[0_2px_10px_rgba(255,255,255,0.22)]',
    accentText: 'text-sky-200',
    accentBg: 'bg-white/90',
    accentActiveCard:
      'bg-white/25 border-white/55 backdrop-blur-2xl shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.45)]',
    accentActiveText: 'text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)]',
    accentActiveSub: 'text-white/90',
    passedText: 'text-white/45',
    marqueeBg: 'bg-black/50 backdrop-blur-2xl',
    marqueeText: 'text-white/95',
    marqueeBorder: 'border-white/15',
  },
  'glass-light': {
    id: 'glass-light',
    name: 'Glass Terang',
    description: 'Kaca buram putih susu lembut ala iOS Light Control Center untuk siang hari',
    isLight: true,
    isGlass: true,
    glassKind: 'light',
    cardBg:
      'bg-white/65 border-white/80 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_14px_rgba(15,23,42,0.08)]',
    swatchBg: 'bg-gradient-to-br from-white via-slate-100 to-sky-100',
    swatchAccent: 'bg-slate-800',
    rootBg: 'bg-[#E8EEF5] text-stone-900',
    headerBg:
      'bg-white/60 backdrop-blur-2xl shadow-[inset_0_-1px_0_rgba(255,255,255,0.8)]',
    headerBorder: 'border-white/70',
    surfaceBg:
      'bg-white/55 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]',
    surfaceBorder: 'border-white/70',
    primaryText: 'text-slate-900',
    secondaryText: 'text-slate-700',
    mutedText: 'text-slate-600',
    clockText: 'text-slate-950',
    accentText: 'text-emerald-800',
    accentBg: 'bg-slate-900',
    accentActiveCard:
      'bg-slate-900/90 border-slate-900 text-white backdrop-blur-2xl shadow-[0_8px_22px_rgba(15,23,42,0.28)]',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-slate-100',
    passedText: 'text-slate-500/80',
    marqueeBg: 'bg-white/70 backdrop-blur-2xl',
    marqueeText: 'text-slate-900',
    marqueeBorder: 'border-white/75',
  },
  'glass-clear': {
    id: 'glass-clear',
    name: 'Transparan Glass',
    description: 'Kaca bening berkilau ala Action Center iPhone Liquid Glass dengan opasiti fleksibel',
    isLight: false,
    isGlass: true,
    glassKind: 'clear',
    cardBg:
      'bg-white/[0.15] border-white/30 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_4px_16px_rgba(0,0,0,0.18)]',
    swatchBg: 'bg-gradient-to-br from-sky-200/75 via-white/50 to-indigo-300/65',
    swatchAccent: 'bg-white',
    rootBg: 'bg-[#0C1420] text-white',
    headerBg:
      'bg-white/[0.13] backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.34)]',
    headerBorder: 'border-white/25',
    surfaceBg:
      'bg-white/[0.12] backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.32)]',
    surfaceBorder: 'border-white/25',
    primaryText: 'text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]',
    secondaryText: 'text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]',
    mutedText: 'text-white/75',
    clockText: 'text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]',
    accentText: 'text-amber-200 drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]',
    accentBg: 'bg-white',
    accentActiveCard:
      'bg-white/30 border-white/70 backdrop-blur-2xl shadow-[0_8px_28px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.65)]',
    accentActiveText: 'text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)]',
    accentActiveSub: 'text-white',
    passedText: 'text-white/55',
    marqueeBg:
      'bg-white/[0.14] backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]',
    marqueeText: 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]',
    marqueeBorder: 'border-white/25',
  },
  transparent: {
    id: 'transparent',
    name: 'Transparan',
    description: 'Panel bening tanpa blur di atas wallpaper dengan slider tingkat opasiti 0–100%',
    isLight: false,
    isGlass: true,
    glassKind: 'transparent',
    cardBg: 'border-white/25',
    swatchBg: 'bg-[repeating-conic-gradient(#334155_0%_25%,#1e293b_0%_50%)] bg-[length:10px_10px]',
    swatchAccent: 'bg-amber-300',
    rootBg: 'bg-black text-white',
    headerBg: 'bg-black/35',
    headerBorder: 'border-white/20',
    surfaceBg: 'bg-black/35',
    surfaceBorder: 'border-white/20',
    primaryText: 'text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]',
    secondaryText: 'text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]',
    mutedText: 'text-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]',
    clockText: 'text-amber-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]',
    accentText: 'text-amber-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]',
    accentBg: 'bg-amber-400',
    accentActiveCard:
      'bg-emerald-700/75 border-amber-300/85 shadow-[0_6px_20px_rgba(0,0,0,0.45)]',
    accentActiveText: 'text-amber-200 drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]',
    accentActiveSub: 'text-white',
    passedText: 'text-white/55',
    marqueeBg: 'bg-black/45',
    marqueeText: 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]',
    marqueeBorder: 'border-white/20',
  },
};

type AccentTokenOverride = Pick<
  ThemeTokens,
  'clockText' | 'accentText' | 'accentBg' | 'accentActiveCard' | 'accentActiveText' | 'accentActiveSub'
>;

const DARK_ACCENT_OVERRIDES: Record<Exclude<AccentColorId, 'default'>, AccentTokenOverride> = {
  gold: {
    clockText: 'text-amber-300',
    accentText: 'text-amber-300',
    accentBg: 'bg-amber-400',
    accentActiveCard: 'bg-amber-950/75 border-amber-400/80',
    accentActiveText: 'text-amber-300',
    accentActiveSub: 'text-amber-100',
  },
  emerald: {
    clockText: 'text-emerald-300',
    accentText: 'text-emerald-300',
    accentBg: 'bg-emerald-400',
    accentActiveCard: 'bg-emerald-900/85 border-emerald-400/80',
    accentActiveText: 'text-emerald-300',
    accentActiveSub: 'text-emerald-100',
  },
  sky: {
    clockText: 'text-sky-300',
    accentText: 'text-sky-300',
    accentBg: 'bg-sky-400',
    accentActiveCard: 'bg-sky-950/80 border-sky-400/80',
    accentActiveText: 'text-sky-300',
    accentActiveSub: 'text-sky-100',
  },
  cyan: {
    clockText: 'text-cyan-300',
    accentText: 'text-cyan-300',
    accentBg: 'bg-cyan-400',
    accentActiveCard: 'bg-cyan-950/85 border-cyan-400/80',
    accentActiveText: 'text-cyan-300',
    accentActiveSub: 'text-cyan-100',
  },
  amber: {
    clockText: 'text-orange-300',
    accentText: 'text-orange-300',
    accentBg: 'bg-orange-400',
    accentActiveCard: 'bg-orange-950/75 border-orange-400/80',
    accentActiveText: 'text-orange-300',
    accentActiveSub: 'text-orange-100',
  },
  rose: {
    clockText: 'text-rose-300',
    accentText: 'text-rose-300',
    accentBg: 'bg-rose-400',
    accentActiveCard: 'bg-rose-950/75 border-rose-400/80',
    accentActiveText: 'text-rose-300',
    accentActiveSub: 'text-rose-100',
  },
  violet: {
    clockText: 'text-violet-300',
    accentText: 'text-violet-300',
    accentBg: 'bg-violet-400',
    accentActiveCard: 'bg-violet-950/80 border-violet-400/80',
    accentActiveText: 'text-violet-300',
    accentActiveSub: 'text-violet-100',
  },
};

const LIGHT_ACCENT_OVERRIDES: Record<Exclude<AccentColorId, 'default'>, AccentTokenOverride> = {
  gold: {
    clockText: 'text-amber-900',
    accentText: 'text-amber-800',
    accentBg: 'bg-amber-700',
    accentActiveCard: 'bg-amber-900 border-amber-900 text-white',
    accentActiveText: 'text-amber-200',
    accentActiveSub: 'text-amber-100',
  },
  emerald: {
    clockText: 'text-emerald-900',
    accentText: 'text-emerald-800',
    accentBg: 'bg-emerald-800',
    accentActiveCard: 'bg-emerald-900 border-emerald-900 text-white',
    accentActiveText: 'text-emerald-200',
    accentActiveSub: 'text-emerald-100',
  },
  sky: {
    clockText: 'text-sky-900',
    accentText: 'text-sky-800',
    accentBg: 'bg-sky-800',
    accentActiveCard: 'bg-sky-900 border-sky-900 text-white',
    accentActiveText: 'text-sky-200',
    accentActiveSub: 'text-sky-100',
  },
  cyan: {
    clockText: 'text-cyan-900',
    accentText: 'text-cyan-800',
    accentBg: 'bg-cyan-800',
    accentActiveCard: 'bg-cyan-900 border-cyan-900 text-white',
    accentActiveText: 'text-cyan-200',
    accentActiveSub: 'text-cyan-100',
  },
  amber: {
    clockText: 'text-orange-900',
    accentText: 'text-orange-800',
    accentBg: 'bg-orange-800',
    accentActiveCard: 'bg-orange-900 border-orange-900 text-white',
    accentActiveText: 'text-orange-200',
    accentActiveSub: 'text-orange-100',
  },
  rose: {
    clockText: 'text-rose-900',
    accentText: 'text-rose-800',
    accentBg: 'bg-rose-800',
    accentActiveCard: 'bg-rose-900 border-rose-900 text-white',
    accentActiveText: 'text-rose-200',
    accentActiveSub: 'text-rose-100',
  },
  violet: {
    clockText: 'text-violet-900',
    accentText: 'text-violet-800',
    accentBg: 'bg-violet-800',
    accentActiveCard: 'bg-violet-900 border-violet-900 text-white',
    accentActiveText: 'text-violet-200',
    accentActiveSub: 'text-violet-100',
  },
};

/**
 * Determines whether current time is daytime for Auto Mode (White Mode in daytime, Dark Mode at night).
 * Uses mosque's actual Syuruq..Maghrib times when available, falling back to 06:00..18:00.
 */
export function isDaytimeForAutoMode(now: Date, todayPrayers?: PrayerTimeEntry[]): boolean {
  if (todayPrayers && todayPrayers.length > 0) {
    const syuruq = todayPrayers.find((p) => p.key === 'syuruq');
    const maghrib = todayPrayers.find((p) => p.key === 'maghrib');
    if (syuruq && maghrib) {
      const nowMs = now.getTime();
      return nowMs >= syuruq.time.getTime() && nowMs < maghrib.time.getTime();
    }
  }
  const hour = now.getHours();
  return hour >= 6 && hour < 18;
}

export function resolveEffectiveColorMode(
  colorMode: ColorMode | undefined,
  isDaytime: boolean
): 'dark' | 'light' {
  if (colorMode === 'light') return 'light';
  if (colorMode === 'auto') return isDaytime ? 'light' : 'dark';
  return 'dark';
}

function adaptThemeToColorMode(base: ThemeTokens, effectiveMode: 'dark' | 'light'): ThemeTokens {
  if (effectiveMode === 'light') {
    if (base.isLight) return base;
    if (base.id === 'glass-dark') return THEMES['glass-light'];
    if (base.id === 'glass-clear') {
      return {
        ...THEMES['glass-light'],
        id: 'glass-clear',
        name: 'Transparan Glass',
        glassKind: 'clear',
        headerBg:
          'bg-white/45 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
        surfaceBg:
          'bg-white/40 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
        cardBg:
          'bg-white/50 border-white/75 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_14px_rgba(15,23,42,0.08)]',
      };
    }
    if (base.id === 'transparent') {
      return {
        ...THEMES['glass-light'],
        id: 'transparent',
        name: 'Transparan',
        glassKind: 'transparent',
        headerBg: 'bg-white/55',
        surfaceBg: 'bg-white/55',
        marqueeBg: 'bg-white/65',
        cardBg: 'border-white/75',
      };
    }
    if (base.id === 'kaabah' || base.id === 'andalusia') {
      return THEMES.madinah;
    }
    return THEMES.alabaster;
  }

  // effectiveMode === 'dark'
  if (!base.isLight) return base;
  if (base.id === 'glass-light') return THEMES['glass-dark'];
  if (base.id === 'madinah') return THEMES.andalusia;
  return THEMES.emerald;
}

export function resolveTheme(
  themeId: ThemeId,
  accentColor?: AccentColorId,
  colorMode?: ColorMode,
  isDaytime = false
): ThemeTokens {
  const rawBase = THEMES[themeId] || THEMES.emerald;
  const base = colorMode
    ? adaptThemeToColorMode(rawBase, resolveEffectiveColorMode(colorMode, isDaytime))
    : rawBase;

  if (!accentColor || accentColor === 'default') {
    return base;
  }
  const overrides = base.isLight
    ? LIGHT_ACCENT_OVERRIDES[accentColor]
    : DARK_ACCENT_OVERRIDES[accentColor];
  if (!overrides) return base;
  return { ...base, ...overrides };
}

export interface GlassSurfaceStyles {
  header?: CSSProperties;
  surface?: CSSProperties;
  card?: CSSProperties;
  marquee?: CSSProperties;
}

/**
 * Generates dynamic inline RGBA background opacity styles for Glass & Transparent themes
 * driven by the user's `glassOpacity` slider (0..100).
 */
export function getGlassSurfaceStyles(
  theme: ThemeTokens,
  glassOpacity = 40
): GlassSurfaceStyles {
  if (!theme.isGlass) return {};

  const clamped = Math.max(0, Math.min(100, Number.isFinite(glassOpacity) ? glassOpacity : 40));
  const a = clamped / 100;

  if (theme.glassKind === 'transparent') {
    const rgb = theme.isLight ? '255, 255, 255' : '0, 0, 0';
    return {
      header: { backgroundColor: `rgba(${rgb}, ${a.toFixed(3)})` },
      surface: { backgroundColor: `rgba(${rgb}, ${a.toFixed(3)})` },
      card: { backgroundColor: `rgba(${rgb}, ${(a * 0.85).toFixed(3)})` },
      marquee: { backgroundColor: `rgba(${rgb}, ${Math.min(0.95, a + 0.06).toFixed(3)})` },
    };
  }

  if (theme.glassKind === 'light' || (theme.glassKind === 'clear' && theme.isLight)) {
    const surfaceAlpha = theme.glassKind === 'clear' ? a * 0.65 : Math.min(0.95, a * 0.85 + 0.1);
    const cardAlpha = theme.glassKind === 'clear' ? a * 0.72 : Math.min(0.95, a * 0.88 + 0.14);
    return {
      header: { backgroundColor: `rgba(255, 255, 255, ${surfaceAlpha.toFixed(3)})` },
      surface: { backgroundColor: `rgba(255, 255, 255, ${surfaceAlpha.toFixed(3)})` },
      card: { backgroundColor: `rgba(255, 255, 255, ${cardAlpha.toFixed(3)})` },
      marquee: { backgroundColor: `rgba(255, 255, 255, ${Math.min(0.96, surfaceAlpha + 0.06).toFixed(3)})` },
    };
  }

  if (theme.glassKind === 'clear') {
    return {
      header: { backgroundColor: `rgba(255, 255, 255, ${(a * 0.36).toFixed(3)})` },
      surface: { backgroundColor: `rgba(255, 255, 255, ${(a * 0.32).toFixed(3)})` },
      card: { backgroundColor: `rgba(255, 255, 255, ${(a * 0.42).toFixed(3)})` },
      marquee: { backgroundColor: `rgba(255, 255, 255, ${(a * 0.36).toFixed(3)})` },
    };
  }

  // glass-dark
  return {
    header: { backgroundColor: `rgba(8, 12, 20, ${a.toFixed(3)})` },
    surface: { backgroundColor: `rgba(10, 14, 24, ${a.toFixed(3)})` },
    card: { backgroundColor: `rgba(255, 255, 255, ${Math.max(0.03, a * 0.25).toFixed(3)})` },
    marquee: { backgroundColor: `rgba(6, 10, 18, ${Math.min(0.95, a + 0.08).toFixed(3)})` },
  };
}

export function getLayoutLabel(layoutId: LayoutId): string {
  return LAYOUT_PRESETS.find((l) => l.id === layoutId)?.shortName || 'Klasik Bawah';
}

export const HEADER_SCALE: Record<
  DisplaySizeOption,
  {
    headerPad: string;
    clock: string;
    seconds: string;
    tz: string;
    title: string;
    address: string;
    date: string;
    subdate: string;
  }
> = {
  sm: {
    headerPad: 'py-2 sm:py-2.5',
    clock: 'text-2xl sm:text-3xl xl:text-4xl',
    seconds: 'text-base sm:text-lg xl:text-xl',
    tz: 'text-[11px] sm:text-xs',
    title: 'text-base sm:text-lg xl:text-xl',
    address: 'text-[11px] sm:text-xs',
    date: 'text-xs sm:text-sm',
    subdate: 'text-[11px] sm:text-xs',
  },
  md: {
    headerPad: 'py-2.5 sm:py-3',
    clock: 'text-3xl sm:text-4xl xl:text-5xl',
    seconds: 'text-lg sm:text-xl xl:text-2xl',
    tz: 'text-xs sm:text-sm',
    title: 'text-lg sm:text-xl xl:text-2xl',
    address: 'text-xs sm:text-sm',
    date: 'text-xs sm:text-sm',
    subdate: 'text-xs',
  },
  lg: {
    headerPad: 'py-3 sm:py-4',
    clock: 'text-4xl sm:text-5xl xl:text-6xl',
    seconds: 'text-xl sm:text-2xl xl:text-3xl',
    tz: 'text-xs sm:text-sm',
    title: 'text-xl sm:text-2xl xl:text-3xl',
    address: 'text-xs sm:text-sm',
    date: 'text-sm sm:text-base',
    subdate: 'text-xs sm:text-sm',
  },
  xl: {
    headerPad: 'py-3.5 sm:py-5',
    clock: 'text-5xl sm:text-6xl xl:text-7xl',
    seconds: 'text-2xl sm:text-3xl xl:text-4xl',
    tz: 'text-sm sm:text-base',
    title: 'text-2xl sm:text-3xl xl:text-4xl',
    address: 'text-sm sm:text-base',
    date: 'text-base sm:text-lg',
    subdate: 'text-sm sm:text-base',
  },
};

export const SIDEBAR_WIDTH_SCALE: Record<DisplaySizeOption, string> = {
  sm: 'lg:w-72 xl:w-80',
  md: 'lg:w-[21rem] xl:w-[24rem]',
  lg: 'lg:w-[23rem] xl:w-[27rem]',
  xl: 'lg:w-[26rem] xl:w-[30rem]',
};

export const RUNNING_TEXT_SCALE: Record<
  DisplaySizeOption,
  {
    bar: string;
    text: string;
  }
> = {
  sm: {
    bar: 'h-9 sm:h-10',
    text: 'text-xs sm:text-sm font-medium',
  },
  md: {
    bar: 'h-11 sm:h-12',
    text: 'text-sm sm:text-base font-medium',
  },
  lg: {
    bar: 'h-13 sm:h-14',
    text: 'text-base sm:text-xl font-medium',
  },
  xl: {
    bar: 'h-16 sm:h-18',
    text: 'text-xl sm:text-2xl font-semibold',
  },
};

export interface FontPresetOption<T extends string> {
  id: T;
  label: string;
  description: string;
  cssFamily: string;
}

export const UI_FONT_PRESETS: FontPresetOption<UiFontId>[] = [
  {
    id: 'jakarta',
    label: 'Plus Jakarta Sans',
    description: 'Modern, bersih & mudah dibaca di TV (Default)',
    cssFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'inter',
    label: 'Inter Sans',
    description: 'Tegas, rapi & netral untuk papan informasi',
    cssFamily: '"Inter", ui-sans-serif, system-ui, -apple-system, sans-serif',
  },
  {
    id: 'poppins',
    label: 'Poppins',
    description: 'Geometris bulat, ramah & jelas dari jauh',
    cssFamily: '"Poppins", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'serif',
    label: 'Georgia Serif',
    description: 'Serif klasik formal (100% offline bawaan sistem)',
    cssFamily: 'Georgia, "Times New Roman", serif',
  },
  {
    id: 'playfair',
    label: 'Playfair Display',
    description: 'Serif elegan bergaya arsitektur masjid',
    cssFamily: '"Playfair Display", Georgia, serif',
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    description: 'Gaya digital monospaced presisi penuh',
    cssFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
];

export const CLOCK_FONT_PRESETS: FontPresetOption<ClockFontId>[] = [
  {
    id: 'mono',
    label: 'JetBrains Mono',
    description: 'Angka digital presisi & stabil (Default)',
    cssFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
  {
    id: 'orbitron',
    label: 'Orbitron LED',
    description: 'Gaya jam LED masjid modern futuristik',
    cssFamily: '"Orbitron", "JetBrains Mono", ui-monospace, monospace',
  },
  {
    id: 'jakarta',
    label: 'Plus Jakarta Sans',
    description: 'Angka modern tebal & bersih',
    cssFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'serif',
    label: 'Serif Klasik',
    description: 'Angka serif elegan & hangat',
    cssFamily: 'Georgia, "Times New Roman", serif',
  },
];

export const ARABIC_FONT_PRESETS: FontPresetOption<ArabicFontId>[] = [
  {
    id: 'amiri',
    label: 'Amiri Naskh',
    description: 'Kaligrafi Naskh klasik indah (Default)',
    cssFamily: '"Amiri", "Traditional Arabic", serif',
  },
  {
    id: 'scheherazade',
    label: 'Scheherazade New',
    description: 'Gaya mushaf jelas & tegas di layar besar',
    cssFamily: '"Scheherazade New", "Amiri", "Traditional Arabic", serif',
  },
  {
    id: 'noto-naskh',
    label: 'Noto Naskh Arabic',
    description: 'Modern, rapi & mudah dibaca cepat',
    cssFamily: '"Noto Naskh Arabic", "Amiri", sans-serif',
  },
  {
    id: 'traditional',
    label: 'Traditional Arabic',
    description: 'Huruf Arab klasik bawaan sistem',
    cssFamily: '"Traditional Arabic", "Arabic Typesetting", serif',
  },
];

export interface CustomPalettePreset {
  id: string;
  label: string;
  colors: Omit<CustomThemeColors, 'enabled'>;
}

export const CUSTOM_PALETTE_PRESETS: CustomPalettePreset[] = [
  {
    id: 'emerald-gold',
    label: 'Zamrud & Emas',
    colors: {
      bgColor: '#071411',
      surfaceColor: '#0B201B',
      textColor: '#F5F5F4',
      mutedTextColor: '#A7F3D0',
      accentColor: '#FCD34D',
      marqueeBgColor: '#05100D',
      marqueeTextColor: '#E7E5E4',
      phaseBgColor: '#061814',
      phaseTextColor: '#FFFFFF',
      phaseAccentColor: '#FCD34D',
    },
  },
  {
    id: 'midnight-sky',
    label: 'Biru Malam',
    colors: {
      bgColor: '#070E1C',
      surfaceColor: '#0E1A30',
      textColor: '#F1F5F9',
      mutedTextColor: '#93C5FD',
      accentColor: '#38BDF8',
      marqueeBgColor: '#040914',
      marqueeTextColor: '#E2E8F0',
      phaseBgColor: '#081226',
      phaseTextColor: '#F8FAFC',
      phaseAccentColor: '#7DD3FC',
    },
  },
  {
    id: 'kiswah-black',
    label: 'Hitam Kiswah',
    colors: {
      bgColor: '#070709',
      surfaceColor: '#131210',
      textColor: '#FAFAFA',
      mutedTextColor: '#D4D4D8',
      accentColor: '#FACC15',
      marqueeBgColor: '#030304',
      marqueeTextColor: '#FEF3C7',
      phaseBgColor: '#050507',
      phaseTextColor: '#FFFFFF',
      phaseAccentColor: '#FACC15',
    },
  },
  {
    id: 'andalusia-maroon',
    label: 'Marun Andalusia',
    colors: {
      bgColor: '#16090D',
      surfaceColor: '#251117',
      textColor: '#FFF7ED',
      mutedTextColor: '#FECDD3',
      accentColor: '#FBBF24',
      marqueeBgColor: '#100609',
      marqueeTextColor: '#FEF3C7',
      phaseBgColor: '#1A0A0F',
      phaseTextColor: '#FFF7ED',
      phaseAccentColor: '#FBBF24',
    },
  },
  {
    id: 'clean-white',
    label: 'Putih Bersih',
    colors: {
      bgColor: '#F4F5F4',
      surfaceColor: '#FFFFFF',
      textColor: '#1C1917',
      mutedTextColor: '#57534E',
      accentColor: '#047857',
      marqueeBgColor: '#064E3B',
      marqueeTextColor: '#F5F5F4',
      phaseBgColor: '#064E3B',
      phaseTextColor: '#FFFFFF',
      phaseAccentColor: '#FDE68A',
    },
  },
];

export function resolveUiFontFamily(fontId?: UiFontId): string {
  return UI_FONT_PRESETS.find((f) => f.id === fontId)?.cssFamily || UI_FONT_PRESETS[0].cssFamily;
}

export function resolveClockFontFamily(fontId?: ClockFontId): string {
  return CLOCK_FONT_PRESETS.find((f) => f.id === fontId)?.cssFamily || CLOCK_FONT_PRESETS[0].cssFamily;
}

export function resolveArabicFontFamily(fontId?: ArabicFontId): string {
  return ARABIC_FONT_PRESETS.find((f) => f.id === fontId)?.cssFamily || ARABIC_FONT_PRESETS[0].cssFamily;
}

/**
 * Generates CSS custom properties + inline fontFamily for typography customization
 * across Main Display, Adzan/Iqomah/Sholat Overlay, and Live Preview.
 */
export function getTypographyStyleVars(
  uiFont?: UiFontId,
  clockFont?: ClockFontId,
  arabicFont?: ArabicFontId
): CSSProperties {
  const uiFamily = resolveUiFontFamily(uiFont);
  const clockFamily = resolveClockFontFamily(clockFont);
  const arabicFamily = resolveArabicFontFamily(arabicFont);
  return {
    fontFamily: uiFamily,
    ['--jws-font-ui' as string]: uiFamily,
    ['--jws-font-clock' as string]: clockFamily,
    ['--jws-font-arabic' as string]: arabicFamily,
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(11, 32, 27, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface CustomColorStyles {
  enabled: boolean;
  root?: CSSProperties;
  header?: CSSProperties;
  surface?: CSSProperties;
  card?: CSSProperties;
  activeCard?: CSSProperties;
  primaryText?: CSSProperties;
  mutedText?: CSSProperties;
  clockText?: CSSProperties;
  accentText?: CSSProperties;
  marquee?: CSSProperties;
  marqueeText?: CSSProperties;
  phaseRoot?: CSSProperties;
  phaseGlow?: string;
  phaseText?: CSSProperties;
  phaseMutedText?: CSSProperties;
  phaseAccent?: CSSProperties;
}

/**
 * Generates inline CSS overrides when Custom Theme Colors are enabled,
 * respecting Glass/Transparent opacity when active on Glass themes.
 */
export function getCustomColorStyles(
  customColors?: CustomThemeColors,
  isGlass?: boolean,
  glassOpacity = 40
): CustomColorStyles {
  if (!customColors || !customColors.enabled) {
    return { enabled: false };
  }
  const alpha = isGlass ? Math.max(0.12, Math.min(0.95, glassOpacity / 100)) : 1;
  const surfaceBg = isGlass
    ? hexToRgba(customColors.surfaceColor, alpha)
    : customColors.surfaceColor;
  const cardBg = isGlass
    ? hexToRgba(customColors.surfaceColor, Math.max(0.1, alpha * 0.82))
    : hexToRgba(customColors.textColor, 0.05);
  const marqueeBg = isGlass
    ? hexToRgba(customColors.marqueeBgColor, Math.min(0.96, alpha + 0.08))
    : customColors.marqueeBgColor;

  return {
    enabled: true,
    root: {
      backgroundColor: customColors.bgColor,
      color: customColors.textColor,
    },
    header: {
      backgroundColor: surfaceBg,
      borderColor: hexToRgba(customColors.accentColor, 0.28),
    },
    surface: {
      backgroundColor: surfaceBg,
      borderColor: hexToRgba(customColors.accentColor, 0.22),
    },
    card: {
      backgroundColor: cardBg,
      borderColor: hexToRgba(customColors.textColor, 0.14),
    },
    activeCard: {
      backgroundColor: hexToRgba(customColors.accentColor, isGlass ? 0.34 : 0.22),
      borderColor: customColors.accentColor,
    },
    primaryText: { color: customColors.textColor },
    mutedText: { color: customColors.mutedTextColor },
    clockText: { color: customColors.accentColor },
    accentText: { color: customColors.accentColor },
    marquee: {
      backgroundColor: marqueeBg,
      borderColor: hexToRgba(customColors.accentColor, 0.25),
    },
    marqueeText: { color: customColors.marqueeTextColor },
    phaseRoot: {
      backgroundColor: customColors.phaseBgColor,
      color: customColors.phaseTextColor,
    },
    phaseGlow: `radial-gradient(circle at 50% 42%, ${hexToRgba(customColors.phaseAccentColor, 0.32)} 0%, ${customColors.phaseBgColor} 70%)`,
    phaseText: { color: customColors.phaseTextColor },
    phaseMutedText: { color: hexToRgba(customColors.phaseTextColor, 0.78) },
    phaseAccent: { color: customColors.phaseAccentColor },
  };
}

function getHexLuminance(hex: string): number {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 0.1;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface QuoteSlideVisualStyles {
  arabic: CSSProperties;
  translation: CSSProperties;
  source: CSSProperties;
  useDarkText: boolean;
}

const THEME_QUOTE_SHADOW_HEX: Record<
  ThemeId,
  { shadowHex: string; arabicColor?: string; sourceColor?: string }
> = {
  emerald: { shadowHex: '#03130E' },
  midnight: { shadowHex: '#040A18' },
  kaabah: { shadowHex: '#080603' },
  aqsa: { shadowHex: '#041018' },
  andalusia: { shadowHex: '#18050B' },
  forest: { shadowHex: '#04120B' },
  alabaster: { shadowHex: '#FAF7F0', arabicColor: '#065F46', sourceColor: '#B45309' },
  madinah: { shadowHex: '#F5FBF7', arabicColor: '#065F46', sourceColor: '#92400E' },
  'glass-dark': { shadowHex: '#03100D' },
  'glass-light': { shadowHex: '#FFFFFF', arabicColor: '#065F46', sourceColor: '#B45309' },
  'glass-clear': { shadowHex: '#000000' },
  transparent: { shadowHex: '#000000' },
};

function buildPerLetterShadow(shadowHex: string, isLightHalo: boolean): string {
  if (isLightHalo) {
    return [
      `0 1px 2px ${hexToRgba(shadowHex, 0.98)}`,
      `0 0 4px ${hexToRgba(shadowHex, 0.95)}`,
      `0 2px 6px ${hexToRgba(shadowHex, 0.88)}`,
      `0 0 12px ${hexToRgba(shadowHex, 0.72)}`,
    ].join(', ');
  }
  return [
    `0 1px 2px rgba(0, 0, 0, 0.96)`,
    `0 0 4px ${hexToRgba(shadowHex, 0.92)}`,
    `0 2px 5px ${hexToRgba(shadowHex, 0.88)}`,
    `0 3px 12px rgba(0, 0, 0, 0.76)`,
  ].join(', ');
}

/**
 * Menghasilkan efek shadow per huruf (text-shadow rapat mengikuti kontur huruf & harakat,
 * tanpa kotak/box di belakang teks) yang warnanya menyesuaikan tema aktif atau warna kustom,
 * sehingga tulisan Hadits & Ayat tetap tajam terbaca meski latar gambar terang.
 */
export function getQuoteSlideStyles(
  theme?: ThemeTokens,
  customColors?: CustomThemeColors
): QuoteSlideVisualStyles {
  if (customColors?.enabled) {
    const textIsDark = getHexLuminance(customColors.textColor) < 0.45;
    const bgIsDark = getHexLuminance(customColors.bgColor) < 0.45;
    const shadowHex = textIsDark
      ? bgIsDark
        ? '#FFFFFF'
        : customColors.bgColor
      : bgIsDark
        ? customColors.bgColor
        : '#000000';
    const textShadow = buildPerLetterShadow(shadowHex, textIsDark);

    return {
      useDarkText: textIsDark,
      arabic: {
        color: customColors.accentColor,
        textShadow,
      },
      translation: {
        color: customColors.textColor,
        textShadow,
      },
      source: {
        color: customColors.accentColor,
        textShadow,
      },
    };
  }

  const palette = (theme && THEME_QUOTE_SHADOW_HEX[theme.id]) || THEME_QUOTE_SHADOW_HEX.emerald;
  const isLightTheme = Boolean(theme?.isLight);
  const textShadow = buildPerLetterShadow(palette.shadowHex, isLightTheme);

  return {
    useDarkText: isLightTheme,
    arabic: {
      ...(isLightTheme && palette.arabicColor ? { color: palette.arabicColor } : undefined),
      textShadow,
    },
    translation: {
      ...(isLightTheme ? { color: '#1C1917' } : undefined),
      textShadow,
    },
    source: {
      ...(isLightTheme && palette.sourceColor ? { color: palette.sourceColor } : undefined),
      textShadow,
    },
  };
}
