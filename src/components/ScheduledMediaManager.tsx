import React, { useRef, useState } from 'react';
import {
  Check,
  Clock,
  Film,
  Link2,
  Music,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  DayOfWeekKey,
  FivePrayerKey,
  PrayerTimeEntry,
  ScheduleTriggerMode,
  ScheduledMediaItem,
  ScheduledMediaKind,
} from '../types/jws';
import {
  ALL_WEEK_DAYS,
  DAY_SHORT_LABELS,
  PRAYER_TRIGGER_LABELS,
  formatScheduleSummary,
  getNextTriggerPreview,
} from '../utils/scheduledMedia';
import {
  deleteLocalMedia,
  deleteStbUploadedMedia,
  extractYoutubeEmbedUrl,
  isSafeHttpUrl,
  isSafeMediaStreamUrl,
  isStbUploadedMediaPath,
  uploadOrStoreMediaFile,
} from '../utils/videoStore';
import {
  isHlsUrl,
  isNativeStreamUrl,
  isRtspUrl,
  maskStreamCredentials,
} from '../utils/nativeStreamPlayer';

interface ScheduledMediaManagerProps {
  items: ScheduledMediaItem[];
  now: Date;
  todayPrayers: PrayerTimeEntry[];
  tomorrowPrayers: PrayerTimeEntry[];
  activePlayingId: string | null;
  isPageMode: boolean;
  onChange: (next: ScheduledMediaItem[]) => void;
  onPlayNow: (item: ScheduledMediaItem) => void;
  onStopNow: () => void;
  onNotice?: (message: string) => void;
}

const FIVE_PRAYER_OPTIONS: FivePrayerKey[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];

export const ScheduledMediaManager: React.FC<ScheduledMediaManagerProps> = ({
  items,
  now,
  todayPrayers,
  tomorrowPrayers,
  activePlayingId,
  isPageMode,
  onChange,
  onPlayNow,
  onStopNow,
  onNotice,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  // Inline source editor state for existing scheduled items
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editMediaKind, setEditMediaKind] = useState<ScheduledMediaKind>('audio');
  const [editUrlInput, setEditUrlInput] = useState('');
  const [editErrorText, setEditErrorText] = useState('');
  const [editUploading, setEditUploading] = useState(false);
  const [editUploadPercent, setEditUploadPercent] = useState(0);

  // New-item composer state
  const [mediaKind, setMediaKind] = useState<ScheduledMediaKind>('audio');
  const [titleInput, setTitleInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [triggerMode, setTriggerMode] = useState<ScheduleTriggerMode>('fixed-time');
  const [timeHHMM, setTimeHHMM] = useState('04:00');
  const [prayerKey, setPrayerKey] = useState<FivePrayerKey>('maghrib');
  const [offsetMinutes, setOffsetMinutes] = useState(10);
  const [days, setDays] = useState<DayOfWeekKey[]>([...ALL_WEEK_DAYS]);
  const [volume, setVolume] = useState(100);
  const [playUntilEnd, setPlayUntilEnd] = useState(true);
  const [maxDurationSeconds, setMaxDurationSeconds] = useState(300);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [errorText, setErrorText] = useState('');

  const toggleNewDay = (day: DayOfWeekKey) => {
    setDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const buildBaseNewItem = (
    id: string,
    title: string,
    sourceType: ScheduledMediaItem['sourceType'],
    url: string,
    fileName?: string,
    kindOverride?: ScheduledMediaKind
  ): ScheduledMediaItem => ({
    id,
    title,
    mediaKind: kindOverride || mediaKind,
    sourceType,
    url,
    fileName,
    enabled: true,
    triggerMode,
    timeHHMM,
    prayerKey,
    offsetMinutes: Math.max(1, Math.min(180, offsetMinutes || 10)),
    days: days.length > 0 ? days : [...ALL_WEEK_DAYS],
    volume: Math.max(0, Math.min(100, volume)),
    playUntilEnd: sourceType === 'youtube' ? false : playUntilEnd,
    maxDurationSeconds: Math.max(5, Math.min(7200, maxDurationSeconds || 300)),
  });

  const handleUploadLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorText('');
    const isAudioFile = file.type.startsWith('audio/');
    const isVideoFile = file.type.startsWith('video/');

    if (mediaKind === 'audio' && !isAudioFile) {
      setErrorText('Pilih file suara yang valid (MP3, WAV, OGG, M4A).');
      return;
    }
    if (mediaKind === 'video' && !isVideoFile) {
      setErrorText('Pilih file video yang valid (MP4, WebM, OGG).');
      return;
    }

    const maxBytes = mediaKind === 'video' ? 150 * 1024 * 1024 : 50 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorText(
        mediaKind === 'video'
          ? 'Ukuran file video maksimal 150 MB.'
          : 'Ukuran file suara maksimal 50 MB.'
      );
      return;
    }

    const id = `sched-${Date.now()}`;
    setUploading(true);
    setUploadPercent(0);
    try {
      const uploaded = await uploadOrStoreMediaFile(file, id, (pct) => setUploadPercent(pct));
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '');
      const nextItem = buildBaseNewItem(
        id,
        titleInput.trim() || fallbackTitle,
        uploaded.sourceType,
        uploaded.url,
        file.name
      );
      onChange([...items, nextItem]);
      setTitleInput('');
      onNotice?.(
        uploaded.storedOnStb
          ? `File ${mediaKind === 'video' ? 'video' : 'suara'} "${file.name}" berhasil diunggah ke STB! Klik Simpan untuk menerapkan ke TV.`
          : `Jadwal ${mediaKind === 'video' ? 'video' : 'suara'} "${nextItem.title}" ditambahkan. Klik Simpan untuk mengaktifkan.`
      );
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Gagal mengunggah file media ke STB.'
      );
    } finally {
      setUploading(false);
      setUploadPercent(0);
    }
  };

  const handleAddUrlItem = () => {
    const trimmed = urlInput.trim();
    setErrorText('');

    if (!trimmed) {
      setErrorText(
        mediaKind === 'video'
          ? 'Masukkan tautan video (.mp4 / .webm), link YouTube, RTSP (rtsp://...), atau HLS (.m3u8).'
          : 'Masukkan tautan audio (.mp3 / .wav / .ogg) atau tempel langsung tautan video/RTSP.'
      );
      return;
    }

    const isRtsp = isRtspUrl(trimmed);
    const isHls = isHlsUrl(trimmed);
    const isYoutube = Boolean(extractYoutubeEmbedUrl(trimmed));
    const isNativeStream = isNativeStreamUrl(trimmed);

    // Jika user menempel link RTSP / HLS / YouTube saat masih di tab Suara, otomatis pindah ke mode Video!
    const effectiveKind: ScheduledMediaKind =
      isRtsp || isHls || isYoutube ? 'video' : mediaKind;
    if (effectiveKind !== mediaKind) {
      setMediaKind(effectiveKind);
    }

    if (effectiveKind === 'audio') {
      if (!isSafeHttpUrl(trimmed)) {
        setErrorText('Tautan suara harus dimulai dengan https:// atau http://.');
        return;
      }
    } else if (!isSafeMediaStreamUrl(trimmed)) {
      setErrorText('Tautan video harus dimulai dengan https://, http://, atau rtsp://.');
      return;
    }

    const id = `sched-${Date.now()}`;
    const defaultTitle =
      effectiveKind === 'video'
        ? isYoutube
          ? 'Video YouTube Terjadwal'
          : isRtsp
            ? 'Live Stream RTSP Terjadwal'
            : isHls
              ? 'Live Stream HLS Terjadwal'
              : 'Video Terjadwal'
        : 'Suara / Murottal Terjadwal';

    const nextItem = buildBaseNewItem(
      id,
      titleInput.trim() || defaultTitle,
      isYoutube ? 'youtube' : 'url',
      trimmed,
      undefined,
      effectiveKind
    );
    if (isNativeStream) {
      nextItem.playUntilEnd = false;
    }

    onChange([...items, nextItem]);
    setTitleInput('');
    setUrlInput('');
    onNotice?.(
      `Jadwal ${effectiveKind === 'video' ? 'video' : 'suara'} "${nextItem.title}" ditambahkan. Klik Simpan untuk mengaktifkan.`
    );
  };

  const patchItem = (id: string, partial: Partial<ScheduledMediaItem>) => {
    onChange(items.map((item) => (item.id === id ? { ...item, ...partial } : item)));
  };

  const toggleItemDay = (item: ScheduledMediaItem, day: DayOfWeekKey) => {
    const nextDays = item.days.includes(day)
      ? item.days.filter((d) => d !== day)
      : [...item.days, day];
    patchItem(item.id, { days: nextDays });
  };

  const handleRemove = async (item: ScheduledMediaItem) => {
    if (activePlayingId === item.id) {
      onStopNow();
    }
    if (editingSourceId === item.id) {
      setEditingSourceId(null);
    }
    if (item.sourceType === 'local') {
      await deleteLocalMedia(item.url);
    } else if (isStbUploadedMediaPath(item.url)) {
      await deleteStbUploadedMedia(item.url);
    }
    onChange(items.filter((x) => x.id !== item.id));
  };

  const openSourceEditor = (item: ScheduledMediaItem) => {
    if (editingSourceId === item.id) {
      setEditingSourceId(null);
      setEditErrorText('');
      return;
    }
    setEditingSourceId(item.id);
    setEditMediaKind(item.mediaKind);
    setEditUrlInput(item.sourceType === 'local' ? '' : item.url);
    setEditErrorText('');
  };

  const handleReplaceLocalFile = async (
    item: ScheduledMediaItem,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setEditErrorText('');
    const isAudioFile = file.type.startsWith('audio/');
    const isVideoFile = file.type.startsWith('video/');

    if (editMediaKind === 'audio' && !isAudioFile) {
      setEditErrorText('Pilih file suara yang valid (MP3, WAV, OGG, M4A).');
      return;
    }
    if (editMediaKind === 'video' && !isVideoFile) {
      setEditErrorText('Pilih file video yang valid (MP4, WebM, OGG).');
      return;
    }

    const maxBytes = editMediaKind === 'video' ? 150 * 1024 * 1024 : 50 * 1024 * 1024;
    if (file.size > maxBytes) {
      setEditErrorText(
        editMediaKind === 'video'
          ? 'Ukuran file video maksimal 150 MB.'
          : 'Ukuran file suara maksimal 50 MB.'
      );
      return;
    }

    const newBlobKey = `sched-blob-${Date.now()}`;
    setEditUploading(true);
    setEditUploadPercent(0);
    try {
      const uploaded = await uploadOrStoreMediaFile(file, newBlobKey, (pct) =>
        setEditUploadPercent(pct)
      );
      if (item.sourceType === 'local' && item.url && item.url !== uploaded.url) {
        await deleteLocalMedia(item.url);
      } else if (isStbUploadedMediaPath(item.url) && item.url !== uploaded.url) {
        await deleteStbUploadedMedia(item.url);
      }
      patchItem(item.id, {
        mediaKind: editMediaKind,
        sourceType: uploaded.sourceType,
        url: uploaded.url,
        fileName: file.name,
      });
      setEditingSourceId(null);
      setEditUrlInput('');
      onNotice?.(
        uploaded.storedOnStb
          ? `File "${file.name}" berhasil diunggah ke STB untuk "${item.title}". Klik Simpan untuk menerapkan.`
          : `File media untuk "${item.title}" diperbarui ke "${file.name}". Klik Simpan untuk menerapkan.`
      );
    } catch (err) {
      setEditErrorText(
        err instanceof Error ? err.message : 'Gagal mengunggah file pengganti ke STB.'
      );
    } finally {
      setEditUploading(false);
      setEditUploadPercent(0);
    }
  };

  const handleSaveEditedUrl = async (item: ScheduledMediaItem) => {
    const trimmed = editUrlInput.trim();
    setEditErrorText('');

    if (!trimmed) {
      setEditErrorText(
        editMediaKind === 'video'
          ? 'Masukkan tautan video (.mp4 / .webm), YouTube, RTSP (rtsp://...), atau HLS (.m3u8).'
          : 'Masukkan tautan suara (.mp3 / .wav / .ogg) atau tautan video/RTSP.'
      );
      return;
    }

    const isRtsp = isRtspUrl(trimmed);
    const isHls = isHlsUrl(trimmed);
    const isYoutube = Boolean(extractYoutubeEmbedUrl(trimmed));
    const isNativeStream = isNativeStreamUrl(trimmed);
    const effectiveEditKind: ScheduledMediaKind =
      isRtsp || isHls || isYoutube ? 'video' : editMediaKind;
    if (effectiveEditKind !== editMediaKind) {
      setEditMediaKind(effectiveEditKind);
    }

    if (effectiveEditKind === 'audio') {
      if (!isSafeHttpUrl(trimmed)) {
        setEditErrorText('Tautan suara harus dimulai dengan https:// atau http://.');
        return;
      }
    } else if (!isSafeMediaStreamUrl(trimmed)) {
      setEditErrorText('Tautan video harus dimulai dengan https://, http://, atau rtsp://.');
      return;
    }

    if (item.sourceType === 'local' && item.url) {
      await deleteLocalMedia(item.url);
    }

    patchItem(item.id, {
      mediaKind: effectiveEditKind,
      sourceType: isYoutube ? 'youtube' : 'url',
      url: trimmed,
      fileName: undefined,
      playUntilEnd: isYoutube || isNativeStream ? false : item.playUntilEnd,
    });
    setEditingSourceId(null);
    setEditUrlInput('');
    onNotice?.(
      `Sumber tautan untuk "${item.title}" berhasil diperbarui. Klik Simpan untuk menerapkan.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-amber-300">
            Pemutar Video & Suara Terjadwal
          </h3>
          <p className="text-xs text-stone-400 mt-1 leading-relaxed">
            Atur pemutaran otomatis murottal, tarhim, bel pengingat, pengumuman, atau video kajian
            pada jam tertentu maupun sebelum/sesudah waktu sholat. Anda juga dapat menekan{' '}
            <strong className="text-stone-200">Putar Sekarang</strong> kapan saja.
          </p>
        </div>

        {activePlayingId && !isPageMode && (
          <button
            type="button"
            onClick={onStopNow}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-700/60 text-xs font-medium text-rose-100 whitespace-nowrap cursor-pointer"
          >
            Berhenti Putar Media
          </button>
        )}
      </div>

      {/* Composer Box: Add New Scheduled Audio / Video */}
      <div className="p-4 rounded-xl bg-[#07110E] border border-emerald-900/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-emerald-300">Tambah Jadwal Media Baru</p>
          <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[#0B1714] border border-emerald-900/60">
            <button
              type="button"
              onClick={() => {
                setMediaKind('audio');
                setErrorText('');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mediaKind === 'audio'
                  ? 'bg-emerald-800 text-white'
                  : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              Suara / Audio
            </button>
            <button
              type="button"
              onClick={() => {
                setMediaKind('video');
                setErrorText('');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mediaKind === 'video'
                  ? 'bg-emerald-800 text-white'
                  : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              Video
            </button>
          </div>
        </div>

        {/* Title & Trigger Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 block">
            <span className="text-xs text-stone-300">Judul / Nama Jadwal</span>
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder={
                mediaKind === 'audio'
                  ? 'Contoh: Tarhim Subuh / Murottal Al-Kahfi'
                  : 'Contoh: Video Kajian Singkat / Profil Masjid'
              }
              className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs text-stone-300">Mode Waktu Putar</span>
            <select
              value={triggerMode}
              onChange={(e) => setTriggerMode(e.target.value as ScheduleTriggerMode)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
            >
              <option value="fixed-time">Jam Tertentu (HH:MM)</option>
              <option value="before-prayer">Sebelum Waktu Sholat</option>
              <option value="after-prayer">Sesudah Waktu Sholat</option>
            </select>
          </label>
        </div>

        {/* Time / Prayer Offset Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {triggerMode === 'fixed-time' ? (
            <label className="space-y-1 block">
              <span className="text-xs text-stone-300">Jam Putar Otomatis</span>
              <input
                type="time"
                value={timeHHMM}
                onChange={(e) => setTimeHHMM(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white focus:outline-none focus:border-amber-400"
              />
            </label>
          ) : (
            <>
              <label className="space-y-1 block">
                <span className="text-xs text-stone-300">
                  Jeda ({triggerMode === 'before-prayer' ? 'Menit Sebelum' : 'Menit Sesudah'})
                </span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={offsetMinutes}
                  onChange={(e) => setOffsetMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white focus:outline-none focus:border-amber-400"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs text-stone-300">Waktu Sholat Acuan</span>
                <select
                  value={prayerKey}
                  onChange={(e) => setPrayerKey(e.target.value as FivePrayerKey)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
                >
                  {FIVE_PRAYER_OPTIONS.map((pk) => (
                    <option key={pk} value={pk}>
                      {PRAYER_TRIGGER_LABELS[pk]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label className="space-y-1 block">
            <span className="text-xs text-stone-300">Volume ({volume}%)</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-full accent-amber-400 mt-2"
            />
          </label>
        </div>

        {/* Days of Week Picker */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-stone-300">Hari Aktif</span>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDays([...ALL_WEEK_DAYS])}
                className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-stone-300 cursor-pointer"
              >
                Setiap Hari
              </button>
              <button
                type="button"
                onClick={() => setDays(['1', '2', '3', '4', '5'])}
                className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-stone-300 cursor-pointer"
              >
                Sen–Jum
              </button>
              <button
                type="button"
                onClick={() => setDays(['5'])}
                className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-amber-300 cursor-pointer"
              >
                Khusus Jumat
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_WEEK_DAYS.map((d) => {
              const active = days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleNewDay(d)}
                  className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-800/80 border-emerald-500 text-white'
                      : 'bg-[#0B1714] border-emerald-900/60 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {DAY_SHORT_LABELS[d]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Duration options */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-stone-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={playUntilEnd}
              onChange={(e) => setPlayUntilEnd(e.target.checked)}
              className="w-3.5 h-3.5 accent-emerald-500"
            />
            <span>Putar sampai selesai (untuk file lokal / URL langsung)</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-stone-400">Durasi maks / YouTube:</span>
            <input
              type="number"
              min={5}
              max={7200}
              value={maxDurationSeconds}
              onChange={(e) =>
                setMaxDurationSeconds(Math.max(5, Math.min(7200, Number(e.target.value) || 60)))
              }
              className="w-20 px-2 py-1 rounded bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white text-center"
            />
            <span className="text-stone-400">dtk</span>
          </label>
        </div>

        {/* Source Input: Local Upload OR URL */}
        <div className="pt-2 border-t border-emerald-900/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-200">
              Pilih Sumber {mediaKind === 'audio' ? 'Suara' : 'Video'}
            </span>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept={
                  mediaKind === 'audio'
                    ? 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/*'
                    : 'video/mp4,video/webm,video/ogg,video/*'
                }
                onChange={handleUploadLocalFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading
                  ? uploadPercent > 0
                    ? `Mengunggah ke STB (${uploadPercent}%)...`
                    : 'Mengunggah...'
                  : mediaKind === 'audio'
                    ? 'Unggah File Suara (MP3/WAV/OGG)'
                    : 'Unggah File Video (MP4/WebM)'}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setUrlInput(val);
                  if (
                    mediaKind === 'audio' &&
                    (isRtspUrl(val) || isHlsUrl(val) || Boolean(extractYoutubeEmbedUrl(val)))
                  ) {
                    setMediaKind('video');
                    setErrorText('');
                  }
                }}
                placeholder={
                  mediaKind === 'video'
                    ? 'Tempel tautan .mp4 / YouTube / rtsp://... / .m3u8'
                    : 'Tempel tautan .mp3 / .wav atau link rtsp:// / YouTube (otomatis Video)'
                }
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="button"
              onClick={handleAddUrlItem}
              className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah via Link
            </button>
          </div>

          {errorText && <p className="text-xs text-rose-300">{errorText}</p>}

          <p className="text-[11px] text-stone-400">
            Catatan: Saat terhubung ke STB via Wi-Fi / LAN / Wi-Fi Direct, file video/suara yang
            diunggah dari HP Admin akan langsung dikirim dan disimpan permanen di penyimpanan STB
            agar tetap bisa diputar offline kapan saja.
          </p>
        </div>
      </div>

      {/* Existing Scheduled Media List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-stone-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-300" />
            Daftar Jadwal Media ({items.length})
          </h4>
          <span className="text-[11px] text-stone-400">
            Otomatis berhenti jika masuk waktu Adzan / Iqomah / Sholat
          </span>
        </div>

        {items.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#07110E] border border-dashed border-emerald-900/70 text-center space-y-1.5">
            <p className="text-sm font-medium text-stone-300">Belum ada jadwal video atau suara</p>
            <p className="text-xs text-stone-500">
              Tambahkan file suara (MP3/WAV) atau video (MP4/YouTube) di atas untuk diputar otomatis
              sesuai jadwal atau diputar instan dengan tombol Putar Sekarang.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const isPlaying = activePlayingId === item.id;
              const nextLabel = getNextTriggerPreview(item, now, todayPrayers, tomorrowPrayers);

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-xl border space-y-3 transition-colors ${
                    isPlaying
                      ? 'bg-emerald-950/60 border-amber-400/80'
                      : 'bg-[#07110E] border-emerald-900/60'
                  }`}
                >
                  {/* Top Row: Enable, Icon, Title, Badges, Play Now & Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => patchItem(item.id, { enabled: e.target.checked })}
                        aria-label={`Aktifkan jadwal ${item.title}`}
                        className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                      />
                      <span
                        className={`p-1.5 rounded-lg shrink-0 ${
                          item.mediaKind === 'video'
                            ? 'bg-sky-950/80 text-sky-300 border border-sky-800/60'
                            : 'bg-amber-950/70 text-amber-300 border border-amber-800/50'
                        }`}
                      >
                        {item.mediaKind === 'video' ? (
                          <Film className="w-4 h-4" />
                        ) : (
                          <Music className="w-4 h-4" />
                        )}
                      </span>
                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => patchItem(item.id, { title: e.target.value })}
                          className="w-full px-2 py-0.5 rounded bg-transparent hover:bg-white/5 focus:bg-[#0B1714] border border-transparent focus:border-amber-400 text-sm font-semibold text-white focus:outline-none truncate"
                        />
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-400 px-2">
                          <span>{formatScheduleSummary(item)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-300/90 font-medium">{nextLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300/80">
                            {item.sourceType === 'local'
                              ? 'File Lokal'
                              : item.sourceType === 'youtube'
                                ? 'YouTube'
                                : isRtspUrl(item.url)
                                  ? 'RTSP Stream'
                                  : isHlsUrl(item.url)
                                    ? 'HLS Stream'
                                    : 'Link URL'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openSourceEditor(item)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          editingSourceId === item.id
                            ? 'bg-emerald-800/80 border-emerald-500 text-white'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-stone-200'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Ubah File / Sumber
                      </button>
                      {isPlaying ? (
                        <button
                          type="button"
                          onClick={onStopNow}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          Hentikan
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPlayNow(item)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold whitespace-nowrap cursor-pointer shadow-sm"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          Putar Sekarang
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemove(item)}
                        aria-label={`Hapus jadwal ${item.title}`}
                        className="p-2 rounded-lg bg-rose-950/50 hover:bg-rose-900/70 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Current Source Info & Inline Source/File Editor */}
                  <div className="text-[11px] text-stone-400 px-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-stone-500">Sumber saat ini:</span>
                    <span className="text-stone-300 truncate max-w-md">
                      {item.sourceType === 'local'
                        ? item.fileName || `File tersimpan (${item.url})`
                        : isStbUploadedMediaPath(item.url)
                          ? `${item.fileName || item.url.replace('/api/media/', '')} (Tersimpan di STB)`
                          : maskStreamCredentials(item.url)}
                    </span>
                  </div>

                  {editingSourceId === item.id && (
                    <div className="p-3.5 rounded-lg bg-[#0B1714] border border-emerald-700/70 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-300">
                          Edit Jenis & Sumber Media
                        </span>
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#07110E] border border-emerald-900/60">
                            <button
                              type="button"
                              onClick={() => {
                                setEditMediaKind('audio');
                                setEditErrorText('');
                              }}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                editMediaKind === 'audio'
                                  ? 'bg-emerald-800 text-white'
                                  : 'text-stone-400 hover:text-white'
                              }`}
                            >
                              <Music className="w-3 h-3" />
                              Suara
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditMediaKind('video');
                                setEditErrorText('');
                              }}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                editMediaKind === 'video'
                                  ? 'bg-emerald-800 text-white'
                                  : 'text-stone-400 hover:text-white'
                              }`}
                            >
                              <Film className="w-3 h-3" />
                              Video
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSourceId(null);
                              setEditErrorText('');
                            }}
                            aria-label="Tutup editor sumber"
                            className="p-1 rounded bg-white/5 hover:bg-white/15 text-stone-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-stone-300">
                          Ganti dengan file lokal baru dari perangkat:
                        </span>
                        <div>
                          <input
                            ref={editFileInputRef}
                            type="file"
                            accept={
                              editMediaKind === 'audio'
                                ? 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/*'
                                : 'video/mp4,video/webm,video/ogg,video/*'
                            }
                            onChange={(e) => handleReplaceLocalFile(item, e)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={editUploading}
                            onClick={() => editFileInputRef.current?.click()}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {editUploading
                              ? editUploadPercent > 0
                                ? `Mengunggah (${editUploadPercent}%)...`
                                : 'Mengunggah...'
                              : editMediaKind === 'audio'
                                ? 'Pilih File Suara Baru'
                                : 'Pilih File Video Baru'}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={editUrlInput}
                            onChange={(e) => setEditUrlInput(e.target.value)}
                            placeholder={
                              editMediaKind === 'video'
                                ? 'Ganti tautan .mp4 / YouTube / rtsp://... / .m3u8'
                                : 'Atau ganti dengan tautan suara https://... (.mp3 / .wav / .ogg)'
                            }
                            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-amber-400"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSaveEditedUrl(item)}
                          className="flex items-center justify-center gap-1 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Simpan Link
                        </button>
                      </div>

                      {editErrorText && <p className="text-xs text-rose-300">{editErrorText}</p>}
                    </div>
                  )}

                  {/* Inline Schedule Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-emerald-900/40 text-xs">
                    <div className="sm:col-span-4">
                      <select
                        value={item.triggerMode}
                        onChange={(e) =>
                          patchItem(item.id, {
                            triggerMode: e.target.value as ScheduleTriggerMode,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
                      >
                        <option value="fixed-time">Jam Tertentu</option>
                        <option value="before-prayer">Sebelum Sholat</option>
                        <option value="after-prayer">Sesudah Sholat</option>
                      </select>
                    </div>

                    {item.triggerMode === 'fixed-time' ? (
                      <div className="sm:col-span-4">
                        <input
                          type="time"
                          value={item.timeHHMM}
                          onChange={(e) => patchItem(item.id, { timeHHMM: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={item.offsetMinutes}
                            onChange={(e) =>
                              patchItem(item.id, {
                                offsetMinutes: Math.max(
                                  1,
                                  Math.min(180, Number(e.target.value) || 1)
                                ),
                              })
                            }
                            title="Menit jeda"
                            className="w-full px-2 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white text-center"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <select
                            value={item.prayerKey}
                            onChange={(e) =>
                              patchItem(item.id, {
                                prayerKey: e.target.value as FivePrayerKey,
                              })
                            }
                            className="w-full px-2 py-1.5 rounded bg-[#0B1714] border border-emerald-900/60 text-xs text-white"
                          >
                            {FIVE_PRAYER_OPTIONS.map((pk) => (
                              <option key={pk} value={pk}>
                                {PRAYER_TRIGGER_LABELS[pk]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    <div
                      className={`${
                        item.triggerMode === 'fixed-time' ? 'sm:col-span-4' : 'sm:col-span-3'
                      } flex items-center gap-2`}
                    >
                      <Volume2 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={item.volume}
                        onChange={(e) => patchItem(item.id, { volume: Number(e.target.value) })}
                        className="flex-1 accent-amber-400"
                      />
                      <span className="tabular-clock text-[11px] text-stone-300 w-8 text-right">
                        {item.volume}%
                      </span>
                    </div>
                  </div>

                  {/* Per-item Day Chips + Play Until End */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-1">
                      {ALL_WEEK_DAYS.map((d) => {
                        const active = item.days.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => toggleItemDay(item, d)}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-800/75 border-emerald-500/80 text-white'
                                : 'bg-[#0B1714] border-emerald-900/50 text-stone-500 hover:text-stone-300'
                            }`}
                          >
                            {DAY_SHORT_LABELS[d]}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-stone-400">
                      {item.sourceType !== 'youtube' && (
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.playUntilEnd}
                            onChange={(e) =>
                              patchItem(item.id, { playUntilEnd: e.target.checked })
                            }
                            className="w-3.5 h-3.5 accent-emerald-500"
                          />
                          <span>Sampai selesai</span>
                        </label>
                      )}
                      <label className="flex items-center gap-1">
                        <span>Maks:</span>
                        <input
                          type="number"
                          min={5}
                          max={7200}
                          value={item.maxDurationSeconds}
                          onChange={(e) =>
                            patchItem(item.id, {
                              maxDurationSeconds: Math.max(
                                5,
                                Math.min(7200, Number(e.target.value) || 60)
                              ),
                            })
                          }
                          className="w-16 px-1.5 py-0.5 rounded bg-[#0B1714] border border-emerald-900/60 text-[11px] tabular-clock text-white text-center"
                        />
                        <span>dtk</span>
                      </label>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
