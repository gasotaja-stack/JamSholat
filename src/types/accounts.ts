export type AccountRole = 'super_admin' | 'operator' | 'bendahara' | 'custom';

export interface AccountPermissions {
  display: boolean;
  location: boolean;
  adzan: boolean;
  content: boolean;
  finance: boolean;
  scheduled: boolean;
  remote: boolean;
  backup: boolean;
  accounts: boolean;
}

export interface AdminAccount {
  id: string;
  username: string;
  displayName: string;
  role: AccountRole;
  permissions: AccountPermissions;
  enabled: boolean;
  createdAt: number;
}

export interface AccountMutationPayload {
  action: 'create' | 'update' | 'delete' | 'reset_default';
  id?: string;
  username?: string;
  displayName?: string;
  password?: string;
  role?: AccountRole;
  permissions?: AccountPermissions;
  enabled?: boolean;
}

export const FULL_PERMISSIONS: AccountPermissions = {
  display: true,
  location: true,
  adzan: true,
  content: true,
  finance: true,
  scheduled: true,
  remote: true,
  backup: true,
  accounts: true,
};

export function getPresetPermissions(role: AccountRole): AccountPermissions {
  switch (role) {
    case 'super_admin':
      return { ...FULL_PERMISSIONS };
    case 'bendahara':
      return {
        display: false,
        location: false,
        adzan: false,
        content: false,
        finance: true,
        scheduled: false,
        remote: false,
        backup: false,
        accounts: false,
      };
    case 'operator':
      return {
        display: false,
        location: false,
        adzan: false,
        content: true,
        finance: false,
        scheduled: true,
        remote: false,
        backup: false,
        accounts: false,
      };
    default:
      return {
        display: false,
        location: false,
        adzan: false,
        content: true,
        finance: false,
        scheduled: false,
        remote: false,
        backup: false,
        accounts: false,
      };
  }
}

export const ROLE_META: Record<
  AccountRole,
  { label: string; shortDesc: string; badgeClass: string }
> = {
  super_admin: {
    label: 'Super Admin',
    shortDesc: 'Akses penuh seluruh pengaturan, koneksi STB, backup, dan manajemen akun.',
    badgeClass: 'bg-amber-900/70 text-amber-200 border-amber-600/60',
  },
  operator: {
    label: 'Operator / Takmir',
    shortDesc: 'Mengatur running text, ayat/hadits, foto, video, jadwal Jumat, imam & media terjadwal.',
    badgeClass: 'bg-sky-900/70 text-sky-200 border-sky-600/60',
  },
  bendahara: {
    label: 'Bendahara',
    shortDesc: 'Khusus memperbarui Laporan Kas Masjid (saldo, pemasukan, pengeluaran & catatan).',
    badgeClass: 'bg-emerald-900/70 text-emerald-200 border-emerald-600/60',
  },
  custom: {
    label: 'Custom',
    shortDesc: 'Pilih secara bebas menu apa saja yang boleh diakses oleh akun ini.',
    badgeClass: 'bg-violet-900/70 text-violet-200 border-violet-600/60',
  },
};

export const PERMISSION_ITEMS: {
  key: keyof AccountPermissions;
  label: string;
  desc: string;
}[] = [
  { key: 'display', label: 'Tampilan & Tema', desc: 'Identitas masjid, tema warna, glass & layout' },
  { key: 'location', label: 'Lokasi & Jadwal', desc: 'Kota, koordinat, metode hisab & koreksi menit' },
  { key: 'adzan', label: 'Adzan & Iqomah', desc: 'Durasi adzan/iqomah/sholat, audio & simulasi' },
  { key: 'content', label: 'Konten & Slide', desc: 'Running text, ayat, foto, video, Jumat & imam' },
  { key: 'finance', label: 'Kas Masjid', desc: 'Laporan keuangan (saldo, pemasukan, pengeluaran)' },
  { key: 'scheduled', label: 'Media Terjadwal', desc: 'Video/suara otomatis + Putar Sekarang / Stop' },
  { key: 'remote', label: 'Server STB & PIN', desc: 'Pengaturan server BLE, nama perangkat & PIN' },
  { key: 'backup', label: 'Backup & Update', desc: 'Ekspor/impor JSON, upload ZIP & reset default' },
  { key: 'accounts', label: 'Manajemen Akun', desc: 'Tambah, edit role, ganti password & hapus akun' },
];

export function normalizeAccount(raw: unknown): AdminAccount | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const username = typeof obj.username === 'string' ? obj.username.trim().toLowerCase() : '';
  if (!id || !username) return null;
  const role: AccountRole =
    obj.role === 'super_admin' ||
    obj.role === 'operator' ||
    obj.role === 'bendahara' ||
    obj.role === 'custom'
      ? obj.role
      : 'operator';
  const preset = getPresetPermissions(role);
  const rawPerms =
    obj.permissions && typeof obj.permissions === 'object'
      ? (obj.permissions as Record<string, unknown>)
      : {};
  const permissions: AccountPermissions =
    role === 'custom'
      ? {
          display: Boolean(rawPerms.display),
          location: Boolean(rawPerms.location),
          adzan: Boolean(rawPerms.adzan),
          content: Boolean(rawPerms.content),
          finance: Boolean(rawPerms.finance),
          scheduled: Boolean(rawPerms.scheduled),
          remote: Boolean(rawPerms.remote),
          backup: Boolean(rawPerms.backup),
          accounts: Boolean(rawPerms.accounts),
        }
      : preset;

  return {
    id,
    username,
    displayName:
      typeof obj.displayName === 'string' && obj.displayName.trim()
        ? obj.displayName.trim()
        : username,
    role,
    permissions,
    enabled: obj.enabled !== false,
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
  };
}
