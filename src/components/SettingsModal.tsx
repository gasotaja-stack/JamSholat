import { ManualUpdateUploader } from './ManualUpdateUploader';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Link2,
  Monitor,
  Moon,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Sun,
  SunMoon,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AccentColorId,
  ActivePhaseState,
  AdminBarMode,
  CalcMethodId,
  ColorMode,
  DailyImamEntries,
  DayOfWeekKey,
  DisplaySizeOption,
  FivePrayerKey,
  HijriDateInfo,
  ImamPrayerKey,
  JwsConfig,
  JwsPhase,
  PrayerKey,
  PrayerTimeEntry,
  ScheduledMediaItem,
  SlideTransitionId,
  SlideType,
  ThemeId,
} from '../types/jws';
import {
  CALC_METHODS,
  calculatePrayerTimesForDate,
  computeActivePhase,
  gregorianToHijri,
} from '../utils/prayerTimes';
import { DEFAULT_CONFIG, DEFAULT_WALLPAPERS } from '../data/defaultConfig';
import { ACCENT_PRESETS, LAYOUT_PRESETS, THEMES, isDaytimeForAutoMode } from '../utils/themes';
import {
  DEFAULT_SLIDE_DURATIONS,
  DEFAULT_SLIDE_ORDER,
  SLIDE_TRANSITIONS,
  SLIDE_TYPE_META,
  isSlideTypeEnabled,
  normalizeSlideOrder,
} from '../utils/slideBuilder';
import { extractYoutubeEmbedUrl, isSafeHttpUrl } from '../utils/videoStore';
import { normalizeConfig, postSettingsToApi } from '../utils/configStorage';
import { soundEngine } from '../utils/soundEngine';
import { LocationSelector } from './LocationSelector';
import { VideoSlideManager } from './VideoSlideManager';
import { ScheduledMediaManager } from './ScheduledMediaManager';
import { AppMiniPreview } from './AppMiniPreview';

interface SettingsModalProps {
  mode?: 'modal' | 'page';
  config: JwsConfig;
  now: Date;
  todayPrayers: PrayerTimeEntry[];
  phaseState: ActivePhaseState;
  gregorianLabel: string;
  hijriInfo: HijriDateInfo;
  activeMediaId?: string | null;
  onUpdate: (next: JwsConfig) => void;
  onClose: () => void;
  onTriggerSimulation: (phase: Exclude<JwsPhase, 'normal'>) => void;
  onPlayScheduledMedia: (item: ScheduledMediaItem) => void;
  onStopScheduledMedia: () => void;
}

type TabId = 'display' | 'location' | 'adzan' | 'content' | 'scheduled' | 'backup';

const PRAYER_LABELS: { key: PrayerKey; label: string }[] = [
  { key: 'imsak', label: 'Imsak' },
  { key: 'subuh', label: 'Subuh' },
  { key: 'syuruq', label: 'Syuruq' },
  { key: 'dhuha', label: 'Dhuha' },
  { key: 'dzuhur', label: 'Dzuhur' },
  { key: 'ashar', label: 'Ashar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isya', label: 'Isya' },
];

const FIVE_PRAYERS: { key: FivePrayerKey; label: string }[] = [
  { key: 'subuh', label: 'Subuh' },
  { key: 'dzuhur', label: 'Dzuhur' },
  { key: 'ashar', label: 'Ashar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isya', label: 'Isya' },
];

const IMAM_PRAYER_ITEMS: { key: ImamPrayerKey; label: string; category: string }[] = [
  { key: 'subuh', label: 'Subuh', category: 'Fardhu' },
  { key: 'dzuhur', label: 'Dzuhur', category: 'Fardhu' },
  { key: 'ashar', label: 'Ashar', category: 'Fardhu' },
  { key: 'maghrib', label: 'Maghrib', category: 'Fardhu' },
  { key: 'isya', label: 'Isya', category: 'Fardhu' },
  { key: 'dhuha', label: 'Sholat Sunnah Dhuha', category: 'Sunnah' },
];

const WEEK_DAYS: { key: DayOfWeekKey; label: string }[] = [
  { key: '1', label: 'Senin' },
  { key: '2', label: 'Selasa' },
  { key: '3', label: 'Rabu' },
  { key: '4', label: 'Kamis' },
  { key: '5', label: 'Jumat' },
  { key: '6', label: 'Sabtu' },
  { key: '0', label: 'Ahad' },
];

const DISPLAY_SIZE_OPTIONS: { id: DisplaySizeOption; label: string }[] = [
  { id: 'sm', label: 'Kecil' },
  { id: 'md', label: 'Sedang' },
  { id: 'lg', label: 'Besar' },
  { id: 'xl', label: 'Ekstra Besar' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  mode = 'modal',
  config: savedConfig,
  now,
  gregorianLabel,
  activeMediaId = null,
  onUpdate,
  onClose,
  onTriggerSimulation,
  onPlayScheduledMedia,
  onStopScheduledMedia,
}) => {
  const [config, setDraftConfig] = useState<JwsConfig>(savedConfig);
  const [livePreviewMode, setLivePreviewMode] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('display');
  const [selectedImamDay, setSelectedImamDay] = useState<DayOfWeekKey>(
    () => String(new Date().getDay()) as DayOfWeekKey
  );
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [copiedUrlType, setCopiedUrlType] = useState<'display' | 'admin' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [draggedSlideType, setDraggedSlideType] = useState<SlideType | null>(null);
  const [newWallpaperUrl, setNewWallpaperUrl] = useState('');
  const [editingWallpaperIdx, setEditingWallpaperIdx] = useState<number | null>(null);
  const [editWallpaperUrl, setEditWallpaperUrl] = useState('');

  const importInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const replaceWallpaperInputRef = useRef<HTMLInputElement>(null);
  const isPageMode = mode === 'page';

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(config) !== JSON.stringify(savedConfig),
    [config, savedConfig]
  );

  // Sync draft when savedConfig changes externally and user has no local unsaved edits
  useEffect(() => {
    if (!hasUnsavedChanges) {
      setDraftConfig(savedConfig);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedConfig]);

  // Recalculate prayer times offline via `adhan` for the live draft coordinates/method
  const dateKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const { draftPrayers, draftTomorrowPrayers, draftHijriInfo } = useMemo(() => {
    const baseToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const baseTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return {
      draftPrayers: calculatePrayerTimesForDate(baseToday, config),
      draftTomorrowPrayers: calculatePrayerTimesForDate(baseTomorrow, config),
      draftHijriInfo: gregorianToHijri(baseToday, config.hijriOffset),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    dateKey,
    config.lat,
    config.lng,
    config.tz,
    config.calcMethod,
    config.corrections,
    config.hijriOffset,
    config.dhuhaMode,
    config.dhuhaManualTime,
  ]);

  const draftPhaseState = useMemo(
    () => computeActivePhase(now, draftPrayers, draftTomorrowPrayers, config),
    [now, draftPrayers, draftTomorrowPrayers, config]
  );

  const patch = (partial: Partial<JwsConfig>) => {
    setDraftConfig((prev) => ({ ...prev, ...partial }));
  };

  const orderedSlideTypes = useMemo(
    () => normalizeSlideOrder(config.slideOrder),
    [config.slideOrder]
  );

  const toggleSlideTypeEnabled = (type: SlideType, enabled: boolean) => {
    switch (type) {
      case 'quote':
        patch({ showQuotesSlide: enabled });
        break;
      case 'video':
        patch({ showVideosSlide: enabled });
        break;
      case 'imam':
        patch({ imamSchedule: { ...config.imamSchedule, enabled } });
        break;
      case 'finance':
        patch({ finance: { ...config.finance, enabled } });
        break;
      case 'friday':
        patch({ friday: { ...config.friday, enabled } });
        break;
      case 'holidays':
        patch({ showHolidaysSlide: enabled });
        break;
      case 'photo':
        patch({ showPhotoOnlySlide: enabled });
        break;
    }
  };

  const moveSlideOrder = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= orderedSlideTypes.length) return;
    const next = [...orderedSlideTypes];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    patch({ slideOrder: next });
  };

  const reorderSlideTypeTo = (sourceType: SlideType, targetType: SlideType) => {
    if (sourceType === targetType) return;
    const next = [...orderedSlideTypes];
    const fromIdx = next.indexOf(sourceType);
    const toIdx = next.indexOf(targetType);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    patch({ slideOrder: next });
  };

  const moveQuoteItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= config.quotes.length) return;
    const next = [...config.quotes];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    patch({ quotes: next });
  };

  const getSlideTypeBadge = (type: SlideType): string => {
    switch (type) {
      case 'quote': {
        const activeCount = config.quotes.filter(
          (q) => q.enabled !== false && (q.translation.trim() || q.arabic.trim())
        ).length;
        return `${activeCount}/${config.quotes.length} aktif`;
      }
      case 'video': {
        const vids = config.videoSlides || [];
        const activeCount = vids.filter((v) => v.enabled).length;
        return `${activeCount}/${vids.length} aktif`;
      }
      case 'friday':
        return 'Khusus Jumat';
      case 'imam':
        return 'Harian';
      default:
        return 'Otomatis';
    }
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    // Always save immediately to localStorage & cross-tab sync
    onUpdate(config);

    // Also persist to backend/STB server via POST /api/settings
    const apiResult = await postSettingsToApi(config);
    setIsSaving(false);

    if (isPageMode) {
      if (apiResult.ok) {
        setStatusMessage(
          'Pengaturan berhasil disimpan ke server (/api/settings) dan localStorage.'
        );
      } else {
        setStatusMessage(
          'Pengaturan tersimpan di localStorage (server /api/settings belum merespons saat ini).'
        );
      }
    } else {
      onClose();
    }
  };

  const handleDiscardDraft = () => {
    setDraftConfig(savedConfig);
    setStatusMessage('Perubahan belum disimpan dibatalkan.');
  };

  const handleCopyRouteUrl = async (target: 'display' | 'admin') => {
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const fullUrl = target === 'admin' ? `${baseUrl}#/admin` : `${baseUrl}#/`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedUrlType(target);
      window.setTimeout(() => setCopiedUrlType(null), 2000);
    } catch {
      setStatusMessage(`Tautan: ${fullUrl}`);
    }
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3.5 * 1024 * 1024) {
      setStatusMessage('Ukuran file audio maksimal 3,5 MB agar tersimpan di browser.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patch({
          customAudioDataUrl: reader.result,
          customAudioName: file.name,
        });
        setStatusMessage(`Audio "${file.name}" berhasil dimuat.`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      setStatusMessage('Ukuran foto maksimal 2,5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patch({
          wallpapers: [...config.wallpapers, reader.result],
        });
        setStatusMessage('Foto latar berhasil ditambahkan.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAddWallpaperUrl = () => {
    const trimmed = newWallpaperUrl.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('/') && !isSafeHttpUrl(trimmed)) {
      setStatusMessage('Tautan foto harus dimulai dengan https://, http://, atau /.');
      return;
    }
    patch({ wallpapers: [...config.wallpapers, trimmed] });
    setNewWallpaperUrl('');
    setStatusMessage('Foto latar baru dari tautan berhasil ditambahkan.');
  };

  const openWallpaperEditor = (idx: number) => {
    if (editingWallpaperIdx === idx) {
      setEditingWallpaperIdx(null);
      return;
    }
    const current = config.wallpapers[idx] || '';
    setEditingWallpaperIdx(idx);
    setEditWallpaperUrl(current.startsWith('data:') ? '' : current);
  };

  const handleReplaceWallpaperFile = (
    idx: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setStatusMessage('Ukuran gambar terlalu besar (maksimal 3 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const next = [...config.wallpapers];
        next[idx] = reader.result;
        patch({ wallpapers: next });
        setEditingWallpaperIdx(null);
        setStatusMessage(`Foto latar #${idx + 1} berhasil diganti dengan "${file.name}".`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveWallpaperUrl = (idx: number) => {
    const trimmed = editWallpaperUrl.trim();
    if (!trimmed) {
      setStatusMessage('Masukkan tautan foto yang valid terlebih dahulu.');
      return;
    }
    if (!trimmed.startsWith('/') && !isSafeHttpUrl(trimmed)) {
      setStatusMessage('Tautan foto harus dimulai dengan https://, http://, atau /.');
      return;
    }
    const next = [...config.wallpapers];
    next[idx] = trimmed;
    patch({ wallpapers: next });
    setEditingWallpaperIdx(null);
    setStatusMessage(`Sumber foto latar #${idx + 1} berhasil diperbarui.`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pengaturan-jam-sholat-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('File pengaturan berhasil diunduh.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && typeof parsed.mosqueName === 'string' && typeof parsed.lat === 'number') {
          setDraftConfig(normalizeConfig(parsed));
          setStatusMessage('Pengaturan dimuat ke pratinjau. Klik Simpan untuk menerapkan.');
        } else {
          setStatusMessage('Format file pengaturan tidak valid.');
        }
      } catch {
        setStatusMessage('Gagal membaca file JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const tabs: { id: TabId; label: string }[] = [
    { id: 'display', label: 'Tampilan' },
    { id: 'location', label: 'Lokasi & Jadwal' },
    { id: 'adzan', label: 'Adzan & Iqomah' },
    { id: 'content', label: 'Konten & Slide' },
    { id: 'scheduled', label: 'Media Terjadwal' },
    { id: 'backup', label: 'Backup Data' },
  ];

  const handlePlayNowFromSettings = async (item: ScheduledMediaItem) => {
    if (isPageMode) {
      const nextConfig: JwsConfig = {
        ...config,
        remotePlayCommand: {
          id: `cmd-${Date.now()}`,
          action: 'play',
          itemId: item.id,
          requestedAt: Date.now(),
        },
      };
      setDraftConfig(nextConfig);
      onUpdate(nextConfig);
      const apiResult = await postSettingsToApi(nextConfig);
      setStatusMessage(
        apiResult.ok
          ? `Perintah "Putar Sekarang" untuk "${item.title}" terkirim ke layar TV/STB.`
          : `Perintah "Putar Sekarang" untuk "${item.title}" dikirim ke tab Layar Utama.`
      );
      return;
    }

    // In modal mode (directly on TV / display browser), start immediately
    onUpdate(config);
    onPlayScheduledMedia(item);
    onClose();
  };

  const handleStopNowFromSettings = async () => {
    if (isPageMode) {
      const stopCmd = {
        id: `cmd-${Date.now()}`,
        action: 'stop' as const,
        requestedAt: Date.now(),
      };
      // Kirim perintah stop tanpa menimpa perubahan draft lain yang belum disimpan
      const nextSavedConfig: JwsConfig = {
        ...savedConfig,
        remotePlayCommand: stopCmd,
      };
      setDraftConfig((prev) => ({ ...prev, remotePlayCommand: stopCmd }));
      onUpdate(nextSavedConfig);
      const apiResult = await postSettingsToApi(nextSavedConfig);
      setStatusMessage(
        apiResult.ok
          ? 'Perintah "Berhenti Putar Media" telah dikirim ke layar TV/STB.'
          : 'Perintah "Berhenti Putar Media" telah dikirim ke tab Layar Utama.'
      );
      return;
    }

    onStopScheduledMedia();
  };

  const settingsPanelContent = (
    <>
      {!isPageMode && (
        <>
          {/* Top Modal Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-emerald-900/60 bg-[#08120F]">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-white truncate">
                Pengaturan Jam Sholat
              </h2>
              <p
                className={`text-xs truncate mt-0.5 ${hasUnsavedChanges ? 'text-amber-300' : 'text-emerald-200/70'
                  }`}
              >
                {hasUnsavedChanges
                  ? 'Ada perubahan belum disimpan — lihat efeknya di pratinjau'
                  : 'Sesuaikan tampilan, tema warna, dan jadwal sholat'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLivePreviewMode((prev) => !prev)}
                aria-pressed={livePreviewMode}
                title={livePreviewMode ? 'Matikan mode Live Preview' : 'Aktifkan mode Live Preview'}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${livePreviewMode
                  ? 'bg-emerald-900/70 border-emerald-500/60 text-emerald-100 hover:bg-emerald-800/80'
                  : 'bg-white/5 border-white/15 text-stone-300 hover:bg-white/10 hover:text-white'
                  }`}
              >
                {livePreviewMode ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                Live Preview
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-stone-200 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {isSaving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>

          {/* Navigation Tabs (Modal Mode) */}
          <div className="flex items-center gap-1 px-6 py-2.5 border-b border-emerald-900/50 bg-[#091411] overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setStatusMessage('');
                }}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${activeTab === t.id
                  ? 'bg-emerald-800/80 text-white'
                  : 'text-stone-400 hover:text-stone-100 hover:bg-white/5'
                  }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Unsaved Draft Bar (Page Mode) */}
      {isPageMode && hasUnsavedChanges && (
        <div className="px-5 sm:px-6 py-2.5 bg-amber-950/60 border-b border-amber-700/50 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
          <span>Ada perubahan belum disimpan — lihat pratinjau di samping lalu klik Simpan.</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-stone-100 font-medium cursor-pointer"
            >
              Batalkan
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-medium cursor-pointer"
            >
              {isSaving ? 'Menyimpan...' : 'Simpan Sekarang'}
            </button>
          </div>
        </div>
      )}

      {/* Status Toast Strip */}
      {statusMessage && (
        <div className="px-6 py-2.5 bg-emerald-950/90 border-b border-emerald-800/70 flex items-center justify-between text-xs text-emerald-200">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-300 hover:text-white cursor-pointer"
            aria-label="Tutup pesan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto jws-scroll p-5 sm:p-6 space-y-8">
        {/* TAB 1: TAMPILAN & IDENTITAS */}
        {activeTab === 'display' && (
          <>
            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">Identitas Masjid / Pribadi</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-stone-300">
                    Nama Masjid / Mushola / Rumah
                  </span>
                  <input
                    type="text"
                    value={config.mosqueName}
                    onChange={(e) => patch({ mosqueName: e.target.value })}
                    placeholder="Contoh: Masjid Al-Ikhlas atau Mushola Rumah"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-stone-300">Alamat / Keterangan</span>
                  <input
                    type="text"
                    value={config.mosqueAddress}
                    onChange={(e) => patch({ mosqueAddress: e.target.value })}
                    placeholder="Contoh: Jl. Merdeka No. 12, Jakarta"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-amber-300">Tata Letak Layar (Layout)</h3>
                <p className="text-xs text-stone-400 mt-1">
                  Pilih 6 gaya tata letak layar TV masjid — posisi jadwal sholat, jumbotron, dan fokus jam langsung terlihat di Live Preview.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {LAYOUT_PRESETS.map((preset) => {
                  const selected = config.layout === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => patch({ layout: preset.id })}
                      className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-3 ${selected
                        ? 'bg-emerald-900/40 border-amber-400/80'
                        : 'bg-[#07110E] border-emerald-900/60 hover:border-emerald-700'
                        }`}
                    >
                      {/* Miniature Wireframe Diagram */}
                      <div
                        aria-hidden="true"
                        className={`w-14 h-10 rounded border shrink-0 p-0.5 flex flex-col gap-0.5 overflow-hidden ${selected
                          ? 'border-amber-400/70 bg-[#071411]'
                          : 'border-emerald-800/70 bg-black/50'
                          }`}
                      >
                        <div className="h-1.5 rounded-[1px] bg-emerald-500/45 shrink-0" />
                        {preset.id === 'classic' && (
                          <>
                            <div className="flex-1 rounded-[1px] bg-white/15" />
                            <div className="h-2 rounded-[1px] bg-amber-400/70 shrink-0" />
                          </>
                        )}
                        {preset.id === 'sidebar' && (
                          <div className="flex-1 flex gap-0.5 min-h-0">
                            <div className="w-4 rounded-[1px] bg-amber-400/70 shrink-0" />
                            <div className="flex-1 rounded-[1px] bg-white/15" />
                          </div>
                        )}
                        {preset.id === 'sidebar-right' && (
                          <div className="flex-1 flex gap-0.5 min-h-0">
                            <div className="flex-1 rounded-[1px] bg-white/15" />
                            <div className="w-4 rounded-[1px] bg-amber-400/70 shrink-0" />
                          </div>
                        )}
                        {preset.id === 'top-strip' && (
                          <>
                            <div className="h-2 rounded-[1px] bg-amber-400/70 shrink-0" />
                            <div className="flex-1 rounded-[1px] bg-white/15" />
                          </>
                        )}
                        {preset.id === 'floating-glass' && (
                          <div className="relative flex-1 rounded-[1px] bg-white/20 overflow-hidden">
                            <div className="absolute inset-x-0.5 bottom-0.5 h-2 rounded-[1px] bg-amber-400/80" />
                          </div>
                        )}
                        {preset.id === 'clock-focus' && (
                          <>
                            <div className="flex-1 flex gap-0.5 min-h-0">
                              <div className="w-5 rounded-[1px] bg-emerald-400/60 shrink-0" />
                              <div className="flex-1 rounded-[1px] bg-white/15" />
                            </div>
                            <div className="h-1.5 rounded-[1px] bg-amber-400/70 shrink-0" />
                          </>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white leading-snug">
                          {preset.name}
                        </p>
                        <p className="text-xs text-stone-400 mt-1 leading-relaxed">
                          {preset.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-amber-300">Tema & Warna</h3>
                <p className="text-xs text-stone-400 mt-1">
                  Atur Dark Mode / White Mode / Auto Mode, pilih dari {Object.keys(THEMES).length} tema (termasuk Glass & Transparan), atur opasiti, dan warna aksen — efeknya langsung terlihat di Live Preview.
                </p>
              </div>

              {/* Mode Warna: Dark Mode | White Mode | Auto Mode */}
              <div className="p-3.5 rounded-xl bg-[#07110E] border border-emerald-900/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-200">
                    Mode Tampilan (Dark / White / Auto)
                  </span>
                  {config.colorMode === 'auto' && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-900/70 text-emerald-200">
                      Saat ini:{' '}
                      {isDaytimeForAutoMode(now, draftPrayers)
                        ? 'Siang → White Mode'
                        : 'Malam → Dark Mode'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'dark' as ColorMode,
                        label: 'Dark Mode',
                        sub: 'Gelap nyaman malam',
                        Icon: Moon,
                      },
                      {
                        id: 'light' as ColorMode,
                        label: 'White Mode',
                        sub: 'Terang jelas siang',
                        Icon: Sun,
                      },
                      {
                        id: 'auto' as ColorMode,
                        label: 'Auto Mode',
                        sub: 'Siang terang, malam gelap',
                        Icon: SunMoon,
                      },
                    ] as const
                  ).map(({ id, label, sub, Icon }) => {
                    const active = (config.colorMode || 'dark') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => patch({ colorMode: id })}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-900/45 border-amber-400/80 text-white'
                            : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-emerald-700 hover:text-white'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-amber-300' : 'text-stone-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{label}</p>
                          <p className="text-[10px] text-stone-400 truncate">{sub}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(Object.keys(THEMES) as ThemeId[]).map((tId) => {
                  const t = THEMES[tId];
                  const selected = config.theme === tId;
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => {
                        const nextPatch: Partial<JwsConfig> = { theme: tId };
                        if (config.colorMode !== 'auto') {
                          nextPatch.colorMode = t.isLight ? 'light' : 'dark';
                        }
                        patch(nextPatch);
                      }}
                      className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${selected
                        ? 'bg-emerald-900/40 border-amber-400/80'
                        : 'bg-[#07110E] border-emerald-900/60 hover:border-emerald-700'
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`relative w-5 h-5 rounded-sm border border-white/25 shrink-0 overflow-hidden ${t.swatchBg}`}
                          >
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-tl-sm ${t.swatchAccent}`}
                            />
                          </span>
                          <p className="text-sm font-semibold text-white truncate">{t.name}</p>
                        </div>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                            t.glassKind === 'transparent'
                              ? 'bg-amber-400/20 text-amber-200 border border-amber-300/30'
                              : t.isGlass
                                ? 'bg-sky-400/20 text-sky-200 border border-sky-300/30'
                                : t.isLight
                                  ? 'bg-stone-200/15 text-stone-200'
                                  : 'bg-emerald-950/90 text-emerald-300/80'
                          }`}
                        >
                          {t.glassKind === 'transparent'
                            ? 'Transparan'
                            : t.isGlass
                              ? t.isLight
                                ? 'Glass Terang'
                                : 'Glass'
                              : t.isLight
                                ? 'Terang'
                                : 'Gelap'}
                        </span>
                      </div>
                      <p className="text-xs text-stone-400 leading-relaxed">{t.description}</p>
                    </button>
                  );
                })}
              </div>

              {/* Opacity Slider for Glass & Transparent Themes */}
              <div
                className={`p-4 rounded-xl border space-y-2.5 transition-opacity ${
                  THEMES[config.theme]?.isGlass
                    ? 'bg-[#07110E] border-sky-700/60'
                    : 'bg-[#07110E]/60 border-emerald-900/40 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-stone-200">
                      Opasiti Kaca / Transparansi ({config.glassOpacity ?? 40}%)
                    </p>
                    <p className="text-[11px] text-stone-400">
                      {THEMES[config.theme]?.isGlass
                        ? 'Geser untuk mengatur tingkat kebeningan panel header, kartu jadwal sholat, dan running text.'
                        : 'Pilih salah satu tema Glass Gelap, Glass Terang, Transparan Glass, atau Transparan untuk melihat efek opasiti.'}
                    </p>
                  </div>
                  <span className="tabular-clock text-xs font-bold px-2 py-1 rounded bg-white/10 text-amber-300">
                    {config.glassOpacity ?? 40}%
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={config.glassOpacity ?? 40}
                  onChange={(e) => patch({ glassOpacity: Number(e.target.value) })}
                  aria-label="Opasiti kaca dan transparansi"
                  className="w-full accent-amber-400 cursor-pointer"
                />

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { label: '0% Bening', val: 0 },
                    { label: '25% Tipis', val: 25 },
                    { label: '40% Standar', val: 40 },
                    { label: '65% Sedang', val: 65 },
                    { label: '85% Pekat', val: 85 },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => patch({ glassOpacity: opt.val })}
                      className={`px-2.5 py-1 rounded border transition-colors cursor-pointer ${
                        (config.glassOpacity ?? 40) === opt.val
                          ? 'bg-emerald-800 border-amber-400/80 text-white font-semibold'
                          : 'bg-white/5 border-white/10 text-stone-300 hover:bg-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-stone-300">
                  Warna Aksen (Jam Utama, Hitung Mundur & Jadwal Aktif)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = (config.accentColor || 'default') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => patch({ accentColor: preset.id as AccentColorId })}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${active
                          ? 'bg-emerald-900/45 border-amber-400/80 text-white'
                          : 'bg-[#07110E] border-emerald-900/60 text-stone-300 hover:border-emerald-700 hover:text-white'
                          }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-sm border border-white/25 shrink-0 ${preset.swatchClass}`}
                        />
                        <span className="text-xs font-medium truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-amber-300">Ukuran Tampilan</h3>
                <p className="text-xs text-stone-400 mt-1">
                  Atur proporsi ukuran huruf sesuai jarak pandang layar TV atau monitor masjid.
                </p>
              </div>
              <div className="space-y-3">
                {[
                  {
                    title: 'Header & Jam Utama',
                    description: 'Ukuran jam digital utama, nama masjid, tanggal, dan hitung mundur.',
                    value: config.headerSize,
                    onSelect: (size: DisplaySizeOption) =>
                      patch({
                        headerSize: size,
                        clockScale: size === 'lg' || size === 'xl' ? 'large' : 'normal',
                      }),
                  },
                  {
                    title: 'Jam Jadwal Sholat',
                    description: 'Ukuran nama dan jam waktu sholat pada strip bawah maupun sidebar.',
                    value: config.prayerTimeSize,
                    onSelect: (size: DisplaySizeOption) => patch({ prayerTimeSize: size }),
                  },
                  {
                    title: 'Teks Berjalan (Running Text)',
                    description: 'Tinggi bilah bawah dan ukuran teks informasi berjalan.',
                    value: config.runningTextSize,
                    onSelect: (size: DisplaySizeOption) => patch({ runningTextSize: size }),
                  },
                ].map((control) => (
                  <div
                    key={control.title}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-[#07110E] border border-emerald-900/50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">{control.title}</p>
                      <p className="text-xs text-stone-400 mt-0.5">{control.description}</p>
                    </div>
                    <div
                      className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#050C0A] border border-emerald-900/60 shrink-0"
                      role="group"
                      aria-label={`Ukuran ${control.title}`}
                    >
                      {DISPLAY_SIZE_OPTIONS.map((opt) => {
                        const active = control.value === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => control.onSelect(opt.id)}
                            className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${active
                              ? 'bg-emerald-700 text-white shadow-sm'
                              : 'text-stone-400 hover:text-stone-100 hover:bg-white/5'
                              }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-300">Opsi Tampilan Waktu</h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Pilih jam utama dan waktu sholat mana saja yang ingin ditampilkan pada layar TV.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        showImsak: true,
                        showDhuha: true,
                        visiblePrayers: {
                          imsak: true,
                          subuh: true,
                          syuruq: true,
                          dhuha: true,
                          dzuhur: true,
                          ashar: true,
                          maghrib: true,
                          isya: true,
                        },
                      })
                    }
                    className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-emerald-300 cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        showImsak: false,
                        showDhuha: false,
                        visiblePrayers: {
                          imsak: false,
                          subuh: true,
                          syuruq: false,
                          dhuha: false,
                          dzuhur: true,
                          ashar: true,
                          maghrib: true,
                          isya: true,
                        },
                      })
                    }
                    className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-stone-300 cursor-pointer"
                  >
                    Hanya 5 Waktu Fardhu
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer">
                <span className="text-sm text-stone-200">Tampilkan Detik pada Jam Utama</span>
                <input
                  type="checkbox"
                  checked={config.showSeconds}
                  onChange={(e) => patch({ showSeconds: e.target.checked })}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              </label>

              {/* Widget Cuaca (Weather) & Menu Admin Bar */}
              <div className="grid grid-cols-1 gap-3">
                <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer">
                  <div>
                    <span className="text-sm font-medium text-stone-200 block">
                      Tampilkan Widget Cuaca (Weather)
                    </span>
                    <span className="text-xs text-stone-400">
                      Aktifkan atau nonaktifkan kotak suhu & kondisi cuaca di pojok kiri atas jumbotron.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.showWeatherWidget}
                    onChange={(e) => patch({ showWeatherWidget: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                  />
                </label>

                <div className="p-4 rounded-lg bg-[#07110E] border border-emerald-900/50 space-y-2.5">
                  <div>
                    <p className="text-sm font-medium text-stone-200">
                      Tampilan Menu Admin Bar (Pojok Kanan Atas Layar TV)
                    </p>
                    <p className="text-xs text-stone-400 mt-0.5">
                      Atur apakah bar menu (Suara, Live, Jadwal Bulanan, Pengaturan, Admin, Layar Penuh) selalu tampil, otomatis tersembunyi (auto-hide), atau disembunyikan penuh.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'auto-hide' as AdminBarMode,
                          label: 'Auto Hide',
                          desc: 'Muncul saat disentuh/gerak mouse, hilang 6 dtk',
                        },
                        {
                          id: 'always' as AdminBarMode,
                          label: 'Selalu Tampil',
                          desc: 'Bar menu selalu terlihat di pojok kanan atas',
                        },
                        {
                          id: 'hidden' as AdminBarMode,
                          label: 'Sembunyikan (Kiosk)',
                          desc: 'Layar bersih total (buka via #/admin atau tombol S)',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = (config.adminBarMode || 'auto-hide') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patch({ adminBarMode: opt.id })}
                          className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-900/45 border-amber-400/80 text-white'
                              : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-emerald-700 hover:text-white'
                          }`}
                        >
                          <p className="text-xs font-semibold text-white">{opt.label}</p>
                          <p className="text-[11px] text-stone-400 mt-0.5 leading-snug">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-stone-300">
                  Waktu Sholat yang Ditampilkan ({PRAYER_LABELS.filter((p) => config.visiblePrayers?.[p.key] !== false).length}/{PRAYER_LABELS.length})
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PRAYER_LABELS.map((item) => {
                    const checked = config.visiblePrayers?.[item.key] !== false;
                    return (
                      <label
                        key={item.key}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors ${checked
                          ? 'bg-[#07110E] border-emerald-800/70 text-stone-100'
                          : 'bg-[#07110E]/50 border-white/5 text-stone-400'
                          }`}
                      >
                        <span className="text-xs sm:text-sm font-medium">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextVal = e.target.checked;
                            const nextMap = {
                              ...(config.visiblePrayers || DEFAULT_CONFIG.visiblePrayers),
                              [item.key]: nextVal,
                            };
                            patch({
                              visiblePrayers: nextMap,
                              ...(item.key === 'imsak' ? { showImsak: nextVal } : {}),
                              ...(item.key === 'dhuha' ? { showDhuha: nextVal } : {}),
                            });
                          }}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        )}

        {/* TAB 2: LOKASI & JADWAL */}
        {activeTab === 'location' && (
          <>
            <LocationSelector config={config} onPatch={patch} />

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">
                Metode Perhitungan & Kalender Hijriah
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs text-stone-300">Standar Hisab Jadwal Sholat</span>
                  <select
                    value={config.calcMethod}
                    onChange={(e) => patch({ calcMethod: e.target.value as CalcMethodId })}
                    className="w-full px-3 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white"
                  >
                    {(Object.keys(CALC_METHODS) as CalcMethodId[]).map((mKey) => (
                      <option key={mKey} value={mKey}>
                        {CALC_METHODS[mKey].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-stone-300">Koreksi Tanggal Hijriah (Hari)</span>
                  <select
                    value={config.hijriOffset}
                    onChange={(e) => patch({ hijriOffset: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white"
                  >
                    <option value={-2}>-2 Hari</option>
                    <option value={-1}>-1 Hari</option>
                    <option value={0}>0 (Standar)</option>
                    <option value={1}>+1 Hari</option>
                    <option value={2}>+2 Hari</option>
                  </select>
                </label>
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            {/* Pengaturan Waktu Sholat Dhuha: Otomatis vs Manual (Jam & Menit) */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-300">
                    Waktu Sholat Dhuha (Otomatis / Manual)
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Pilih mengikuti jadwal astronomis (Syuruq + 20 menit) atau tentukan jam dan menit khusus secara manual.
                  </p>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-md bg-emerald-950/80 border border-emerald-800/60 text-emerald-200 tabular-clock font-semibold">
                  Dhuha Hari Ini: {draftPrayers.find((p) => p.key === 'dhuha')?.formatted || '--:--'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => patch({ dhuhaMode: 'auto' })}
                  className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${(config.dhuhaMode || 'auto') === 'auto'
                    ? 'bg-emerald-900/40 border-amber-400/80'
                    : 'bg-[#07110E] border-emerald-900/60 hover:border-emerald-700'
                    }`}
                >
                  <p className="text-sm font-semibold text-white">Sesuai Jadwal (Otomatis)</p>
                  <p className="text-xs text-stone-400 mt-1">
                    Dihitung otomatis 20 menit setelah Syuruq ditambah koreksi menit ihtiyat.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => patch({ dhuhaMode: 'manual' })}
                  className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${config.dhuhaMode === 'manual'
                    ? 'bg-emerald-900/40 border-amber-400/80'
                    : 'bg-[#07110E] border-emerald-900/60 hover:border-emerald-700'
                    }`}
                >
                  <p className="text-sm font-semibold text-white">Waktu Manual (Jam & Menit)</p>
                  <p className="text-xs text-stone-400 mt-1">
                    Tetapkan jam dan menit tetap untuk pelaksanaan sholat Dhuha berjamaah (misal 07:00).
                  </p>
                </button>
              </div>

              {config.dhuhaMode === 'manual' && (() => {
                const [rawH = '07', rawM = '00'] = (config.dhuhaManualTime || '07:00').split(':');
                const dhuhaHour = Math.max(0, Math.min(23, Number(rawH) || 0));
                const dhuhaMinute = Math.max(0, Math.min(59, Number(rawM) || 0));
                const updateManualDhuha = (nextH: number, nextM: number) => {
                  const hh = String(Math.max(0, Math.min(23, nextH))).padStart(2, '0');
                  const mm = String(Math.max(0, Math.min(59, nextM))).padStart(2, '0');
                  patch({ dhuhaManualTime: `${hh}:${mm}` });
                };
                return (
                  <div className="p-4 rounded-xl bg-[#07110E] border border-emerald-900/60 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                      <label className="block space-y-1">
                        <span className="text-xs text-stone-300">Jam (00–23)</span>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={dhuhaHour}
                          onChange={(e) =>
                            updateManualDhuha(Number(e.target.value) || 0, dhuhaMinute)
                          }
                          className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm tabular-clock text-white text-center focus:outline-none focus:border-amber-400"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-stone-300">Menit (00–59)</span>
                        <input
                          type="number"
                          min={0}
                          max={59}
                          value={dhuhaMinute}
                          onChange={(e) =>
                            updateManualDhuha(dhuhaHour, Number(e.target.value) || 0)
                          }
                          className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm tabular-clock text-white text-center focus:outline-none focus:border-amber-400"
                        />
                      </label>
                      <label className="block space-y-1 col-span-2">
                        <span className="text-xs text-stone-300">Atau Pilih Langsung (HH:MM)</span>
                        <input
                          type="time"
                          value={config.dhuhaManualTime || '07:00'}
                          onChange={(e) => {
                            if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(e.target.value)) {
                              patch({ dhuhaManualTime: e.target.value });
                            }
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm tabular-clock text-white focus:outline-none focus:border-amber-400"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-stone-400 mr-1">Pilihan cepat:</span>
                      {['06:30', '07:00', '07:15', '07:30', '08:00'].map((presetTime) => (
                        <button
                          key={presetTime}
                          type="button"
                          onClick={() => patch({ dhuhaManualTime: presetTime })}
                          className={`px-2.5 py-1 rounded-md border tabular-clock transition-colors cursor-pointer ${config.dhuhaManualTime === presetTime
                            ? 'bg-emerald-800 border-amber-400/80 text-white font-semibold'
                            : 'bg-white/5 border-white/10 text-stone-300 hover:bg-white/10'
                            }`}
                        >
                          {presetTime}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-amber-300">
                    Koreksi Manual / Ihtiyat (Menit)
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Tambahkan atau kurangi menit jika diperlukan penyesuaian dengan jadwal setempat
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => patch({ corrections: { ...DEFAULT_CONFIG.corrections } })}
                  className="text-xs text-emerald-300 hover:text-white cursor-pointer"
                >
                  Reset ke 0
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {PRAYER_LABELS.map((item) => {
                  const isManualDhuha = item.key === 'dhuha' && config.dhuhaMode === 'manual';
                  return (
                    <label
                      key={item.key}
                      className={`block p-3 rounded-lg bg-[#07110E] border border-emerald-900/50 space-y-1.5 ${isManualDhuha ? 'opacity-55' : ''
                        }`}
                    >
                      <span className="text-xs font-medium text-stone-300 flex items-center justify-between gap-1">
                        <span>{item.label}</span>
                        {isManualDhuha && (
                          <span className="text-[10px] text-amber-300">Manual</span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={-15}
                          max={15}
                          disabled={isManualDhuha}
                          value={config.corrections[item.key]}
                          onChange={(e) =>
                            patch({
                              corrections: {
                                ...config.corrections,
                                [item.key]: Math.max(-15, Math.min(15, Number(e.target.value) || 0)),
                              },
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-sm tabular-clock text-white text-center disabled:cursor-not-allowed"
                        />
                        <span className="text-xs text-stone-500">mnt</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* TAB 3: ADZAN & IQOMAH */}
        {activeTab === 'adzan' && (
          <>
            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">
                Simulasi Langsung (Tes Tampilan & Alarm)
              </h3>
              <p className="text-xs text-stone-400">
                Uji tampilan layar penuh Adzan, Hitung Mundur Iqomah, dan Mode Sholat secara instan tanpa menunggu waktu sholat.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onTriggerSimulation('adzan');
                    onClose();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-xs font-medium text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Tes Layar Adzan (15 dtk)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTriggerSimulation('iqomah');
                    onClose();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-medium text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Tes Hitung Mundur Iqomah (15 dtk)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTriggerSimulation('sholat');
                    onClose();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-white border border-white/10 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Tes Layar Sedang Sholat
                </button>
                <button
                  type="button"
                  onClick={() => soundEngine.playAdzanAlert(config.customAudioDataUrl)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#07110E] hover:bg-white/10 text-xs font-medium text-stone-200 border border-emerald-900/70 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Tes Suara Alarm
                </button>
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">
                Jeda Hitung Mundur Iqomah per Waktu Sholat
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {FIVE_PRAYERS.map((p) => (
                  <label
                    key={p.key}
                    className="block p-3 rounded-lg bg-[#07110E] border border-emerald-900/50 space-y-1.5"
                  >
                    <span className="text-xs font-medium text-stone-300">{p.label}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={45}
                        value={config.iqomahMinutes[p.key]}
                        onChange={(e) =>
                          patch({
                            iqomahMinutes: {
                              ...config.iqomahMinutes,
                              [p.key]: Math.max(1, Math.min(45, Number(e.target.value) || 1)),
                            },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-sm tabular-clock text-white text-center"
                      />
                      <span className="text-xs text-stone-500">mnt</span>
                    </div>
                  </label>
                ))}
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">
                Durasi Fase Otomatis & Audio
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs text-stone-300">Durasi Layar Adzan (menit)</span>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={config.adzanDurationMinutes}
                    onChange={(e) =>
                      patch({
                        adzanDurationMinutes: Math.max(1, Math.min(15, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm tabular-clock text-white"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-stone-300">Durasi Layar Sholat (menit)</span>
                  <input
                    type="number"
                    min={1}
                    max={45}
                    value={config.sholatDurationMinutes}
                    onChange={(e) =>
                      patch({
                        sholatDurationMinutes: Math.max(1, Math.min(45, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm tabular-clock text-white"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-stone-300">Durasi Khutbah Jumat (menit)</span>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={config.khutbahDurationMinutes}
                    onChange={(e) =>
                      patch({
                        khutbahDurationMinutes: Math.max(5, Math.min(90, Number(e.target.value) || 5)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm tabular-clock text-white"
                  />
                </label>
              </div>

              <div className="p-4 rounded-lg bg-[#07110E] border border-emerald-900/50 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-white">Aktifkan Suara Alarm Adzan & Iqomah</p>
                    <p className="text-xs text-stone-400">
                      Membunyikan nada bel harmonis saat adzan tiba dan hitung mundur 5 detik terakhir iqomah
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.soundEnabled}
                    onChange={(e) => patch({ soundEnabled: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer"
                  />
                </label>

                <div className="pt-3 border-t border-emerald-900/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-stone-400">
                    Audio Adzan:{' '}
                    <span className="text-stone-200 font-medium">
                      {config.customAudioName || 'Bel Harmonis Bawaan'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Unggah MP3 Sendiri
                    </button>
                    {config.customAudioDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.stopCustomAudio();
                          patch({ customAudioDataUrl: null, customAudioName: null });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-xs text-rose-200 cursor-pointer"
                      >
                        Hapus Audio
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* TAB 4: KONTEN, RUNNING TEXT & SLIDE */}
        {activeTab === 'content' && (
          <>
            {/* Running Text */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-amber-300">
                  Teks Berjalan (Running Text)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      runningTexts: [...config.runningTexts, 'Pengumuman baru masjid...'],
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-xs font-medium text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Teks
                </button>
              </div>

              <div className="space-y-2.5">
                {config.runningTexts.map((txt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={txt}
                      onChange={(e) => {
                        const next = [...config.runningTexts];
                        next[idx] = e.target.value;
                        patch({ runningTexts: next });
                      }}
                      className="flex-1 px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = config.runningTexts.filter((_, i) => i !== idx);
                        patch({ runningTexts: next });
                      }}
                      aria-label="Hapus teks berjalan"
                      className="p-2 rounded-lg bg-rose-950/50 hover:bg-rose-900/70 text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <label className="block space-y-1.5 max-w-sm">
                <div className="flex items-center justify-between text-xs text-stone-300">
                  <span>Kecepatan Teks Berjalan</span>
                  <span className="tabular-clock text-amber-300">
                    {config.runningTextSpeed} detik / putaran
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={80}
                  value={config.runningTextSpeed}
                  onChange={(e) => patch({ runningTextSpeed: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </label>
            </section>

            <hr className="border-emerald-900/40" />

            {/* Slide timing & Wallpapers & YouTube */}
            <section className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">
                Jumbotron, Durasi Slide, Wallpaper & Siaran Langsung
              </h3>

              {/* Mode Durasi Slide: Sama Seluruhnya vs Per Slide */}
              <div className="p-4 rounded-xl bg-[#07110E] border border-emerald-900/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-white">
                      Pengaturan Durasi Tampil Slide
                    </p>
                    <p className="text-[11px] text-stone-400 mt-0.5">
                      Gunakan durasi yang sama untuk seluruh slide atau atur durasi berbeda pada masing-masing slide.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1714] border border-emerald-900/60">
                    <button
                      type="button"
                      onClick={() => patch({ slideDurationMode: 'uniform' })}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        (config.slideDurationMode || 'uniform') === 'uniform'
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      Sama Seluruhnya
                    </button>
                    <button
                      type="button"
                      onClick={() => patch({ slideDurationMode: 'per-slide' })}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        config.slideDurationMode === 'per-slide'
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      Atur Per Slide
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-3">
                  <label className="block space-y-1 w-full sm:w-56">
                    <span className="text-xs text-stone-300">
                      {(config.slideDurationMode || 'uniform') === 'uniform'
                        ? 'Durasi Semua Slide (detik)'
                        : 'Durasi Bawaan / Fallback (detik)'}
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={config.slideDurationSeconds}
                      onChange={(e) =>
                        patch({
                          slideDurationSeconds: Math.max(
                            5,
                            Math.min(300, Number(e.target.value) || 10)
                          ),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm tabular-clock text-white"
                    />
                  </label>

                  {config.slideDurationMode === 'per-slide' && (
                    <button
                      type="button"
                      onClick={() => {
                        const sec = Math.max(5, Math.min(300, config.slideDurationSeconds || 14));
                        patch({
                          slideDurations: {
                            quote: sec,
                            video: sec,
                            imam: sec,
                            finance: sec,
                            friday: sec,
                            holidays: sec,
                            photo: sec,
                          },
                        });
                        setStatusMessage(`Durasi seluruh jenis slide disamakan ke ${sec} detik.`);
                      }}
                      className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-emerald-300 cursor-pointer whitespace-nowrap"
                    >
                      Samakan Semua ke {config.slideDurationSeconds} dtk
                    </button>
                  )}
                </div>

                {config.slideDurationMode === 'per-slide' && (
                  <p className="text-[11px] text-amber-300/90">
                    Mode Per Slide aktif — atur detik masing-masing slide langsung pada daftar <strong>Urutan Slide Fleksibel</strong> atau pada masing-masing <strong>Slide Kutipan / Video</strong> di bawah.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer">
                  <span className="text-xs text-stone-200">Widget Cuaca Lokal</span>
                  <input
                    type="checkbox"
                    checked={config.showWeatherWidget}
                    onChange={(e) => patch({ showWeatherWidget: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer">
                  <span className="text-xs text-stone-200">Slide Hari Besar Islam</span>
                  <input
                    type="checkbox"
                    checked={config.showHolidaysSlide}
                    onChange={(e) => patch({ showHolidaysSlide: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer">
                  <span className="text-xs text-stone-200">Slide Foto Tenang</span>
                  <input
                    type="checkbox"
                    checked={config.showPhotoOnlySlide}
                    onChange={(e) => patch({ showPhotoOnlySlide: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                </label>
              </div>

              {/* Wallpapers gallery (Upload, Add URL, Edit/Replace Source) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-300">
                    Galeri Foto Latar ({config.wallpapers.length} foto)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <input
                      ref={replaceWallpaperInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        if (editingWallpaperIdx !== null) {
                          handleReplaceWallpaperFile(editingWallpaperIdx, e);
                        }
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Tambah Foto Sendiri
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        patch({ wallpapers: DEFAULT_WALLPAPERS });
                        setEditingWallpaperIdx(null);
                      }}
                      className="text-xs text-emerald-300 hover:text-white cursor-pointer"
                    >
                      Foto Bawaan
                    </button>
                  </div>
                </div>

                {/* Add Wallpaper via URL */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="url"
                      value={newWallpaperUrl}
                      onChange={(e) => setNewWallpaperUrl(e.target.value)}
                      placeholder="Atau tambah foto latar via link URL (https://...)"
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#07110E] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddWallpaperUrl}
                    className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Link Foto
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {config.wallpapers.map((wp, idx) => (
                    <div
                      key={idx}
                      className={`relative aspect-video rounded-lg overflow-hidden border bg-black ${
                        editingWallpaperIdx === idx
                          ? 'border-amber-400 ring-1 ring-amber-400/60'
                          : 'border-white/10'
                      }`}
                    >
                      <img
                        src={wp}
                        alt={`Wallpaper ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-stone-200">
                        #{idx + 1}
                      </span>
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openWallpaperEditor(idx)}
                          aria-label={`Ubah sumber foto latar #${idx + 1}`}
                          title="Ubah sumber / ganti foto"
                          className={`p-1 rounded text-white cursor-pointer ${
                            editingWallpaperIdx === idx
                              ? 'bg-emerald-600'
                              : 'bg-black/75 hover:bg-emerald-700'
                          }`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {config.wallpapers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              patch({
                                wallpapers: config.wallpapers.filter((_, i) => i !== idx),
                              });
                              if (editingWallpaperIdx === idx) setEditingWallpaperIdx(null);
                            }}
                            aria-label="Hapus foto latar"
                            className="p-1 rounded bg-black/75 hover:bg-rose-700 text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Inline Wallpaper Source Editor */}
                {editingWallpaperIdx !== null && config.wallpapers[editingWallpaperIdx] && (
                  <div className="p-3.5 rounded-lg bg-[#07110E] border border-emerald-700/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-300">
                        Edit Sumber Foto Latar #{editingWallpaperIdx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingWallpaperIdx(null)}
                        aria-label="Tutup editor foto"
                        className="p-1 rounded bg-white/5 hover:bg-white/15 text-stone-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-stone-300 truncate max-w-md">
                        Saat ini:{' '}
                        {config.wallpapers[editingWallpaperIdx].startsWith('data:')
                          ? 'Gambar lokal (tersimpan di browser)'
                          : config.wallpapers[editingWallpaperIdx]}
                      </span>
                      <button
                        type="button"
                        onClick={() => replaceWallpaperInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Ganti File Foto
                      </button>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={editWallpaperUrl}
                        onChange={(e) => setEditWallpaperUrl(e.target.value)}
                        placeholder="Atau masukkan link URL gambar baru (https://...)"
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveWallpaperUrl(editingWallpaperIdx)}
                        className="flex items-center justify-center gap-1 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Simpan Link Foto
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Slide Video (MP4 / WebM / YouTube) */}
              <VideoSlideManager
                videoSlides={config.videoSlides || []}
                onChange={(next) => patch({ videoSlides: next })}
                onNotice={setStatusMessage}
              />

              {/* Mode Siaran Langsung Penuh (Tombol Aktifkan / Nonaktifkan + URL) */}
              <div
                className={`p-4 rounded-xl border space-y-3 transition-colors ${config.youtubeLiveEnabled
                  ? 'bg-rose-950/30 border-rose-500/60'
                  : 'bg-[#07110E] border-emerald-900/70'
                  }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Radio
                      className={`w-4 h-4 mt-0.5 shrink-0 ${config.youtubeLiveEnabled
                        ? 'text-rose-400 animate-pulse'
                        : 'text-stone-400'
                        }`}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-white">
                          Mode Siaran Langsung Penuh (YouTube Live)
                        </p>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${config.youtubeLiveEnabled
                            ? 'bg-rose-600 text-white'
                            : 'bg-white/10 text-stone-300'
                            }`}
                        >
                          {config.youtubeLiveEnabled ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-400 mt-0.5 leading-relaxed">
                        Aktifkan untuk menampilkan siaran langsung penuh menggantikan slideshow tanpa perlu menghapus tautan saat dimatikan.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      patch({ youtubeLiveEnabled: !config.youtubeLiveEnabled })
                    }
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${config.youtubeLiveEnabled
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-emerald-700 hover:bg-emerald-600 text-white'
                      }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    {config.youtubeLiveEnabled
                      ? 'Nonaktifkan Siaran Langsung'
                      : 'Aktifkan Siaran Langsung Penuh'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <label className="block space-y-1 sm:col-span-7">
                    <span className="text-xs text-stone-300">Tautan YouTube Live / Video</span>
                    <input
                      type="url"
                      value={config.youtubeLiveUrl}
                      onChange={(e) => patch({ youtubeLiveUrl: e.target.value })}
                      placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..."
                      className="w-full px-3.5 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>

                  <div className="sm:col-span-5 space-y-1">
                    <span className="text-xs text-stone-300 block">Audio Siaran Langsung</span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0B1714] border border-emerald-900/70">
                      <button
                        type="button"
                        onClick={() => patch({ youtubeLiveMuted: false })}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${!config.youtubeLiveMuted
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-400 hover:text-white'
                          }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Bersuara
                      </button>
                      <button
                        type="button"
                        onClick={() => patch({ youtubeLiveMuted: true })}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${config.youtubeLiveMuted
                          ? 'bg-stone-700 text-white'
                          : 'text-stone-400 hover:text-white'
                          }`}
                      >
                        <VolumeX className="w-3.5 h-3.5" />
                        Bisu
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-stone-400">
                  Tip: Pada browser desktop, jika opsi <strong className="text-stone-200">Bersuara</strong> sempat diblokir kebijakan autoplay browser, cukup klik sekali di layar TV atau gunakan aplikasi Android STB yang sudah mengizinkan putar otomatis bersuara.
                </p>

                {config.youtubeLiveEnabled &&
                  !extractYoutubeEmbedUrl(config.youtubeLiveUrl, true) && (
                    <p className="text-xs text-amber-300">
                      Masukkan tautan YouTube yang valid agar siaran langsung penuh dapat diputar di jumbotron.
                    </p>
                  )}
              </div>

              {/* Urutan Slide Fleksibel & Ceklist Aktif/Nonaktif */}
              <div className="p-4 rounded-xl bg-[#07110E] border border-emerald-900/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-semibold text-amber-300">
                      Urutan Slide Fleksibel & Ceklist Aktif/Nonaktif
                    </h4>
                    <p className="text-[11px] text-stone-400 mt-0.5">
                      Centang untuk menampilkan/menyembunyikan slide tanpa menghapus data. Gunakan panah naik/turun atau seret untuk mengatur urutan tampil.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => patch({ slideOrder: [...DEFAULT_SLIDE_ORDER] })}
                    className="text-xs text-emerald-300 hover:text-white px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                  >
                    Urutan Default
                  </button>
                </div>

                <div className="space-y-2">
                  {orderedSlideTypes.map((slideType, idx) => {
                    const meta = SLIDE_TYPE_META[slideType];
                    const enabled = isSlideTypeEnabled(config, slideType);
                    const isDragging = draggedSlideType === slideType;
                    return (
                      <div
                        key={slideType}
                        draggable
                        onDragStart={() => setDraggedSlideType(slideType)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (draggedSlideType) {
                            reorderSlideTypeTo(draggedSlideType, slideType);
                            setDraggedSlideType(null);
                          }
                        }}
                        onDragEnd={() => setDraggedSlideType(null)}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border transition-colors ${isDragging
                          ? 'opacity-50 border-amber-400 bg-emerald-950/60'
                          : enabled
                            ? 'bg-[#0B1714] border-emerald-900/70'
                            : 'bg-[#091210]/60 border-white/5 opacity-65'
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <GripVertical
                            aria-hidden="true"
                            className="w-4 h-4 text-stone-500 shrink-0 cursor-grab"
                          />
                          <span className="text-[11px] font-bold tabular-clock text-amber-300/90 w-5 shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) =>
                              toggleSlideTypeEnabled(slideType, e.target.checked)
                            }
                            aria-label={`Aktifkan slide ${meta.label}`}
                            className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs sm:text-sm font-medium text-white truncate">
                                {meta.label}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-stone-300 shrink-0">
                                {getSlideTypeBadge(slideType)}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-400 truncate mt-0.5">
                              {meta.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {config.slideDurationMode === 'per-slide' && (
                            <label
                              className="flex items-center gap-1 text-[11px] text-stone-300"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="number"
                                min={5}
                                max={300}
                                value={
                                  config.slideDurations?.[slideType] ??
                                  DEFAULT_SLIDE_DURATIONS[slideType] ??
                                  config.slideDurationSeconds
                                }
                                onChange={(e) =>
                                  patch({
                                    slideDurations: {
                                      ...(config.slideDurations || DEFAULT_SLIDE_DURATIONS),
                                      [slideType]: Math.max(
                                        5,
                                        Math.min(300, Number(e.target.value) || 10)
                                      ),
                                    },
                                  })
                                }
                                aria-label={`Durasi slide ${meta.label} dalam detik`}
                                className="w-14 px-1.5 py-1 rounded bg-[#07110E] border border-emerald-900/70 text-xs tabular-clock text-white text-center focus:outline-none focus:border-amber-400"
                              />
                              <span className="text-stone-400">dtk</span>
                            </label>
                          )}
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSlideOrder(idx, -1)}
                              aria-label={`Pindahkan ${meta.label} ke atas`}
                              title="Naikkan urutan"
                              className="p-1.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-200 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedSlideTypes.length - 1}
                              onClick={() => moveSlideOrder(idx, 1)}
                              aria-label={`Pindahkan ${meta.label} ke bawah`}
                              title="Turunkan urutan"
                              className="p-1.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-200 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Pilihan Efek Transisi Slide */}
              <div className="p-4 rounded-xl bg-[#07110E] border border-emerald-900/70 space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                  <div>
                    <h4 className="text-xs sm:text-sm font-semibold text-amber-300">
                      Efek Transisi Perpindahan Slide
                    </h4>
                    <p className="text-[11px] text-stone-400">
                      Pilih gaya animasi saat jumbotron berpindah dari satu slide ke slide berikutnya.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {SLIDE_TRANSITIONS.map((tr) => {
                    const active = (config.slideTransition || 'fade-up') === tr.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() =>
                          patch({ slideTransition: tr.id as SlideTransitionId })
                        }
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${active
                          ? 'bg-emerald-900/45 border-amber-400/80 text-white'
                          : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-emerald-700 hover:text-white'
                          }`}
                      >
                        <p className="text-xs font-semibold text-white">{tr.label}</p>
                        <p className="text-[11px] text-stone-400 mt-1 leading-relaxed">
                          {tr.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <hr className="border-emerald-900/40" />

            {/* Laporan Kas Masjid */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-amber-300">
                  Slide Laporan Kas & Infak Masjid
                </h3>
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.finance.enabled}
                    onChange={(e) =>
                      patch({ finance: { ...config.finance, enabled: e.target.checked } })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  Tampilkan Slide Ini
                </label>
              </div>

              {config.finance.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs text-stone-400">Judul Laporan</span>
                    <input
                      type="text"
                      value={config.finance.periodLabel}
                      onChange={(e) =>
                        patch({
                          finance: { ...config.finance, periodLabel: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Saldo Awal (Rp)</span>
                    <input
                      type="number"
                      value={config.finance.saldoAwal}
                      onChange={(e) =>
                        patch({
                          finance: { ...config.finance, saldoAwal: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm tabular-clock text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Pemasukan Infak (Rp)</span>
                    <input
                      type="number"
                      value={config.finance.pemasukan}
                      onChange={(e) =>
                        patch({
                          finance: { ...config.finance, pemasukan: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm tabular-clock text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Pengeluaran (Rp)</span>
                    <input
                      type="number"
                      value={config.finance.pengeluaran}
                      onChange={(e) =>
                        patch({
                          finance: {
                            ...config.finance,
                            pengeluaran: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm tabular-clock text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Catatan Singkat</span>
                    <input
                      type="text"
                      value={config.finance.catatan}
                      onChange={(e) =>
                        patch({ finance: { ...config.finance, catatan: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                </div>
              )}
            </section>

            <hr className="border-emerald-900/40" />

            {/* Petugas Imam Sholat (Jadwal Harian Senin–Ahad + Ceklist 5 Waktu & Dhuha) */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-300">
                    Slide Petugas Imam Sholat (Otomatis Sesuai Hari)
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Pilih hari lalu atur nama Imam &amp; centang waktu sholat yang ingin ditampilkan
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.imamSchedule.enabled}
                    onChange={(e) =>
                      patch({
                        imamSchedule: {
                          ...config.imamSchedule,
                          enabled: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  Tampilkan Slide Ini
                </label>
              </div>

              {config.imamSchedule.enabled && (() => {
                const todayKey = String(new Date().getDay()) as DayOfWeekKey;
                const currentDayEntries: DailyImamEntries =
                  config.imamSchedule.byDay[selectedImamDay] ||
                  DEFAULT_CONFIG.imamSchedule.byDay[selectedImamDay];
                const selectedDayLabel =
                  WEEK_DAYS.find((d) => d.key === selectedImamDay)?.label || 'Hari Ini';

                const updateDayEntries = (nextDayEntries: DailyImamEntries) => {
                  patch({
                    imamSchedule: {
                      ...config.imamSchedule,
                      byDay: {
                        ...config.imamSchedule.byDay,
                        [selectedImamDay]: nextDayEntries,
                      },
                    },
                  });
                };

                return (
                  <div className="space-y-3.5">
                    <label className="block space-y-1 max-w-md">
                      <span className="text-xs text-stone-400">Judul Slide</span>
                      <input
                        type="text"
                        value={config.imamSchedule.title}
                        onChange={(e) =>
                          patch({
                            imamSchedule: {
                              ...config.imamSchedule,
                              title: e.target.value,
                            },
                          })
                        }
                        placeholder="Petugas Imam Sholat"
                        className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                      />
                    </label>

                    {/* 7-Day Selector Bar */}
                    <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#07110E] border border-emerald-900/60">
                      {WEEK_DAYS.map((day) => {
                        const isSelected = selectedImamDay === day.key;
                        const isToday = todayKey === day.key;
                        return (
                          <button
                            key={day.key}
                            type="button"
                            onClick={() => setSelectedImamDay(day.key)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${isSelected
                              ? 'bg-emerald-800 text-white'
                              : 'text-stone-400 hover:text-stone-100 hover:bg-white/5'
                              }`}
                          >
                            {day.label}
                            {isToday ? ' (Hari Ini)' : ''}
                          </button>
                        );
                      })}
                    </div>

                    {/* Quick Actions for Selected Day */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-emerald-200">
                        Jadwal Imam Hari {selectedDayLabel}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...currentDayEntries };
                            IMAM_PRAYER_ITEMS.forEach((it) => {
                              next[it.key] = { ...next[it.key], enabled: true };
                            });
                            updateDayEntries(next);
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 whitespace-nowrap cursor-pointer"
                        >
                          Centang Semua
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...currentDayEntries };
                            IMAM_PRAYER_ITEMS.forEach((it) => {
                              next[it.key] = {
                                ...next[it.key],
                                enabled: it.key !== 'dhuha',
                              };
                            });
                            updateDayEntries(next);
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 whitespace-nowrap cursor-pointer"
                        >
                          Hanya 5 Waktu
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextByDay = { ...config.imamSchedule.byDay };
                            WEEK_DAYS.forEach((d) => {
                              nextByDay[d.key] = {
                                subuh: { ...currentDayEntries.subuh },
                                dhuha: { ...currentDayEntries.dhuha },
                                dzuhur: { ...currentDayEntries.dzuhur },
                                ashar: { ...currentDayEntries.ashar },
                                maghrib: { ...currentDayEntries.maghrib },
                                isya: { ...currentDayEntries.isya },
                              };
                            });
                            patch({
                              imamSchedule: { ...config.imamSchedule, byDay: nextByDay },
                            });
                            setStatusMessage(
                              `Jadwal Imam hari ${selectedDayLabel} disalin ke semua hari (Senin–Ahad).`
                            );
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-emerald-900/60 hover:bg-emerald-800 border border-emerald-700/60 text-xs text-emerald-100 whitespace-nowrap cursor-pointer"
                        >
                          Salin ke Semua Hari
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {IMAM_PRAYER_ITEMS.map((item) => {
                        const entry = currentDayEntries[item.key] || {
                          enabled: false,
                          imam: '',
                        };
                        return (
                          <div
                            key={item.key}
                            className={`p-3 rounded-lg border transition-colors space-y-2 ${entry.enabled
                              ? 'bg-[#07110E] border-emerald-800/70'
                              : 'bg-[#060E0C] border-emerald-950/60 opacity-65'
                              }`}
                          >
                            <label className="flex items-center justify-between gap-2 cursor-pointer">
                              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                                <input
                                  type="checkbox"
                                  checked={entry.enabled}
                                  onChange={(e) =>
                                    updateDayEntries({
                                      ...currentDayEntries,
                                      [item.key]: {
                                        ...entry,
                                        enabled: e.target.checked,
                                      },
                                    })
                                  }
                                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                                />
                                {item.label}
                              </span>
                              <span className="text-[11px] text-amber-300/80">
                                {item.category}
                              </span>
                            </label>
                            <input
                              type="text"
                              value={entry.imam}
                              disabled={!entry.enabled}
                              onChange={(e) =>
                                updateDayEntries({
                                  ...currentDayEntries,
                                  [item.key]: {
                                    ...entry,
                                    imam: e.target.value,
                                  },
                                })
                              }
                              placeholder={`Nama Imam ${item.label} (${selectedDayLabel})`}
                              className="w-full px-3 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-sm text-white disabled:opacity-50 focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </section>

            <hr className="border-emerald-900/40" />

            {/* Petugas Sholat Jumat */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-300">
                    Slide Petugas Sholat Jumat
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    Otomatis hanya ditampilkan pada layar Jumbotron di hari Jumat
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.friday.enabled}
                    onChange={(e) =>
                      patch({ friday: { ...config.friday, enabled: e.target.checked } })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  Tampilkan Slide Ini
                </label>
              </div>

              {config.friday.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Khatib</span>
                    <input
                      type="text"
                      value={config.friday.khatib}
                      onChange={(e) =>
                        patch({ friday: { ...config.friday, khatib: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Imam</span>
                    <input
                      type="text"
                      value={config.friday.imam}
                      onChange={(e) =>
                        patch({ friday: { ...config.friday, imam: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Muadzin</span>
                    <input
                      type="text"
                      value={config.friday.muadzin}
                      onChange={(e) =>
                        patch({ friday: { ...config.friday, muadzin: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-stone-400">Bilal / Muroqi</span>
                    <input
                      type="text"
                      value={config.friday.bilal}
                      onChange={(e) =>
                        patch({ friday: { ...config.friday, bilal: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs text-stone-400">Tema Khutbah</span>
                    <input
                      type="text"
                      value={config.friday.tema}
                      onChange={(e) =>
                        patch({ friday: { ...config.friday, tema: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
                    />
                  </label>
                </div>
              )}
            </section>

            <hr className="border-emerald-900/40" />

            {/* Daftar Ayat & Hadits */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-amber-300">
                  Daftar Slide Ayat & Hadits
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      quotes: [
                        ...config.quotes,
                        {
                          id: `q-${Date.now()}`,
                          arabic: '',
                          translation: 'Tuliskan terjemahan ayat, hadits, atau nasihat di sini.',
                          source: 'Sumber',
                        },
                      ],
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-xs font-medium text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Kutipan
                </button>
              </div>

              <div className="space-y-4">
                {config.quotes.map((q, idx) => {
                  const isQuoteEnabled = q.enabled !== false;
                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-lg border space-y-2.5 transition-opacity ${isQuoteEnabled
                        ? 'bg-[#07110E] border-emerald-900/50'
                        : 'bg-[#07110E]/60 border-white/5 opacity-65'
                        }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-medium text-stone-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isQuoteEnabled}
                            onChange={(e) => {
                              const next = config.quotes.map((item) =>
                                item.id === q.id ? { ...item, enabled: e.target.checked } : item
                              );
                              patch({ quotes: next });
                            }}
                            className="w-4 h-4 accent-emerald-500 cursor-pointer"
                          />
                          <span>Slide Kutipan #{idx + 1}</span>
                          {!isQuoteEnabled && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-stone-400">
                              Nonaktif
                            </span>
                          )}
                        </label>
                        <div className="flex items-center gap-1.5">
                          {config.slideDurationMode === 'per-slide' && (
                            <label className="flex items-center gap-1 text-[11px] text-stone-300 mr-1">
                              <input
                                type="number"
                                min={5}
                                max={300}
                                placeholder={String(
                                  config.slideDurations?.quote || config.slideDurationSeconds
                                )}
                                value={q.durationSeconds ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const nextVal = raw
                                    ? Math.max(5, Math.min(300, Number(raw) || 10))
                                    : undefined;
                                  const next = config.quotes.map((item) =>
                                    item.id === q.id ? { ...item, durationSeconds: nextVal } : item
                                  );
                                  patch({ quotes: next });
                                }}
                                title="Durasi khusus kutipan ini (kosongkan untuk ikuti durasi slide kutipan)"
                                className="w-14 px-1.5 py-0.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white text-center"
                              />
                              <span className="text-stone-400">dtk</span>
                            </label>
                          )}
                          {config.quotes.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveQuoteItem(idx, -1)}
                                aria-label="Pindahkan kutipan ke atas"
                                title="Naikkan urutan"
                                className="p-1 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-300 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === config.quotes.length - 1}
                                onClick={() => moveQuoteItem(idx, 1)}
                                aria-label="Pindahkan kutipan ke bawah"
                                title="Turunkan urutan"
                                className="p-1 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-300 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              patch({ quotes: config.quotes.filter((item) => item.id !== q.id) })
                            }
                            className="text-xs text-rose-400 hover:text-rose-300 ml-1 cursor-pointer"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        dir="rtl"
                        value={q.arabic}
                        onChange={(e) => {
                          const next = config.quotes.map((item) =>
                            item.id === q.id ? { ...item, arabic: e.target.value } : item
                          );
                          patch({ quotes: next });
                        }}
                        placeholder="Teks Arab (opsional)"
                        className="w-full px-3 py-2 rounded bg-[#0B1714] border border-emerald-900/60 font-arabic text-lg text-amber-200"
                      />
                      <textarea
                        rows={2}
                        value={q.translation}
                        onChange={(e) => {
                          const next = config.quotes.map((item) =>
                            item.id === q.id ? { ...item, translation: e.target.value } : item
                          );
                          patch({ quotes: next });
                        }}
                        placeholder="Terjemahan / pesan dakwah"
                        className="w-full px-3 py-2 rounded bg-[#0B1714] border border-emerald-900/60 text-sm text-white resize-none"
                      />
                      <input
                        type="text"
                        value={q.source}
                        onChange={(e) => {
                          const next = config.quotes.map((item) =>
                            item.id === q.id ? { ...item, source: e.target.value } : item
                          );
                          patch({ quotes: next });
                        }}
                        placeholder="Sumber (contoh: HR. Bukhari & Muslim)"
                        className="w-full px-3 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs text-stone-300"
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* TAB 5: MEDIA TERJADWAL (VIDEO & SUARA OTOMATIS + PUTAR SEKARANG) */}
        {activeTab === 'scheduled' && (
          <ScheduledMediaManager
            items={config.scheduledMedia || []}
            now={now}
            todayPrayers={draftPrayers}
            tomorrowPrayers={draftTomorrowPrayers}
            activePlayingId={activeMediaId}
            isPageMode={isPageMode}
            onChange={(next) => patch({ scheduledMedia: next })}
            onPlayNow={handlePlayNowFromSettings}
            onStopNow={handleStopNowFromSettings}
            onNotice={(msg) => setStatusMessage(msg)}
          />
        )}

        {/* TAB 6: BACKUP & RESET */}
        {activeTab === 'backup' && (
          <section className="space-y-6 max-w-2xl">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-amber-300">
                Ekspor & Impor Pengaturan Pribadi
              </h3>
              <p className="text-xs text-stone-400 leading-relaxed">
                Simpan seluruh konfigurasi (nama masjid, kota, koreksi menit, running text, kas masjid, dan jadwal iqomah) ke file JSON agar mudah dipindahkan ke TV atau perangkat lain.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-sm font-medium text-white cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Ekspor Pengaturan (.json)
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#07110E] hover:bg-white/10 border border-emerald-900/70 text-sm font-medium text-stone-200 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Impor Pengaturan (.json)
                </button>
              </div>
            </div>

            <hr className="border-emerald-900/40" />

            {/* TAMBAHKAN DI SINI AGAR MUNCUL DI TAB BACKUP DATA */}
            <ManualUpdateUploader />

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-rose-400">Kembalikan ke Default</h3>
              <p className="text-xs text-stone-400">
                Menghapus seluruh penyesuaian saat ini dan mengembalikan ke pengaturan awal aplikasi.
              </p>
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-sm font-medium text-rose-200 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reset Semua Pengaturan
                </button>
              ) : (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-rose-950/40 border border-rose-800/60">
                  <span className="text-xs text-rose-200">
                    Yakin ingin mengembalikan semua pengaturan ke awal?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftConfig(DEFAULT_CONFIG);
                      setConfirmReset(false);
                      setStatusMessage(
                        'Pengaturan awal dimuat ke pratinjau. Klik Simpan untuk menerapkan.'
                      );
                    }}
                    className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white cursor-pointer"
                  >
                    Ya, Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 text-xs text-stone-200 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );

  if (isPageMode) {
    return (
      <div className="min-h-screen lg:h-screen w-screen bg-[#050E0B] text-stone-100 flex flex-col lg:overflow-hidden">
        {/* Clean 3-Zone Top Bar for #/admin */}
        <header className="shrink-0 border-b border-emerald-900/60 bg-[#08130F] px-4 sm:px-6 py-3">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Panel Admin Jam Sholat
            </h1>

            <nav
              aria-label="Menu pengaturan"
              className="hidden md:flex items-center gap-1 overflow-x-auto"
            >
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    setStatusMessage('');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${activeTab === t.id
                    ? 'bg-emerald-800/80 text-white'
                    : 'text-stone-400 hover:text-stone-100 hover:bg-white/5'
                    }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleStopNowFromSettings}
                title="Hentikan video atau suara terjadwal yang sedang diputar di layar TV"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-900/85 hover:bg-rose-700 border border-rose-600/70 text-rose-50 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline">Berhenti Putar Media</span>
                <span className="sm:hidden">Stop Media</span>
              </button>
              <a
                href="#/"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-stone-100 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Monitor className="w-4 h-4 text-emerald-300" />
                Layar Utama
              </a>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {isSaving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>

          {/* Mobile Tabs Row */}
          <div className="flex md:hidden items-center gap-1 pt-2.5 mt-2.5 border-t border-emerald-900/50 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setStatusMessage('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${activeTab === t.id
                  ? 'bg-emerald-800/80 text-white'
                  : 'text-stone-400 hover:text-stone-100 hover:bg-white/5'
                  }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </header>

        {/* Main 2-Column Remote Admin Workspace */}
        <main className="flex-1 min-h-0 max-w-[1440px] w-full mx-auto flex flex-col lg:flex-row gap-5 p-4 sm:p-6 lg:overflow-hidden">
          {/* Left: Full Settings Editor */}
          <div className="flex-1 min-w-0 min-h-0 bg-[#0B1714] border border-emerald-900/60 rounded-xl flex flex-col overflow-hidden shadow-xl">
            {settingsPanelContent}
          </div>

          {/* Right: Live Miniature Preview + Offline Adhan Schedule Summary */}
          <aside className="w-full lg:w-[460px] xl:w-[540px] shrink-0 flex flex-col gap-4 lg:overflow-y-auto jws-scroll">
            <div className="p-4 rounded-xl bg-[#0B1714] border border-emerald-900/60">
              <AppMiniPreview
                draftConfig={config}
                savedConfig={savedConfig}
                hasUnsavedChanges={hasUnsavedChanges}
                now={now}
                todayPrayers={draftPrayers}
                phaseState={draftPhaseState}
                gregorianLabel={gregorianLabel}
                hijriInfo={draftHijriInfo}
              />
            </div>

            <div className="p-4 rounded-xl bg-[#0B1714] border border-emerald-900/60 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-amber-300">
                  Jadwal Sholat Hari Ini (Offline Adhan)
                </h2>
                <span className="text-xs text-stone-400 truncate">{config.locationName}</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {draftPrayers.map((p) => {
                  const isNext = p.key === draftPhaseState.nextPrayer.key;
                  return (
                    <div
                      key={p.key}
                      className={`px-2.5 py-2 rounded-lg border text-center ${isNext
                        ? 'bg-emerald-900/60 border-amber-400/70'
                        : 'bg-[#07110E] border-emerald-900/50'
                        }`}
                    >
                      <p className="text-[11px] text-stone-400 truncate">{p.label}</p>
                      <p
                        className={`tabular-clock text-sm sm:text-base font-bold mt-0.5 ${isNext ? 'text-amber-300' : 'text-white'
                          }`}
                      >
                        {p.formatted}
                      </p>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-stone-400">
                Dihitung 100% offline dengan library Adhan berdasarkan koordinat ({config.lat.toFixed(4)},{' '}
                {config.lng.toFixed(4)}) tanpa API internet.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0B1714] border border-emerald-900/60 space-y-2.5">
              <h2 className="text-sm font-semibold text-white">Tautan Rute Aplikasi</h2>
              <p className="text-xs text-stone-400">
                Buka layar utama pada tab TV dan simpan perubahan dari halaman ini; data tersimpan di localStorage dan tersinkron otomatis.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopyRouteUrl('display')}
                  className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#07110E] hover:bg-white/10 border border-emerald-900/60 text-xs font-medium text-stone-200 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-300" />
                  {copiedUrlType === 'display' ? 'Tersalin (#/)' : 'Salin URL Layar (#/)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyRouteUrl('admin')}
                  className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#07110E] hover:bg-white/10 border border-emerald-900/60 text-xs font-medium text-stone-200 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-amber-300" />
                  {copiedUrlType === 'admin' ? 'Tersalin (#/admin)' : 'Salin URL Admin (#/admin)'}
                </button>
              </div>
            </div>
          </aside>
        </main>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center transition-colors duration-200 ${livePreviewMode
        ? 'bg-[#040B09]/92 backdrop-blur-md p-3 sm:p-5 overflow-hidden'
        : 'bg-black/75 backdrop-blur-sm p-3 sm:p-6'
        }`}
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Jam Sholat Digital"
    >
      <div
        className={
          livePreviewMode
            ? 'w-full max-w-[1440px] h-full lg:h-[92vh] flex flex-col lg:flex-row items-stretch gap-4 lg:gap-6 min-h-0'
            : 'w-full max-w-4xl h-[90vh] flex flex-col min-h-0'
        }
      >
        {livePreviewMode && (
          <div className="w-full lg:flex-1 min-w-0 flex flex-col justify-center shrink-0 lg:shrink">
            <AppMiniPreview
              draftConfig={config}
              savedConfig={savedConfig}
              hasUnsavedChanges={hasUnsavedChanges}
              now={now}
              todayPrayers={draftPrayers}
              phaseState={draftPhaseState}
              gregorianLabel={gregorianLabel}
              hijriInfo={draftHijriInfo}
            />
          </div>
        )}

        <div
          className={`bg-[#0B1714] text-stone-100 border border-emerald-900/60 rounded-xl flex flex-col overflow-hidden shadow-2xl min-h-0 ${livePreviewMode
            ? 'w-full lg:w-[560px] xl:w-[620px] flex-1 lg:flex-none'
            : 'w-full h-full'
            }`}
        >
          {settingsPanelContent}
        </div>
      </div>
    </div>
  );
};
