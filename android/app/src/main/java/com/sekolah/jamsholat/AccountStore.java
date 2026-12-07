package com.sekolah.jamsholat;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Database akun pengurus masjid lokal di STB (disimpan terpisah dari config_json agar
 * tidak ikut bocor saat ekspor backup JSON). Password disimpan dalam bentuk SHA-256 + salt.
 * Mendukung 3 role bawaan (super_admin, operator, bendahara) + custom permissions.
 */
public final class AccountStore {
    private static final String TAG = "AccountStore";
    private static final String PREFS_NAME = "JamSholatAccountsPrefs";
    private static final String KEY_ACCOUNTS_JSON = "accounts_json";
    private static final String CONFIG_PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_CONFIG_JSON = "config_json";

    public static final String ROLE_SUPER_ADMIN = "super_admin";
    public static final String ROLE_OPERATOR = "operator";
    public static final String ROLE_BENDAHARA = "bendahara";
    public static final String ROLE_CUSTOM = "custom";

    private static final long SESSION_TTL_MS = 12L * 60L * 60L * 1000L; // 12 jam
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private static final Map<String, SessionRecord> ACTIVE_SESSIONS = new HashMap<>();

    public static final class Permissions {
        public final boolean display;
        public final boolean location;
        public final boolean adzan;
        public final boolean content;
        public final boolean finance;
        public final boolean scheduled;
        public final boolean remote;
        public final boolean backup;
        public final boolean accounts;

        public Permissions(
                boolean display,
                boolean location,
                boolean adzan,
                boolean content,
                boolean finance,
                boolean scheduled,
                boolean remote,
                boolean backup,
                boolean accounts
        ) {
            this.display = display;
            this.location = location;
            this.adzan = adzan;
            this.content = content;
            this.finance = finance;
            this.scheduled = scheduled;
            this.remote = remote;
            this.backup = backup;
            this.accounts = accounts;
        }

        public boolean isFullAccess() {
            return display && location && adzan && content && finance && scheduled && remote && backup && accounts;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("display", display);
                obj.put("location", location);
                obj.put("adzan", adzan);
                obj.put("content", content);
                obj.put("finance", finance);
                obj.put("scheduled", scheduled);
                obj.put("remote", remote);
                obj.put("backup", backup);
                obj.put("accounts", accounts);
            } catch (Exception ignored) {
            }
            return obj;
        }

        public static Permissions forRole(String role, JSONObject customObj) {
            if (ROLE_SUPER_ADMIN.equals(role)) {
                return new Permissions(true, true, true, true, true, true, true, true, true);
            }
            if (ROLE_BENDAHARA.equals(role)) {
                return new Permissions(false, false, false, false, true, false, false, false, false);
            }
            if (ROLE_OPERATOR.equals(role)) {
                return new Permissions(false, false, false, true, false, true, false, false, false);
            }
            // ROLE_CUSTOM
            if (customObj == null) {
                return new Permissions(false, false, false, true, false, false, false, false, false);
            }
            return new Permissions(
                    customObj.optBoolean("display", false),
                    customObj.optBoolean("location", false),
                    customObj.optBoolean("adzan", false),
                    customObj.optBoolean("content", false),
                    customObj.optBoolean("finance", false),
                    customObj.optBoolean("scheduled", false),
                    customObj.optBoolean("remote", false),
                    customObj.optBoolean("backup", false),
                    customObj.optBoolean("accounts", false)
            );
        }
    }

    public static final class Account {
        public final String id;
        public final String username;
        public final String displayName;
        public final String role;
        public final Permissions permissions;
        public final String salt;
        public final String passwordHash;
        public final boolean enabled;
        public final long createdAt;

        public Account(
                String id,
                String username,
                String displayName,
                String role,
                Permissions permissions,
                String salt,
                String passwordHash,
                boolean enabled,
                long createdAt
        ) {
            this.id = id;
            this.username = username;
            this.displayName = displayName;
            this.role = role;
            this.permissions = permissions;
            this.salt = salt;
            this.passwordHash = passwordHash;
            this.enabled = enabled;
            this.createdAt = createdAt;
        }

        public JSONObject toPublicJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("username", username);
                obj.put("displayName", displayName);
                obj.put("role", role);
                obj.put("permissions", permissions.toJson());
                obj.put("enabled", enabled);
                obj.put("createdAt", createdAt);
            } catch (Exception ignored) {
            }
            return obj;
        }

        public JSONObject toStorageJson() {
            JSONObject obj = toPublicJson();
            try {
                obj.put("salt", salt);
                obj.put("passwordHash", passwordHash);
            } catch (Exception ignored) {
            }
            return obj;
        }

        public static Account fromStorageJson(JSONObject obj) {
            if (obj == null) return null;
            String id = obj.optString("id", "").trim();
            String username = sanitizeUsername(obj.optString("username", ""));
            String salt = obj.optString("salt", "");
            String hash = obj.optString("passwordHash", "");
            if (id.isEmpty() || username.isEmpty() || salt.isEmpty() || hash.isEmpty()) {
                return null;
            }
            String role = normalizeRole(obj.optString("role", ROLE_OPERATOR));
            String displayName = obj.optString("displayName", username).trim();
            if (displayName.isEmpty()) displayName = username;
            Permissions perms = Permissions.forRole(role, obj.optJSONObject("permissions"));
            boolean enabled = obj.optBoolean("enabled", true);
            long createdAt = obj.optLong("createdAt", System.currentTimeMillis());
            return new Account(id, username, displayName, role, perms, salt, hash, enabled, createdAt);
        }
    }

    private static final class SessionRecord {
        final String accountId;
        long expiresAt;

        SessionRecord(String accountId, long expiresAt) {
            this.accountId = accountId;
            this.expiresAt = expiresAt;
        }
    }

    private AccountStore() {}

    public static String normalizeRole(String rawRole) {
        if (ROLE_SUPER_ADMIN.equals(rawRole)
                || ROLE_OPERATOR.equals(rawRole)
                || ROLE_BENDAHARA.equals(rawRole)
                || ROLE_CUSTOM.equals(rawRole)) {
            return rawRole;
        }
        return ROLE_OPERATOR;
    }

    public static String sanitizeUsername(String raw) {
        if (raw == null) return "";
        String cleaned = raw.trim().toLowerCase().replaceAll("[^a-z0-9._-]", "");
        return cleaned.length() > 24 ? cleaned.substring(0, 24) : cleaned;
    }

    public static String generateRandomHex(int numBytes) {
        byte[] bytes = new byte[numBytes];
        SECURE_RANDOM.nextBytes(bytes);
        return bytesToHex(bytes);
    }

    public static String hashPassword(String salt, String plainPassword) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((salt + ":" + plainPassword).getBytes(StandardCharsets.UTF_8));
            return bytesToHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 tidak tersedia", e);
        }
    }

    public static boolean verifyPassword(String salt, String expectedHash, String suppliedPassword) {
        if (salt == null || expectedHash == null || suppliedPassword == null) {
            return false;
        }
        String candidate = hashPassword(salt, suppliedPassword);
        return constantTimeEquals(expectedHash, candidate);
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) {
            return false;
        }
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }

    private static String bytesToHex(byte[] bytes) {
        char[] hex = new char[bytes.length * 2];
        final char[] digits = "0123456789abcdef".toCharArray();
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            hex[i * 2] = digits[v >>> 4];
            hex[i * 2 + 1] = digits[v & 0x0F];
        }
        return new String(hex);
    }

    // --- Field sets for server-side RBAC enforcement on config_json ---
    private static final Set<String> DISPLAY_FIELDS = new HashSet<>(Arrays.asList(
            "mosqueName", "mosqueSubtitle", "mosqueAddress", "theme", "colorMode",
            "glassOpacity", "accentColor", "customColors", "uiFont", "clockFont", "arabicFont",
            "layout", "showSeconds", "showImsak",
            "showDhuha", "adminBarMode", "visiblePrayers", "clockScale",
            "headerSize", "prayerTimeSize", "runningTextSize", "showWeatherWidget"
    ));
    private static final Set<String> LOCATION_FIELDS = new HashSet<>(Arrays.asList(
            "cityId", "locationName", "lat", "lng", "tz", "calcMethod",
            "hijriOffset", "dhuhaMode", "dhuhaManualTime",
            "prayerTimeModes", "prayerManualTimes", "corrections"
    ));
    private static final Set<String> ADZAN_FIELDS = new HashSet<>(Arrays.asList(
            "adzanDurationMinutes", "iqomahMinutes", "sholatDurationMinutes",
            "khutbahDurationMinutes", "soundEnabled", "customAudioDataUrl", "customAudioName"
    ));
    private static final Set<String> CONTENT_FIELDS = new HashSet<>(Arrays.asList(
            "runningTexts", "runningTextSpeed", "slideDurationMode", "slideDurationSeconds",
            "slideDurations", "slideTransition", "slideOrder", "showQuotesSlide",
            "showVideosSlide", "showHolidaysSlide", "showPhotoOnlySlide", "wallpapers",
            "videoSlides", "youtubeLiveEnabled", "youtubeLiveMuted", "youtubeLiveUrl",
            "quotes", "friday", "imamSchedule"
    ));
    private static final Set<String> FINANCE_FIELDS = new HashSet<>(Arrays.asList("finance"));
    private static final Set<String> SCHEDULED_FIELDS = new HashSet<>(Arrays.asList(
            "scheduledMedia", "remotePlayCommand"
    ));
    private static final Set<String> REMOTE_FIELDS = new HashSet<>(Arrays.asList(
            "bleAdminEnabled", "bleDeviceName", "bleAdminPin",
            "customServerPortEnabled", "customServerPort", "restrictWebBrowserAccess"
    ));

    public static Set<String> allowedConfigKeysFor(Permissions perms) {
        Set<String> allowed = new HashSet<>();
        if (perms == null) return allowed;
        if (perms.display) allowed.addAll(DISPLAY_FIELDS);
        if (perms.location) allowed.addAll(LOCATION_FIELDS);
        if (perms.adzan) allowed.addAll(ADZAN_FIELDS);
        if (perms.content) allowed.addAll(CONTENT_FIELDS);
        if (perms.finance) allowed.addAll(FINANCE_FIELDS);
        if (perms.scheduled) allowed.addAll(SCHEDULED_FIELDS);
        if (perms.remote) allowed.addAll(REMOTE_FIELDS);
        return allowed;
    }

    /**
     * Menggabungkan perubahan konfigurasi dari klien dengan konfigurasi tersimpan di STB
     * sambil menyaring hanya field yang diizinkan oleh role/permission akun yang login.
     */
    public static String mergeAllowedConfig(String currentConfigJson, String incomingConfigJson, Permissions perms)
            throws Exception {
        JSONObject incoming = new JSONObject(incomingConfigJson != null ? incomingConfigJson : "{}");
        if (perms != null && perms.isFullAccess()) {
            return incoming.toString();
        }

        JSONObject base;
        try {
            base = new JSONObject(
                    currentConfigJson != null && !currentConfigJson.trim().isEmpty()
                            ? currentConfigJson
                            : "{}"
            );
        } catch (Exception e) {
            base = new JSONObject();
        }

        Set<String> allowedKeys = allowedConfigKeysFor(perms);
        // Jika base STB masih kosong (belum pernah simpan sama sekali), jadikan incoming sebagai basis awal
        // tetapi tetap blokir field remote/keamanan jika tidak punya izin remote
        if (base.length() == 0) {
            for (String key : REMOTE_FIELDS) {
                if (!allowedKeys.contains(key)) {
                    incoming.remove(key);
                }
            }
            return incoming.toString();
        }

        for (String key : allowedKeys) {
            if (incoming.has(key)) {
                base.put(key, incoming.get(key));
            }
        }
        return base.toString();
    }

    // --- Persistence & Account CRUD on Android STB ---

    public static synchronized List<Account> loadAccounts(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ACCOUNTS_JSON, "");
        List<Account> list = new ArrayList<>();
        if (raw != null && !raw.trim().isEmpty()) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    Account acc = Account.fromStorageJson(arr.optJSONObject(i));
                    if (acc != null) {
                        list.add(acc);
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Gagal membaca database akun STB, akan seed ulang default", e);
            }
        }

        if (list.isEmpty()) {
            list = seedDefaultAccounts(context);
            saveAccounts(context, list);
        }
        return list;
    }

    private static List<Account> seedDefaultAccounts(Context context) {
        SharedPreferences cfgPrefs = context.getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE);
        BleProtocol.BleSettings bleSettings = BleProtocol.extractBleSettings(
                cfgPrefs.getString(KEY_CONFIG_JSON, "{}")
        );
        String initialPass = bleSettings.pin; // default "1234"
        String salt = generateRandomHex(16);
        Account defaultAdmin = new Account(
                "acc-admin-default",
                "admin",
                "Super Admin DKM",
                ROLE_SUPER_ADMIN,
                Permissions.forRole(ROLE_SUPER_ADMIN, null),
                salt,
                hashPassword(salt, initialPass),
                true,
                System.currentTimeMillis()
        );
        List<Account> list = new ArrayList<>();
        list.add(defaultAdmin);
        return list;
    }

    private static void saveAccounts(Context context, List<Account> accounts) {
        JSONArray arr = new JSONArray();
        for (Account acc : accounts) {
            arr.put(acc.toStorageJson());
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_ACCOUNTS_JSON, arr.toString()).apply();
    }

    public static synchronized JSONArray listAccountsPublicJson(Context context) {
        List<Account> accounts = loadAccounts(context);
        JSONArray arr = new JSONArray();
        for (Account acc : accounts) {
            arr.put(acc.toPublicJson());
        }
        return arr;
    }

    public static synchronized Account authenticateCredentials(Context context, String username, String password) {
        String cleanUser = sanitizeUsername(username);
        String cleanPass = password != null ? password.trim() : "";
        if (cleanUser.isEmpty() || cleanPass.isEmpty()) {
            return null;
        }
        for (Account acc : loadAccounts(context)) {
            if (acc.enabled && acc.username.equals(cleanUser)
                    && verifyPassword(acc.salt, acc.passwordHash, cleanPass)) {
                return acc;
            }
        }
        return null;
    }

    /**
     * Kompatibilitas mundur: jika klien lama hanya mengirim PIN (tanpa username),
     * cocokkan terhadap PIN STB atau akun Super Admin aktif.
     */
    public static synchronized Account authenticateLegacyPin(Context context, String suppliedPin) {
        String cleanPin = suppliedPin != null ? suppliedPin.trim() : "";
        if (cleanPin.isEmpty()) return null;

        SharedPreferences cfgPrefs = context.getSharedPreferences(CONFIG_PREFS_NAME, Context.MODE_PRIVATE);
        BleProtocol.BleSettings bleSettings = BleProtocol.extractBleSettings(
                cfgPrefs.getString(KEY_CONFIG_JSON, "{}")
        );
        List<Account> accounts = loadAccounts(context);
        if (bleSettings.pin.equals(cleanPin)) {
            for (Account acc : accounts) {
                if (acc.enabled && ROLE_SUPER_ADMIN.equals(acc.role)) {
                    return acc;
                }
            }
        }
        for (Account acc : accounts) {
            if (acc.enabled && ROLE_SUPER_ADMIN.equals(acc.role)
                    && verifyPassword(acc.salt, acc.passwordHash, cleanPin)) {
                return acc;
            }
        }
        return null;
    }

    public static synchronized String createSession(Account account) {
        String token = generateRandomHex(24);
        ACTIVE_SESSIONS.put(token, new SessionRecord(account.id, System.currentTimeMillis() + SESSION_TTL_MS));
        return token;
    }

    public static synchronized Account resolveSession(Context context, String token) {
        if (token == null || token.trim().isEmpty()) return null;
        SessionRecord rec = ACTIVE_SESSIONS.get(token.trim());
        long now = System.currentTimeMillis();
        if (rec == null) return null;
        if (rec.expiresAt < now) {
            ACTIVE_SESSIONS.remove(token.trim());
            return null;
        }
        for (Account acc : loadAccounts(context)) {
            if (acc.id.equals(rec.accountId) && acc.enabled) {
                rec.expiresAt = now + SESSION_TTL_MS;
                return acc;
            }
        }
        ACTIVE_SESSIONS.remove(token.trim());
        return null;
    }

    public static synchronized void revokeSession(String token) {
        if (token != null) {
            ACTIVE_SESSIONS.remove(token.trim());
        }
    }

    private static void revokeSessionsForAccount(String accountId) {
        List<String> toRemove = new ArrayList<>();
        for (Map.Entry<String, SessionRecord> entry : ACTIVE_SESSIONS.entrySet()) {
            if (entry.getValue().accountId.equals(accountId)) {
                toRemove.add(entry.getKey());
            }
        }
        for (String key : toRemove) {
            ACTIVE_SESSIONS.remove(key);
        }
    }

    private static int countActiveSuperAdmins(List<Account> accounts, String excludeId) {
        int count = 0;
        for (Account acc : accounts) {
            if (acc.id.equals(excludeId)) continue;
            if (acc.enabled && ROLE_SUPER_ADMIN.equals(acc.role) && acc.permissions.accounts) {
                count++;
            }
        }
        return count;
    }

    /**
     * Memproses operasi CRUD manajemen akun (create, update, delete, reset_default).
     * Melempar IllegalArgumentException dengan pesan ramah bila input tidak valid.
     */
    public static synchronized JSONArray mutateAccounts(Context context, JSONObject request) {
        if (request == null) {
            throw new IllegalArgumentException("Permintaan manajemen akun kosong.");
        }
        String action = request.optString("action", "").trim();
        List<Account> accounts = loadAccounts(context);

        if ("reset_default".equals(action)) {
            ACTIVE_SESSIONS.clear();
            List<Account> resetList = seedDefaultAccounts(context);
            saveAccounts(context, resetList);
            return listAccountsPublicJson(context);
        }

        if ("create".equals(action)) {
            String username = sanitizeUsername(request.optString("username", ""));
            String displayName = request.optString("displayName", "").trim();
            String password = request.optString("password", "").trim();
            String role = normalizeRole(request.optString("role", ROLE_OPERATOR));

            if (username.length() < 3) {
                throw new IllegalArgumentException("Username minimal 3 karakter (huruf kecil, angka, titik, atau strip).");
            }
            if (password.length() < 4 || password.length() > 32) {
                throw new IllegalArgumentException("Password / PIN minimal 4 karakter dan maksimal 32 karakter.");
            }
            for (Account existing : accounts) {
                if (existing.username.equals(username)) {
                    throw new IllegalArgumentException("Username \"" + username + "\" sudah digunakan.");
                }
            }
            if (displayName.isEmpty()) {
                displayName = username;
            }
            Permissions perms = Permissions.forRole(role, request.optJSONObject("permissions"));
            String salt = generateRandomHex(16);
            Account created = new Account(
                    "acc-" + System.currentTimeMillis() + "-" + generateRandomHex(3),
                    username,
                    displayName,
                    role,
                    perms,
                    salt,
                    hashPassword(salt, password),
                    request.optBoolean("enabled", true),
                    System.currentTimeMillis()
            );
            accounts.add(created);
            saveAccounts(context, accounts);
            return listAccountsPublicJson(context);
        }

        if ("update".equals(action)) {
            String id = request.optString("id", "").trim();
            int targetIdx = -1;
            for (int i = 0; i < accounts.size(); i++) {
                if (accounts.get(i).id.equals(id)) {
                    targetIdx = i;
                    break;
                }
            }
            if (targetIdx < 0) {
                throw new IllegalArgumentException("Akun tidak ditemukan.");
            }

            Account prev = accounts.get(targetIdx);
            String nextUsername = request.has("username")
                    ? sanitizeUsername(request.optString("username", prev.username))
                    : prev.username;
            if (nextUsername.length() < 3) {
                throw new IllegalArgumentException("Username minimal 3 karakter.");
            }
            for (Account other : accounts) {
                if (!other.id.equals(prev.id) && other.username.equals(nextUsername)) {
                    throw new IllegalArgumentException("Username \"" + nextUsername + "\" sudah dipakai akun lain.");
                }
            }

            String nextDisplayName = request.has("displayName")
                    ? request.optString("displayName", prev.displayName).trim()
                    : prev.displayName;
            if (nextDisplayName.isEmpty()) nextDisplayName = nextUsername;

            String nextRole = request.has("role")
                    ? normalizeRole(request.optString("role", prev.role))
                    : prev.role;
            Permissions nextPerms = request.has("role") || request.has("permissions")
                    ? Permissions.forRole(nextRole, request.optJSONObject("permissions"))
                    : prev.permissions;
            boolean nextEnabled = request.has("enabled")
                    ? request.optBoolean("enabled", prev.enabled)
                    : prev.enabled;

            boolean stillSuperAdmin = nextEnabled && ROLE_SUPER_ADMIN.equals(nextRole) && nextPerms.accounts;
            if (!stillSuperAdmin && countActiveSuperAdmins(accounts, prev.id) == 0) {
                throw new IllegalArgumentException("Harus tersisa minimal 1 akun Super Admin yang aktif.");
            }

            String nextSalt = prev.salt;
            String nextHash = prev.passwordHash;
            String newPassword = request.optString("password", "").trim();
            boolean passwordChanged = false;
            if (!newPassword.isEmpty()) {
                if (newPassword.length() < 4 || newPassword.length() > 32) {
                    throw new IllegalArgumentException("Password / PIN baru minimal 4 karakter.");
                }
                nextSalt = generateRandomHex(16);
                nextHash = hashPassword(nextSalt, newPassword);
                passwordChanged = true;
            }

            Account updated = new Account(
                    prev.id,
                    nextUsername,
                    nextDisplayName,
                    nextRole,
                    nextPerms,
                    nextSalt,
                    nextHash,
                    nextEnabled,
                    prev.createdAt
            );
            accounts.set(targetIdx, updated);
            saveAccounts(context, accounts);
            if (!nextEnabled || passwordChanged) {
                revokeSessionsForAccount(prev.id);
            }
            return listAccountsPublicJson(context);
        }

        if ("delete".equals(action)) {
            String id = request.optString("id", "").trim();
            int targetIdx = -1;
            for (int i = 0; i < accounts.size(); i++) {
                if (accounts.get(i).id.equals(id)) {
                    targetIdx = i;
                    break;
                }
            }
            if (targetIdx < 0) {
                throw new IllegalArgumentException("Akun tidak ditemukan.");
            }
            if (countActiveSuperAdmins(accounts, id) == 0) {
                throw new IllegalArgumentException("Tidak dapat menghapus akun Super Admin terakhir.");
            }
            accounts.remove(targetIdx);
            saveAccounts(context, accounts);
            revokeSessionsForAccount(id);
            return listAccountsPublicJson(context);
        }

        throw new IllegalArgumentException("Aksi manajemen akun tidak dikenali: " + action);
    }
}
