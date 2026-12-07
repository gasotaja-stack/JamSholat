import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  AccountMutationPayload,
  AccountPermissions,
  AccountRole,
  AdminAccount,
  PERMISSION_ITEMS,
  ROLE_META,
  getPresetPermissions,
} from '../types/accounts';
import { AdminConnectionChannel, BleConnectionState, bleAdminSession } from '../utils/bleAdmin';
import { listAccountsViaWifi, mutateAccountsViaWifi } from '../utils/configStorage';

interface AccountManagerPanelProps {
  currentUser: AdminAccount | null;
  activeChannel: AdminConnectionChannel;
  bleState: BleConnectionState;
  adminOnlyApp: boolean;
  onNotice: (message: string) => void;
}

const ROLE_OPTIONS: AccountRole[] = ['super_admin', 'operator', 'bendahara', 'custom'];

export const AccountManagerPanel: React.FC<AccountManagerPanelProps> = ({
  currentUser,
  activeChannel,
  bleState,
  adminOnlyApp,
  onNotice,
}) => {
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [newRole, setNewRole] = useState<AccountRole>('operator');
  const [newPerms, setNewPerms] = useState<AccountPermissions>(() =>
    getPresetPermissions('operator')
  );
  const [saving, setSaving] = useState(false);

  // Edit existing account state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPass, setShowEditPass] = useState(false);
  const [editRole, setEditRole] = useState<AccountRole>('operator');
  const [editPerms, setEditPerms] = useState<AccountPermissions>(() =>
    getPresetPermissions('operator')
  );

  // Reset confirmation
  const [confirmReset, setConfirmReset] = useState(false);

  const useBleTransport =
    activeChannel === 'ble' && bleState.connected && bleState.authenticated;

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErrorText('');
    try {
      const list = useBleTransport
        ? await bleAdminSession.listAccountsViaBle()
        : await listAccountsViaWifi();
      setAccounts(list);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Gagal memuat daftar akun dari database STB.'
      );
    } finally {
      setLoading(false);
    }
  }, [useBleTransport]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const executeMutation = async (
    payload: AccountMutationPayload,
    successMessage: string
  ): Promise<boolean> => {
    setSaving(true);
    setErrorText('');
    try {
      const updated = useBleTransport
        ? await bleAdminSession.mutateAccountsViaBle(payload)
        : await mutateAccountsViaWifi(payload);
      setAccounts(updated);
      onNotice(successMessage);
      return true;
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Gagal memperbarui database akun STB.'
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = newUsername.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (cleanUser.length < 3) {
      setErrorText('Username minimal 3 karakter (huruf kecil, angka, titik, atau strip).');
      return;
    }
    if (newPassword.trim().length < 4) {
      setErrorText('Password / PIN minimal 4 karakter.');
      return;
    }
    const ok = await executeMutation(
      {
        action: 'create',
        displayName: newDisplayName.trim() || cleanUser,
        username: cleanUser,
        password: newPassword.trim(),
        role: newRole,
        permissions: newRole === 'custom' ? newPerms : getPresetPermissions(newRole),
        enabled: true,
      },
      `Akun "${cleanUser}" (${ROLE_META[newRole].label}) berhasil ditambahkan & disinkronkan ke database STB.`
    );
    if (ok) {
      setNewDisplayName('');
      setNewUsername('');
      setNewPassword('');
      setNewRole('operator');
      setNewPerms(getPresetPermissions('operator'));
      setShowCreateForm(false);
    }
  };

  const startEditing = (acc: AdminAccount) => {
    if (editingId === acc.id) {
      setEditingId(null);
      return;
    }
    setEditingId(acc.id);
    setEditDisplayName(acc.displayName);
    setEditUsername(acc.username);
    setEditPassword('');
    setEditRole(acc.role);
    setEditPerms({ ...acc.permissions });
    setErrorText('');
  };

  const handleSaveEdit = async (acc: AdminAccount) => {
    const ok = await executeMutation(
      {
        action: 'update',
        id: acc.id,
        displayName: editDisplayName.trim() || acc.username,
        username: editUsername.trim().toLowerCase(),
        password: editPassword.trim() || undefined,
        role: editRole,
        permissions: editRole === 'custom' ? editPerms : getPresetPermissions(editRole),
      },
      `Akun "${editUsername.trim().toLowerCase()}" berhasil diperbarui di database STB.`
    );
    if (ok) {
      setEditingId(null);
      setEditPassword('');
    }
  };

  const handleToggleEnabled = async (acc: AdminAccount) => {
    await executeMutation(
      {
        action: 'update',
        id: acc.id,
        enabled: !acc.enabled,
      },
      `Akun "${acc.username}" ${!acc.enabled ? 'diaktifkan' : 'dinonaktifkan'} di STB.`
    );
  };

  const handleDelete = async (acc: AdminAccount) => {
    await executeMutation(
      {
        action: 'delete',
        id: acc.id,
      },
      `Akun "${acc.username}" dihapus dari database STB.`
    );
  };

  const handleResetAllAccounts = async () => {
    const ok = await executeMutation(
      { action: 'reset_default' },
      'Database akun STB dikembalikan ke default (username: admin, password: PIN STB).'
    );
    if (ok) {
      setConfirmReset(false);
    }
  };

  return (
    <section className="space-y-6 max-w-3xl">
      {/* Header & Action Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
            <Shield className="w-4 h-4" />
            Manajemen Akun Pengurus Masjid (Database STB)
          </h3>
          <p className="text-xs text-stone-400 leading-relaxed">
            Tambah atau atur hak akses akun pengurus (Super Admin, Operator/Takmir, Bendahara, atau
            Custom). Seluruh akun tersimpan aman (password ter-hash SHA-256) di database STB dan
            berlaku untuk login lewat <strong>Bluetooth BLE maupun Wi-Fi</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadAccounts}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-stone-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v);
              setErrorText('');
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {showCreateForm ? 'Tutup Form' : 'Tambah Akun'}
          </button>
        </div>
      </div>

      {errorText && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800/60 text-xs text-rose-200">
          {errorText}
        </div>
      )}

      {/* FORM TAMBAH AKUN BARU */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateAccount}
          className="p-4 sm:p-5 rounded-xl bg-[#07110E] border border-emerald-700/70 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              Tambah Akun Pengurus Baru
            </h4>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="p-1 rounded hover:bg-white/10 text-stone-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">Nama Pengurus</span>
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Mis. Ust. Hasan (Bendahara)"
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">Username Login</span>
              <input
                type="text"
                value={newUsername}
                onChange={(e) =>
                  setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
                }
                placeholder="mis. bendahara"
                required
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">Password / PIN (min. 4)</span>
              <div className="relative">
                <input
                  type={showNewPass ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 4 karakter"
                  required
                  className="w-full px-3 py-2 pr-8 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                >
                  {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </label>
          </div>

          {/* Role Selector */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-stone-300 block">Kategori / Role Akses</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ROLE_OPTIONS.map((r) => {
                const active = newRole === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setNewRole(r);
                      setNewPerms(getPresetPermissions(r));
                    }}
                    className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-900/60 border-emerald-400 text-white'
                        : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-emerald-700'
                    }`}
                  >
                    <p className="text-xs font-semibold">{ROLE_META[r].label}</p>
                    <p className="text-[11px] text-stone-400 mt-0.5 leading-snug">
                      {ROLE_META[r].shortDesc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Permission Checklist */}
          {newRole === 'custom' && (
            <div className="p-3 rounded-lg bg-[#0B1714] border border-violet-800/50 space-y-2">
              <span className="text-xs font-semibold text-violet-300 block">
                Checklist Izin Menu (Custom)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {PERMISSION_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start gap-2 p-2 rounded-lg bg-[#07110E] border border-emerald-900/50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={newPerms[item.key]}
                      onChange={(e) =>
                        setNewPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="mt-0.5 accent-violet-400 cursor-pointer"
                    />
                    <span className="text-[11px] leading-tight">
                      <strong className="text-stone-200 block">{item.label}</strong>
                      <span className="text-stone-400">{item.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-stone-300 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan ke STB...' : 'Simpan Akun ke STB'}
            </button>
          </div>
        </form>
      )}

      {/* DAFTAR AKUN DI DATABASE STB */}
      <div className="space-y-2.5">
        {loading && accounts.length === 0 ? (
          <p className="text-xs text-stone-400">Memuat database akun dari STB...</p>
        ) : accounts.length === 0 ? (
          <p className="text-xs text-stone-400">
            Belum ada data akun terbaca. Pastikan STB sudah terhubung (Wi-Fi atau BLE) lalu klik
            Segarkan.
          </p>
        ) : (
          accounts.map((acc) => {
            const isSelf = currentUser?.id === acc.id;
            const isEditing = editingId === acc.id;
            const grantedLabels = PERMISSION_ITEMS.filter((p) => acc.permissions[p.key]).map(
              (p) => p.label
            );

            return (
              <div
                key={acc.id}
                className={`p-3.5 rounded-xl border space-y-3 ${
                  acc.enabled
                    ? 'bg-[#07110E] border-emerald-900/70'
                    : 'bg-[#07110E]/60 border-stone-800 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">{acc.displayName}</span>
                      <code className="text-[11px] text-stone-400 bg-black/30 px-1.5 py-0.5 rounded">
                        @{acc.username}
                      </code>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ROLE_META[acc.role].badgeClass}`}
                      >
                        {ROLE_META[acc.role].label}
                      </span>
                      {!acc.enabled && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-800">
                          Nonaktif
                        </span>
                      )}
                      {isSelf && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/60">
                          Sedang Login
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-400">
                      Akses: {grantedLabels.length > 0 ? grantedLabels.join(' · ') : 'Tidak ada izin'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditing(acc)}
                      title="Edit role, izin, atau password"
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-amber-300" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(acc)}
                      disabled={saving}
                      title={acc.enabled ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-stone-300 cursor-pointer"
                    >
                      {acc.enabled ? (
                        <UserX className="w-3.5 h-3.5 text-amber-300" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(acc)}
                      disabled={saving}
                      title="Hapus akun"
                      className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Edit Panel */}
                {isEditing && (
                  <div className="pt-3 border-t border-emerald-900/50 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-stone-400">Nama Pengurus</span>
                        <input
                          type="text"
                          value={editDisplayName}
                          onChange={(e) => setEditDisplayName(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-stone-400">Username</span>
                        <input
                          type="text"
                          value={editUsername}
                          onChange={(e) =>
                            setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-stone-400 flex items-center gap-1">
                          <KeyRound className="w-3 h-3 text-amber-300" />
                          Password Baru (kosongkan jika tetap)
                        </span>
                        <div className="relative">
                          <input
                            type={showEditPass ? 'text' : 'password'}
                            value={editPassword}
                            onChange={(e) => setEditPassword(e.target.value)}
                            placeholder="Kosong = tidak diubah"
                            className="w-full px-2.5 py-1.5 pr-8 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEditPass((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 cursor-pointer"
                          >
                            {showEditPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {ROLE_OPTIONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setEditRole(r);
                            setEditPerms(getPresetPermissions(r));
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                            editRole === r
                              ? 'bg-emerald-800 border-emerald-400 text-white'
                              : 'bg-[#0B1714] border-emerald-900/60 text-stone-400 hover:text-white'
                          }`}
                        >
                          {ROLE_META[r].label}
                        </button>
                      ))}
                    </div>

                    {editRole === 'custom' && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-lg bg-[#0B1714] border border-violet-800/50">
                        {PERMISSION_ITEMS.map((item) => (
                          <label key={item.key} className="flex items-center gap-2 text-xs text-stone-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editPerms[item.key]}
                              onChange={(e) =>
                                setEditPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                              }
                              className="accent-violet-400 cursor-pointer"
                            />
                            {item.label}
                          </label>
                        ))}
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-stone-300 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(acc)}
                        disabled={saving}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Simpan Perubahan
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* RESET DARURAT AKUN DEFAULT */}
      <div className="pt-4 border-t border-emerald-900/50 space-y-2.5">
        <h4 className="text-xs font-semibold text-rose-400">
          Reset Darurat Database Akun {!adminOnlyApp ? '(Layar STB)' : ''}
        </h4>
        <p className="text-xs text-stone-400">
          Mengembalikan seluruh akun di STB ke 1 akun awal (<code className="text-amber-300">admin</code> /
          password sesuai PIN STB default <code className="text-amber-300">1234</code>).
        </p>
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-xs font-medium text-rose-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Akun ke Default
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-lg bg-rose-950/40 border border-rose-800/60">
            <span className="text-xs text-rose-200">
              Yakin hapus semua akun tambahan dan kembalikan ke akun <code>admin</code>?
            </span>
            <button
              type="button"
              onClick={handleResetAllAccounts}
              disabled={saving}
              className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
            >
              Ya, Reset Akun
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
  );
};
