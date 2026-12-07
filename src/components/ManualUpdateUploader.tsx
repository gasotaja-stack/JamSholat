import React, { useState } from 'react';
import {
  UPLOAD_UPDATE_API_ENDPOINT,
  buildAdminAuthHeaders,
  resolveStbApiUrl,
} from '../utils/configStorage';

export function ManualUpdateUploader() {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string>('');
  const [isError, setIsError] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0] || null;
    setFile(selectedFile);
    setStatus('');
    setIsError(false);
  };

  const handleUpload = async () => {
    if (!file) {
      setStatus('Pilih file dist.zip terlebih dahulu.');
      setIsError(true);
      return;
    }

    if (!file.name.endsWith('.zip')) {
      setStatus('Format file harus berupa .zip (contoh: dist.zip).');
      setIsError(true);
      return;
    }

    setLoading(true);
    setStatus('Mengunggah dan memasang pembaruan ke STB...');
    setIsError(false);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const uploadUrl = resolveStbApiUrl(UPLOAD_UPDATE_API_ENDPOINT);
      if (!uploadUrl) {
        setStatus('Masukkan alamat IP Wi-Fi STB terlebih dahulu di tab Remote & BLE untuk mengunggah update ZIP.');
        setIsError(true);
        return;
      }
      const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: buildAdminAuthHeaders(),
        body: formData,
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await response.json()
        : { error: `Respon server tidak valid (HTTP ${response.status}).` };

      if (response.ok) {
        setStatus('Berhasil! Tampilan layar TV/STB sedang diperbarui otomatis...');
        setIsError(false);
        setFile(null);
      } else {
        setStatus(data.error || 'Gagal memproses file ZIP. Pastikan isi ZIP sesuai.');
        setIsError(true);
      }
    } catch {
      setStatus('Gagal terhubung ke STB. Pastikan Anda membuka halaman ini melalui IP STB.');
      setIsError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-5 border border-slate-700 rounded-xl bg-slate-800/90 text-white mt-6 shadow-md">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-base font-bold text-emerald-400">
          Update Sistem Aplikasi (Upload ZIP Offline)
        </h3>
        <span className="text-xs px-2 py-0.5 rounded bg-slate-700 text-slate-300">
          Tanpa Internet
        </span>
      </div>

      <p className="text-xs text-slate-300 mb-4 leading-relaxed">
        Unggah file <code className="text-amber-300 bg-slate-900 px-1.5 py-0.5 rounded">dist.zip</code> hasil build terbaru untuk memperbarui tampilan atau fitur aplikasi di TV/STB tanpa perlu menginstal ulang file APK.
      </p>

      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <input
          type="file"
          accept=".zip,application/zip"
          onChange={handleFileChange}
          disabled={loading}
          className="block w-full text-xs text-slate-300 bg-slate-900/80 border border-slate-700 rounded-lg cursor-pointer file:mr-3 file:py-2.5 file:px-4 file:rounded-l-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-600 file:text-white hover:file:bg-emerald-700 disabled:opacity-50"
        />

        <button
          type="button"
          onClick={handleUpload}
          disabled={loading || !file}
          className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-600 disabled:cursor-not-allowed rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
        >
          {loading ? 'Memproses...' : 'Upload & Pasang'}
        </button>
      </div>

      {status && (
        <div
          className={`mt-3 p-3 rounded-lg text-xs font-medium ${
            isError
              ? 'bg-red-950/80 text-red-300 border border-red-800/60'
              : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/60'
          }`}
        >
          {status}
        </div>
      )}
    </div>
  );
}

export default ManualUpdateUploader;
