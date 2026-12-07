import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Film,
  Link2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VideoSlideItem } from '../types/jws';
import {
  deleteLocalVideo,
  deleteStbUploadedMedia,
  extractYoutubeEmbedUrl,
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

interface VideoSlideManagerProps {
  videoSlides: VideoSlideItem[];
  onChange: (next: VideoSlideItem[]) => void;
  onNotice?: (message: string) => void;
}

export const VideoSlideManager: React.FC<VideoSlideManagerProps> = ({
  videoSlides,
  onChange,
  onNotice,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [errorText, setErrorText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);

  // Inline source editor state for existing video slides
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrlInput, setEditUrlInput] = useState('');
  const [editError, setEditError] = useState('');
  const [editUploading, setEditUploading] = useState(false);
  const [editUploadPercent, setEditUploadPercent] = useState<number>(0);

  const handleUploadLocalVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorText('');
    if (!file.type.startsWith('video/')) {
      setErrorText('Pilih file video yang valid (MP4, WebM, atau OGG).');
      return;
    }

    if (file.size > 150 * 1024 * 1024) {
      setErrorText('Ukuran file video maksimal 150 MB.');
      return;
    }

    const id = `vid-${Date.now()}`;
    setUploading(true);
    setUploadPercent(0);
    try {
      const uploaded = await uploadOrStoreMediaFile(file, id, (pct) => setUploadPercent(pct));
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const nextItem: VideoSlideItem = {
        id,
        title: cleanName,
        sourceType: uploaded.sourceType,
        url: uploaded.url,
        muted: true,
        playUntilEnd: true,
        durationSeconds: 30,
        enabled: true,
      };
      onChange([...videoSlides, nextItem]);
      onNotice?.(
        uploaded.storedOnStb
          ? `Video "${file.name}" berhasil diunggah ke STB! Klik Simpan untuk menerapkan ke layar TV.`
          : `Video "${file.name}" berhasil ditambahkan ke daftar slide.`
      );
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Gagal mengunggah file video ke STB.'
      );
    } finally {
      setUploading(false);
      setUploadPercent(0);
    }
  };

  const handleAddUrlVideo = () => {
    const trimmed = urlInput.trim();
    setErrorText('');

    if (!trimmed) {
      setErrorText('Masukkan tautan video MP4/WebM, YouTube, RTSP (rtsp://...), atau HLS (.m3u8).');
      return;
    }

    if (!isSafeMediaStreamUrl(trimmed)) {
      setErrorText('Tautan harus dimulai dengan https://, http://, atau rtsp://.');
      return;
    }

    const isYoutube = Boolean(extractYoutubeEmbedUrl(trimmed));
    const isNativeStream = isNativeStreamUrl(trimmed);
    const nextItem: VideoSlideItem = {
      id: `vid-${Date.now()}`,
      title:
        titleInput.trim() ||
        (isYoutube
          ? 'Video YouTube Masjid'
          : isRtspUrl(trimmed)
            ? 'Live Stream RTSP'
            : isHlsUrl(trimmed)
              ? 'Live Stream HLS'
              : 'Slide Video Masjid'),
      sourceType: isYoutube ? 'youtube' : 'url',
      url: trimmed,
      muted: true,
      playUntilEnd: !isYoutube && !isNativeStream,
      durationSeconds: isYoutube || isNativeStream ? 45 : 30,
      enabled: true,
    };

    onChange([...videoSlides, nextItem]);
    setUrlInput('');
    setTitleInput('');
    onNotice?.('Slide video berhasil ditambahkan.');
  };

  const handleRemove = async (item: VideoSlideItem) => {
    if (item.sourceType === 'local') {
      await deleteLocalVideo(item.url);
    } else if (isStbUploadedMediaPath(item.url)) {
      await deleteStbUploadedMedia(item.url);
    }
    onChange(videoSlides.filter((v) => v.id !== item.id));
  };

  const patchItem = (id: string, partial: Partial<VideoSlideItem>) => {
    onChange(videoSlides.map((v) => (v.id === id ? { ...v, ...partial } : v)));
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= videoSlides.length) return;
    const next = [...videoSlides];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const openSourceEditor = (item: VideoSlideItem) => {
    if (editingId === item.id) {
      setEditingId(null);
      setEditError('');
      return;
    }
    setEditingId(item.id);
    setEditUrlInput(item.sourceType === 'local' ? '' : item.url);
    setEditError('');
  };

  const handleReplaceVideoFile = async (
    item: VideoSlideItem,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setEditError('');
    if (!file.type.startsWith('video/')) {
      setEditError('Pilih file video yang valid (MP4, WebM, atau OGG).');
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      setEditError('Ukuran file video maksimal 150 MB.');
      return;
    }

    const nextBlobKey = `vid-blob-${Date.now()}`;
    setEditUploading(true);
    setEditUploadPercent(0);
    try {
      const uploaded = await uploadOrStoreMediaFile(file, nextBlobKey, (pct) =>
        setEditUploadPercent(pct)
      );
      if (item.sourceType === 'local' && item.url && item.url !== uploaded.url) {
        await deleteLocalVideo(item.url);
      } else if (isStbUploadedMediaPath(item.url) && item.url !== uploaded.url) {
        await deleteStbUploadedMedia(item.url);
      }
      patchItem(item.id, {
        sourceType: uploaded.sourceType,
        url: uploaded.url,
      });
      setEditingId(null);
      setEditUrlInput('');
      onNotice?.(
        uploaded.storedOnStb
          ? `Video "${file.name}" berhasil diunggah ke STB untuk "${item.title || 'Slide Video'}". Klik Simpan untuk menerapkan.`
          : `Sumber file video "${item.title || 'Slide Video'}" diperbarui ke "${file.name}".`
      );
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Gagal mengunggah file video pengganti ke STB.'
      );
    } finally {
      setEditUploading(false);
      setEditUploadPercent(0);
    }
  };

  const handleSaveEditedUrl = async (item: VideoSlideItem) => {
    const trimmed = editUrlInput.trim();
    setEditError('');
    if (!trimmed) {
      setEditError('Masukkan tautan video (.mp4 / .webm), YouTube, RTSP (rtsp://...), atau HLS (.m3u8).');
      return;
    }
    if (!isSafeMediaStreamUrl(trimmed)) {
      setEditError('Tautan harus dimulai dengan https://, http://, atau rtsp://.');
      return;
    }
    const isYoutube = Boolean(extractYoutubeEmbedUrl(trimmed));
    const isNativeStream = isNativeStreamUrl(trimmed);
    if (item.sourceType === 'local' && item.url) {
      await deleteLocalVideo(item.url);
    }
    patchItem(item.id, {
      sourceType: isYoutube ? 'youtube' : 'url',
      url: trimmed,
      playUntilEnd: isYoutube || isNativeStream ? false : item.playUntilEnd,
    });
    setEditingId(null);
    setEditUrlInput('');
    onNotice?.(`Sumber tautan video "${item.title || 'Slide Video'}" berhasil diperbarui.`);
  };

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-stone-200 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-amber-300" />
            Slide Video ({videoSlides.length} video)
          </span>
          <p className="text-[11px] text-stone-400 mt-0.5">
            Video akan diputar bergantian bersama slide foto, ayat/hadits, laporan kas, dan jadwal Jumat.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/ogg,video/*"
            onChange={handleUploadLocalVideo}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 disabled:opacity-60 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading
              ? uploadPercent > 0
                ? `Mengunggah ke STB (${uploadPercent}%)...`
                : 'Mengunggah...'
              : 'Unggah Video (MP4 / WebM)'}
          </button>
        </div>
      </div>

      {/* Add Remote Video, YouTube, RTSP, or HLS URL */}
      <div className="p-3.5 rounded-lg bg-[#07110E] border border-emerald-900/60 space-y-2.5">
        <p className="text-[11px] font-medium text-stone-300 flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-emerald-300" />
          Atau Tambah Link Video (.mp4 / .webm), YouTube, RTSP (rtsp://...), atau HLS (.m3u8)
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Judul video (opsional)"
            className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
          />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://... atau rtsp://user:pass@ip:554/stream"
            className="sm:col-span-6 px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-xs text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="button"
            onClick={handleAddUrlVideo}
            className="sm:col-span-2 flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah
          </button>
        </div>
        {errorText && <p className="text-xs text-rose-300">{errorText}</p>}
      </div>

      {/* Existing Video Slides List */}
      {videoSlides.length > 0 ? (
        <div className="space-y-2.5">
          {videoSlides.map((item, idx) => (
            <div
              key={item.id}
              className="p-3.5 rounded-lg bg-[#07110E] border border-emerald-900/50 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => patchItem(item.id, { enabled: e.target.checked })}
                    aria-label="Aktifkan slide video"
                    className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => patchItem(item.id, { title: e.target.value })}
                    placeholder="Judul slide video (opsional)"
                    className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#0B1714] border border-emerald-900/60 text-xs font-medium text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {videoSlides.length > 1 && (
                    <div className="flex items-center gap-0.5 mr-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        aria-label="Pindahkan video ke atas"
                        title="Naikkan urutan"
                        className="p-1 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-300 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === videoSlides.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        aria-label="Pindahkan video ke bawah"
                        title="Turunkan urutan"
                        className="p-1 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30 text-stone-300 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <span className="text-[11px] text-amber-300/90">
                    {item.sourceType === 'local'
                      ? 'File Lokal'
                      : item.sourceType === 'youtube'
                        ? 'YouTube'
                        : isRtspUrl(item.url)
                          ? 'RTSP Stream'
                          : isHlsUrl(item.url)
                            ? 'HLS Stream'
                            : 'Link Video'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openSourceEditor(item)}
                    className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                      editingId === item.id
                        ? 'bg-emerald-800 border-emerald-500 text-white'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-stone-200'
                    }`}
                  >
                    <Pencil className="w-3 h-3" />
                    Ubah Sumber
                  </button>
                  <button
                    type="button"
                    onClick={() => patchItem(item.id, { muted: !item.muted })}
                    title={item.muted ? 'Suara dimatikan (klik untuk aktifkan)' : 'Suara aktif'}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[11px] text-stone-200 cursor-pointer"
                  >
                    {item.muted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-stone-400" />
                        Bisu
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                        Bersuara
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(item)}
                    aria-label="Hapus slide video"
                    className="p-1.5 rounded bg-rose-950/50 hover:bg-rose-900/70 text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {editingId === item.id && (
                <div className="p-3 rounded-lg bg-[#0B1714] border border-emerald-700/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-300">
                      Ubah File atau Tautan Video
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditError('');
                      }}
                      aria-label="Tutup editor sumber video"
                      className="p-1 rounded bg-white/5 hover:bg-white/15 text-stone-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-stone-300">
                      Ganti dengan file video lokal baru:
                    </span>
                    <div>
                      <input
                        ref={replaceFileInputRef}
                        type="file"
                        accept="video/mp4,video/webm,video/ogg,video/*"
                        onChange={(e) => handleReplaceVideoFile(item, e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={editUploading}
                        onClick={() => replaceFileInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {editUploading
                          ? editUploadPercent > 0
                            ? `Mengunggah (${editUploadPercent}%)...`
                            : 'Mengunggah...'
                          : 'Pilih File Video Baru'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={editUrlInput}
                      onChange={(e) => setEditUrlInput(e.target.value)}
                      placeholder="Atau ganti tautan .mp4 / YouTube / rtsp://... / .m3u8"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveEditedUrl(item)}
                      className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Simpan Link
                    </button>
                  </div>

                  {editError && <p className="text-xs text-rose-300">{editError}</p>}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pl-6 text-xs text-stone-400">
                {item.sourceType !== 'youtube' && !isNativeStreamUrl(item.url) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#0B1714] border border-emerald-900/60">
                      <button
                        type="button"
                        onClick={() => patchItem(item.id, { playUntilEnd: true })}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          item.playUntilEnd
                            ? 'bg-emerald-800 text-white'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Sampai Selesai
                      </button>
                      <button
                        type="button"
                        onClick={() => patchItem(item.id, { playUntilEnd: false })}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          !item.playUntilEnd
                            ? 'bg-emerald-800 text-white'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Durasi Tetap
                      </button>
                    </div>
                  </div>
                ) : (
                  <span className="truncate max-w-xs text-[11px] text-stone-500">
                    {maskStreamCredentials(item.url)}
                  </span>
                )}

                <label
                  className={`flex items-center gap-2 ${
                    item.sourceType !== 'youtube' && item.playUntilEnd ? 'opacity-65' : ''
                  }`}
                >
                  <span>Durasi tampil:</span>
                  <input
                    type="number"
                    min={5}
                    max={3600}
                    value={item.durationSeconds}
                    onFocus={() => {
                      if (item.sourceType !== 'youtube' && item.playUntilEnd) {
                        patchItem(item.id, { playUntilEnd: false });
                      }
                    }}
                    onChange={(e) =>
                      patchItem(item.id, {
                        ...(item.sourceType !== 'youtube' ? { playUntilEnd: false } : {}),
                        durationSeconds: Math.max(5, Math.min(3600, Number(e.target.value) || 20)),
                      })
                    }
                    className="w-16 px-2 py-1 rounded bg-[#0B1714] border border-emerald-900/60 text-xs tabular-clock text-white text-center focus:outline-none focus:border-amber-400"
                  />
                  <span>dtk</span>
                </label>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-stone-500 px-1">
          Belum ada slide video. Unggah file MP4/WebM dari perangkat Anda atau tempelkan tautan video di atas.
        </p>
      )}
    </div>
  );
};
