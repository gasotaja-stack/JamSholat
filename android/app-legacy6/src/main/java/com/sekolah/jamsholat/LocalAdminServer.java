package com.sekolah.jamsholat;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import fi.iki.elonen.NanoHTTPD;

public class LocalAdminServer extends NanoHTTPD {
    private static final String TAG = "LocalAdminServer";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_CONFIG_JSON = "config_json";
    private static final String KEY_USE_CUSTOM_WEB = "use_custom_web";
    private static final String WEB_UPDATE_DIR = "web_update";
    private static final String WEB_STAGING_DIR = "web_update_staging";
    private static final String WEB_BACKUP_DIR = "web_update_backup";
    private static final String MEDIA_UPLOADS_DIR = "media_uploads";
    private static final long MAX_MEDIA_UPLOAD_BYTES = 160L * 1024L * 1024L; // 160 MB max
    private static final int MAX_FAILED_PIN_ATTEMPTS = 5;
    private static final long PIN_LOCKOUT_MS = 30_000L;
    private static final int MAX_PROXY_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
    private static final Set<String> PROXY_ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
            "nominatim.openstreetmap.org",
            "api.open-meteo.com",
            "geocoding-api.open-meteo.com",
            "emsifa.github.io",
            "www.emsifa.com"
    ));

    private static final class PinLockState {
        int failedAttempts;
        long lockedUntilMs;
    }

    private final Context context;
    private final Map<String, PinLockState> pinLockByIp = new HashMap<>();

    public LocalAdminServer(Context context, int port) {
        super(port);
        this.context = context;
    }

    @Override
    public Response serve(IHTTPSession session) {
        String uri = session.getUri();
        if (uri == null || uri.isEmpty()) {
            uri = "/";
        }
        Method method = session.getMethod();

        // 0. Tangani CORS preflight (OPTIONS) untuk endpoint /api/*
        if (Method.OPTIONS.equals(method) && uri.startsWith("/api/")) {
            return withCors(newFixedLengthResponse(Response.Status.NO_CONTENT, MIME_PLAINTEXT, ""));
        }

        // 00. Pembatasan akses browser publik opsional (jika aktif, hanya izinkan layar TV lokal 127.0.0.1 & Aplikasi Jasma Admin)
        if (LanDiscoveryServer.isWebBrowserRestricted(context)
                && !isLocalhostRequest(session)
                && !isJasmaAdminAppRequest(session)) {
            if (uri.startsWith("/api/")) {
                return authErrorResponse(
                        Response.Status.FORBIDDEN,
                        "Akses dari browser publik sedang dibatasi oleh admin masjid. Gunakan Aplikasi Jasma Admin resmi atau atur langsung di TV STB.",
                        "BROWSER_RESTRICTED"
                );
            }
            return buildBrowserRestrictedHtmlResponse();
        }

        // 0a. Proxy HTTPS read-only (khusus host cuaca & wilayah publik) untuk mengatasi CA root Android 6 yang kadaluarsa
        if ("/api/net-proxy".equals(uri) && Method.GET.equals(method)) {
            return handleAllowlistedNetProxy(session);
        }

        // 0b. Login akun (Username + Password/PIN) & verifikasi sesi Wi-Fi / LAN / Wi-Fi Direct
        if (("/api/login".equals(uri) || "/api/auth".equals(uri)) && Method.POST.equals(method)) {
            return handleAuthVerify(session);
        }
        if ("/api/logout".equals(uri) && Method.POST.equals(method)) {
            String token = extractProvidedToken(session);
            if (!token.isEmpty()) {
                AccountStore.revokeSession(token);
            }
            return utf8JsonResponse(Response.Status.OK, "{\"ok\":true}");
        }
        if ("/api/me".equals(uri) && Method.GET.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            try {
                return jsonResponse(Response.Status.OK, new JSONObject()
                        .put("ok", true)
                        .put("user", auth.account.toPublicJson()));
            } catch (Exception e) {
                return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal membaca sesi akun.");
            }
        }
        if ("/api/accounts".equals(uri) && Method.GET.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            if (!auth.account.permissions.accounts) {
                return authErrorResponse(Response.Status.FORBIDDEN, "Hanya Super Admin yang dapat melihat daftar akun.", "FORBIDDEN");
            }
            try {
                return jsonResponse(Response.Status.OK, new JSONObject()
                        .put("ok", true)
                        .put("accounts", AccountStore.listAccountsPublicJson(context)));
            } catch (Exception e) {
                return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal membaca database akun.");
            }
        }
        if ("/api/accounts".equals(uri) && Method.POST.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            if (!auth.account.permissions.accounts) {
                return authErrorResponse(Response.Status.FORBIDDEN, "Hanya Super Admin yang dapat mengelola akun.", "FORBIDDEN");
            }
            try {
                String body = readUtf8Body(session);
                JSONObject reqObj = new JSONObject(body != null && !body.trim().isEmpty() ? body : "{}");
                org.json.JSONArray updated = AccountStore.mutateAccounts(context, reqObj);
                return jsonResponse(Response.Status.OK, new JSONObject()
                        .put("ok", true)
                        .put("accounts", updated));
            } catch (IllegalArgumentException iae) {
                return errorJsonResponse(Response.Status.BAD_REQUEST, iae.getMessage());
            } catch (Exception e) {
                Log.e(TAG, "Gagal mengelola akun STB", e);
                return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal memproses perubahan akun.");
            }
        }

        // 1. Terima simpanan pengaturan dari HP / TV (POST /api/settings)
        // Baca raw bytes secara eksplisit sebagai UTF-8 (NanoHTTPD parseBody memakai US-ASCII jika tanpa charset,
        // yang merusak karakter Arab menjadi U+FFFD '').
        if ("/api/settings".equals(uri) && Method.POST.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            try {
                String jsonBody = readUtf8Body(session);
                if (jsonBody == null || jsonBody.trim().isEmpty()) {
                    jsonBody = "{}";
                }

                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String currentJson = prefs.getString(KEY_CONFIG_JSON, "{}");
                // Validasi JSON & saring hanya field yang diizinkan sesuai role/permission akun yang login
                String mergedJson = AccountStore.mergeAllowedConfig(currentJson, jsonBody, auth.account.permissions);

                prefs.edit().putString(KEY_CONFIG_JSON, mergedJson).apply();

                int nextPort = LanDiscoveryServer.resolveConfiguredHttpPort(context);
                int activePort = getListeningPort();
                boolean portChanged = activePort > 0 && nextPort != activePort;

                if (context instanceof MainActivity) {
                    ((MainActivity) context).reloadWebSettings(mergedJson);
                    if (portChanged) {
                        ((MainActivity) context).scheduleServerPortRestart(nextPort);
                    }
                }

                JSONObject okRes = new JSONObject().put("status", "ok");
                if (portChanged) {
                    okRes.put("portChanged", true).put("newPort", nextPort);
                }
                return jsonResponse(Response.Status.OK, okRes);
            } catch (Exception e) {
                Log.e(TAG, "Gagal menyimpan pengaturan", e);
                return errorJsonResponse(Response.Status.BAD_REQUEST,
                        e.getMessage() != null ? e.getMessage() : "Payload pengaturan tidak valid.");
            }
        }

        // 2. Kirim data pengaturan saat ini ke HP / TV (GET /api/settings)
        if ("/api/settings".equals(uri) && Method.GET.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
            Response res = utf8JsonResponse(Response.Status.OK, savedJson);
            res.addHeader("Cache-Control", "no-store");
            return res;
        }

        // 2b. Info identitas & daftar IP jaringan STB untuk discovery Wi-Fi / LAN / Wi-Fi Direct (GET /api/info)
        if ("/api/info".equals(uri) && Method.GET.equals(method)) {
            JSONObject info = LanDiscoveryServer.buildInfoJson(context);
            try {
                info.put("pinRequired", true);
                info.put("multiAccount", true);
            } catch (Exception ignored) {
            }
            Response res = utf8JsonResponse(Response.Status.OK, info.toString());
            res.addHeader("Cache-Control", "no-store");
            return res;
        }

        // 2c. Upload file media video/audio secara streaming langsung ke penyimpanan STB (POST /api/upload-media)
        if ("/api/upload-media".equals(uri) && Method.POST.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            if (!auth.account.permissions.content && !auth.account.permissions.scheduled) {
                return authErrorResponse(Response.Status.FORBIDDEN, "Akun Anda tidak memiliki izin mengunggah media video/suara.", "FORBIDDEN");
            }
            return handleMediaUpload(session);
        }

        // 2d. Sajikan file media yang diunggah dengan dukungan HTTP Range (GET/HEAD /api/media/<filename>)
        if (uri.startsWith("/api/media/") && (Method.GET.equals(method) || Method.HEAD.equals(method))) {
            String fileName = uri.substring("/api/media/".length());
            return handleServeUploadedMedia(session, fileName, Method.HEAD.equals(method));
        }

        // 2e. Hapus file media dari penyimpanan STB (DELETE /api/media/<filename>)
        if (uri.startsWith("/api/media/") && Method.DELETE.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            if (!auth.account.permissions.content && !auth.account.permissions.scheduled) {
                return authErrorResponse(Response.Status.FORBIDDEN, "Akun Anda tidak memiliki izin menghapus media.", "FORBIDDEN");
            }
            String fileName = uri.substring("/api/media/".length());
            return handleDeleteUploadedMedia(fileName);
        }

        // 3. Endpoint Upload File Update ZIP secara manual (POST /api/upload-update)
        if ("/api/upload-update".equals(uri) && Method.POST.equals(method)) {
            AuthOutcome auth = resolveAuthorizedAccount(session);
            if (auth.errorResponse != null) return auth.errorResponse;
            if (!auth.account.permissions.backup) {
                return authErrorResponse(Response.Status.FORBIDDEN, "Akun Anda tidak memiliki izin memperbarui sistem aplikasi.", "FORBIDDEN");
            }
            File stagingDir = new File(context.getFilesDir(), WEB_STAGING_DIR);
            File backupDir = new File(context.getFilesDir(), WEB_BACKUP_DIR);
            try {
                Map<String, String> files = new HashMap<>();
                session.parseBody(files);
                String tempFilePath = files.get("file");

                if (tempFilePath == null) {
                    return errorJsonResponse(Response.Status.BAD_REQUEST, "File ZIP tidak ditemukan.");
                }

                File uploadedZip = new File(tempFilePath);
                if (!uploadedZip.isFile()) {
                    return errorJsonResponse(Response.Status.BAD_REQUEST, "File unggahan tidak dapat dibaca.");
                }

                // Ekstrak terlebih dahulu ke folder staging agar versi lama tetap aman jika gagal
                deleteRecursive(stagingDir);
                if (!stagingDir.mkdirs()) {
                    throw new IOException("Gagal membuat folder sementara untuk ekstraksi.");
                }

                unzipFile(uploadedZip, stagingDir);

                // Cari root folder web (mendukung baik index.html langsung di root maupun di dalam 1 subfolder seperti dist/)
                File webRoot = resolveWebRoot(stagingDir);
                if (webRoot == null) {
                    deleteRecursive(stagingDir);
                    return errorJsonResponse(
                            Response.Status.BAD_REQUEST,
                            "File ZIP tidak valid: tidak ditemukan index.html di dalam arsip."
                    );
                }

                File updateDir = new File(context.getFilesDir(), WEB_UPDATE_DIR);
                deleteRecursive(backupDir);

                boolean hadPrevious = updateDir.exists();
                if (hadPrevious && !updateDir.renameTo(backupDir)) {
                    throw new IOException("Gagal mencadangkan folder versi sebelumnya.");
                }

                if (!webRoot.renameTo(updateDir)) {
                    // Rollback jika gagal mengganti folder
                    if (hadPrevious && backupDir.exists()) {
                        backupDir.renameTo(updateDir);
                    }
                    throw new IOException("Gagal memasang hasil ekstraksi pembaruan.");
                }

                deleteRecursive(backupDir);
                deleteRecursive(stagingDir);

                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit()
                        .putBoolean(KEY_USE_CUSTOM_WEB, true)
                        .putInt("web_update_apk_version", BuildConfig.VERSION_CODE)
                        .apply();

                if (context instanceof MainActivity) {
                    ((MainActivity) context).loadCustomWebFolder();
                }

                return jsonResponse(Response.Status.OK, new JSONObject().put("status", "updated"));
            } catch (Exception e) {
                Log.e(TAG, "Gagal memproses pembaruan ZIP", e);
                deleteRecursive(stagingDir);
                return errorJsonResponse(
                        Response.Status.INTERNAL_ERROR,
                        e.getMessage() != null ? e.getMessage() : "Gagal memproses file ZIP."
                );
            }
        }

        // 4. Sajikan file web React: prioritaskan folder web_update jika sudah pernah update manual
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getBoolean(KEY_USE_CUSTOM_WEB, false)) {
            File updateDir = new File(context.getFilesDir(), WEB_UPDATE_DIR);
            File customIndex = new File(updateDir, "index.html");
            if (customIndex.isFile()) {
                return serveFromDirectory(updateDir, customIndex, uri);
            }
        }

        // Fallback: sajikan file web React bawaan APK dari folder assets/public
        return serveFromAssets(uri);
    }

    private Response serveFromDirectory(File rootDir, File indexFile, String uri) {
        try {
            String relativePath = "/".equals(uri) ? "index.html" : uri.replaceFirst("^/+", "");
            File canonicalRoot = rootDir.getCanonicalFile();
            File requestedFile = new File(canonicalRoot, relativePath).getCanonicalFile();

            // Proteksi path traversal di luar folder web_update
            String rootPrefix = canonicalRoot.getPath() + File.separator;
            boolean insideRoot = requestedFile.equals(canonicalRoot)
                    || requestedFile.getPath().startsWith(rootPrefix);

            File targetFile = (insideRoot && requestedFile.isFile()) ? requestedFile : indexFile;
            String mimeType = targetFile.equals(indexFile)
                    ? "text/html; charset=utf-8"
                    : resolveStaticMimeType(targetFile.getName());

            Response res = newChunkedResponse(Response.Status.OK, mimeType, new FileInputStream(targetFile));
            if (targetFile.equals(indexFile)) {
                res.addHeader("Cache-Control", "no-store, no-cache");
            }
            return res;
        } catch (Exception e) {
            Log.e(TAG, "Gagal menyajikan aset dari web_update, fallback ke assets", e);
            return serveFromAssets(uri);
        }
    }

    private Response serveFromAssets(String uri) {
        String cleanPath = "/".equals(uri) ? "index.html" : uri.replaceFirst("^/+", "");
        String assetPath = "public/" + cleanPath;
        try {
            InputStream inputStream = context.getAssets().open(assetPath);
            String mimeType = resolveStaticMimeType(assetPath);
            Response res = newChunkedResponse(Response.Status.OK, mimeType, inputStream);
            if ("public/index.html".equals(assetPath)) {
                res.addHeader("Cache-Control", "no-store, no-cache");
            }
            return res;
        } catch (Exception e) {
            try {
                InputStream indexStream = context.getAssets().open("public/index.html");
                Response res = newChunkedResponse(Response.Status.OK, "text/html; charset=utf-8", indexStream);
                res.addHeader("Cache-Control", "no-store, no-cache");
                return res;
            } catch (Exception ex) {
                return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not Found");
            }
        }
    }

    private String resolveStaticMimeType(String fileName) {
        if (fileName == null) {
            return "application/octet-stream";
        }
        String lower = fileName.toLowerCase();
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml; charset=utf-8";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        return withUtf8CharsetIfText(getMimeTypeForFile(fileName));
    }

    private File resolveWebRoot(File stagingDir) {
        if (new File(stagingDir, "index.html").isFile()) {
            return stagingDir;
        }

        File[] children = stagingDir.listFiles();
        if (children == null) {
            return null;
        }

        List<File> meaningfulDirs = new ArrayList<>();
        for (File child : children) {
            String name = child.getName();
            if ("__MACOSX".equals(name) || name.startsWith(".")) {
                continue;
            }
            if (child.isDirectory()) {
                meaningfulDirs.add(child);
            }
        }

        if (meaningfulDirs.size() == 1) {
            File singleDir = meaningfulDirs.get(0);
            if (new File(singleDir, "index.html").isFile()) {
                return singleDir;
            }
        }
        return null;
    }

    private String readUtf8Body(IHTTPSession session) throws IOException {
        Map<String, String> headers = session.getHeaders();
        String contentLengthHeader = headers != null ? headers.get("content-length") : null;
        int contentLength = -1;
        if (contentLengthHeader != null) {
            try {
                contentLength = Integer.parseInt(contentLengthHeader.trim());
            } catch (NumberFormatException ignored) {
                contentLength = -1;
            }
        }

        if (contentLength == 0) {
            return "";
        }

        // Batasi ukuran body maksimal 12 MB agar aman dari OOM
        int maxBytes = 12 * 1024 * 1024;
        if (contentLength > maxBytes) {
            throw new IOException("Payload pengaturan terlalu besar.");
        }

        InputStream input = session.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream(contentLength > 0 ? contentLength : 4096);
        byte[] buffer = new byte[8192];

        if (contentLength > 0) {
            int remaining = contentLength;
            while (remaining > 0) {
                int read = input.read(buffer, 0, Math.min(buffer.length, remaining));
                if (read == -1) {
                    break;
                }
                out.write(buffer, 0, read);
                remaining -= read;
            }
        } else {
            int total = 0;
            int read;
            while ((read = input.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IOException("Payload pengaturan terlalu besar.");
                }
                out.write(buffer, 0, read);
            }
        }

        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private String withUtf8CharsetIfText(String mimeType) {
        if (mimeType == null || mimeType.isEmpty()) {
            return "application/octet-stream";
        }
        String lower = mimeType.toLowerCase();
        if (lower.contains("charset=")) {
            return mimeType;
        }
        if (lower.startsWith("text/")
                || lower.contains("javascript")
                || lower.contains("json")
                || lower.contains("xml")
                || lower.contains("svg")) {
            return mimeType + "; charset=utf-8";
        }
        return mimeType;
    }

    private Response utf8JsonResponse(Response.Status status, String rawJson) {
        byte[] bytes = (rawJson != null ? rawJson : "{}").getBytes(StandardCharsets.UTF_8);
        Response res = newFixedLengthResponse(
                status,
                "application/json; charset=utf-8",
                new ByteArrayInputStream(bytes),
                bytes.length
        );
        return withCors(res);
    }

    private Response handleMediaUpload(IHTTPSession session) {
        File mediaDir = new File(context.getFilesDir(), MEDIA_UPLOADS_DIR);
        if (!mediaDir.isDirectory() && !mediaDir.mkdirs()) {
            return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal membuat folder media di STB.");
        }

        Map<String, String> headers = session.getHeaders();
        String contentLengthHeader = headers != null ? headers.get("content-length") : null;
        long contentLength = -1L;
        if (contentLengthHeader != null) {
            try {
                contentLength = Long.parseLong(contentLengthHeader.trim());
            } catch (NumberFormatException ignored) {
                contentLength = -1L;
            }
        }
        if (contentLength <= 0L) {
            return errorJsonResponse(Response.Status.BAD_REQUEST, "Ukuran file media tidak valid atau kosong.");
        }
        if (contentLength > MAX_MEDIA_UPLOAD_BYTES) {
            return errorJsonResponse(Response.Status.BAD_REQUEST, "Ukuran file media melebihi batas maksimal 160 MB.");
        }

        Map<String, List<String>> params = session.getParameters();
        String rawName = null;
        if (params != null && params.containsKey("name") && !params.get("name").isEmpty()) {
            rawName = params.get("name").get(0);
        }
        if ((rawName == null || rawName.trim().isEmpty()) && headers != null) {
            rawName = headers.get("x-media-filename");
        }
        String contentType = headers != null ? headers.get("content-type") : "";
        String ext = resolveSafeMediaExtension(rawName, contentType);
        String safeFileName = "media-" + System.currentTimeMillis() + "-" + ((int) (Math.random() * 900000) + 100000) + "." + ext;
        File destFile = new File(mediaDir, safeFileName);

        try {
            InputStream input = session.getInputStream();
            byte[] buffer = new byte[65536];
            long remaining = contentLength;
            long written = 0L;
            try (FileOutputStream fout = new FileOutputStream(destFile)) {
                while (remaining > 0L) {
                    int toRead = (int) Math.min(buffer.length, remaining);
                    int read = input.read(buffer, 0, toRead);
                    if (read == -1) {
                        break;
                    }
                    fout.write(buffer, 0, read);
                    remaining -= read;
                    written += read;
                }
            }

            if (written <= 0L || written < contentLength) {
                destFile.delete();
                return errorJsonResponse(Response.Status.BAD_REQUEST, "Unggahan file media terputus sebelum selesai.");
            }

            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("mediaPath", "/api/media/" + safeFileName);
            res.put("fileName", safeFileName);
            res.put("size", written);
            return jsonResponse(Response.Status.OK, res);
        } catch (Exception e) {
            Log.e(TAG, "Gagal menyimpan unggahan media ke STB", e);
            if (destFile.exists()) {
                destFile.delete();
            }
            return errorJsonResponse(
                    Response.Status.INTERNAL_ERROR,
                    e.getMessage() != null ? e.getMessage() : "Gagal menyimpan file media di STB."
            );
        }
    }

    private Response handleServeUploadedMedia(IHTTPSession session, String fileName, boolean headOnly) {
        if (fileName == null || !fileName.matches("^[a-zA-Z0-9._-]+$")) {
            return withCors(newFixedLengthResponse(Response.Status.BAD_REQUEST, MIME_PLAINTEXT, "Invalid media name"));
        }

        try {
            File mediaDir = new File(context.getFilesDir(), MEDIA_UPLOADS_DIR).getCanonicalFile();
            File targetFile = new File(mediaDir, fileName).getCanonicalFile();
            if (!targetFile.getPath().startsWith(mediaDir.getPath() + File.separator) || !targetFile.isFile()) {
                return withCors(newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Media not found"));
            }

            long fileLen = targetFile.length();
            String mimeType = resolveMediaMimeType(targetFile.getName());
            String etag = Integer.toHexString((targetFile.getName() + targetFile.lastModified() + fileLen).hashCode());

            if (headOnly) {
                Response headRes = newFixedLengthResponse(Response.Status.OK, mimeType, "");
                headRes.addHeader("Accept-Ranges", "bytes");
                headRes.addHeader("Content-Length", String.valueOf(fileLen));
                headRes.addHeader("ETag", etag);
                return withCors(headRes);
            }

            Map<String, String> headers = session.getHeaders();
            String rangeHeader = headers != null ? headers.get("range") : null;
            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                String rangeSpec = rangeHeader.substring("bytes=".length()).trim();
                int commaIdx = rangeSpec.indexOf(',');
                if (commaIdx >= 0) {
                    rangeSpec = rangeSpec.substring(0, commaIdx).trim();
                }
                int dashIdx = rangeSpec.indexOf('-');
                long startFrom = 0L;
                long endAt = fileLen - 1L;
                if (dashIdx >= 0) {
                    String startPart = rangeSpec.substring(0, dashIdx).trim();
                    String endPart = rangeSpec.substring(dashIdx + 1).trim();
                    if (!startPart.isEmpty()) {
                        startFrom = Long.parseLong(startPart);
                    }
                    if (!endPart.isEmpty()) {
                        endAt = Long.parseLong(endPart);
                    }
                    if (startPart.isEmpty() && !endPart.isEmpty()) {
                        long suffixLen = Long.parseLong(endPart);
                        startFrom = Math.max(0L, fileLen - suffixLen);
                        endAt = fileLen - 1L;
                    }
                }

                if (startFrom < 0L || startFrom >= fileLen) {
                    Response rangeErr = newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "");
                    rangeErr.addHeader("Content-Range", "bytes */" + fileLen);
                    return withCors(rangeErr);
                }
                if (endAt >= fileLen) {
                    endAt = fileLen - 1L;
                }
                long newLen = Math.max(0L, endAt - startFrom + 1L);
                FileInputStream fis = new FileInputStream(targetFile);
                long skipped = 0L;
                while (skipped < startFrom) {
                    long s = fis.skip(startFrom - skipped);
                    if (s <= 0L) break;
                    skipped += s;
                }

                Response res = newFixedLengthResponse(Response.Status.PARTIAL_CONTENT, mimeType, fis, newLen);
                res.addHeader("Accept-Ranges", "bytes");
                res.addHeader("Content-Range", "bytes " + startFrom + "-" + endAt + "/" + fileLen);
                res.addHeader("ETag", etag);
                res.addHeader("Cache-Control", "public, max-age=86400");
                return withCors(res);
            }

            FileInputStream fis = new FileInputStream(targetFile);
            Response res = newFixedLengthResponse(Response.Status.OK, mimeType, fis, fileLen);
            res.addHeader("Accept-Ranges", "bytes");
            res.addHeader("ETag", etag);
            res.addHeader("Cache-Control", "public, max-age=86400");
            return withCors(res);
        } catch (Exception e) {
            Log.e(TAG, "Gagal menyajikan media " + fileName, e);
            return withCors(newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, "Error serving media"));
        }
    }

    private Response handleDeleteUploadedMedia(String fileName) {
        if (fileName == null || !fileName.matches("^[a-zA-Z0-9._-]+$")) {
            return errorJsonResponse(Response.Status.BAD_REQUEST, "Nama file media tidak valid.");
        }
        try {
            File mediaDir = new File(context.getFilesDir(), MEDIA_UPLOADS_DIR).getCanonicalFile();
            File targetFile = new File(mediaDir, fileName).getCanonicalFile();
            if (targetFile.getPath().startsWith(mediaDir.getPath() + File.separator) && targetFile.isFile()) {
                targetFile.delete();
            }
            return jsonResponse(Response.Status.OK, new JSONObject().put("ok", true));
        } catch (Exception e) {
            return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal menghapus file media.");
        }
    }

    private String resolveSafeMediaExtension(String rawName, String contentType) {
        if (rawName != null) {
            int dot = rawName.lastIndexOf('.');
            if (dot >= 0 && dot < rawName.length() - 1) {
                String candidate = rawName.substring(dot + 1).toLowerCase().replaceAll("[^a-z0-9]", "");
                switch (candidate) {
                    case "mp4":
                    case "webm":
                    case "ogg":
                    case "ogv":
                    case "mov":
                    case "m4v":
                    case "mp3":
                    case "wav":
                    case "m4a":
                    case "aac":
                    case "flac":
                        return candidate;
                    default:
                        break;
                }
            }
        }
        String lowerCt = contentType != null ? contentType.toLowerCase() : "";
        if (lowerCt.contains("webm")) return "webm";
        if (lowerCt.contains("ogg")) return "ogg";
        if (lowerCt.contains("mpeg") || lowerCt.contains("mp3")) return "mp3";
        if (lowerCt.contains("wav")) return "wav";
        if (lowerCt.contains("audio/mp4") || lowerCt.contains("m4a")) return "m4a";
        if (lowerCt.contains("audio/")) return "mp3";
        return "mp4";
    }

    private String resolveMediaMimeType(String fileName) {
        String lower = fileName.toLowerCase();
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".ogv")) return "video/ogg";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".aac")) return "audio/aac";
        if (lower.endsWith(".flac")) return "audio/flac";
        return "application/octet-stream";
    }

    private boolean isLoopbackClient(IHTTPSession session) {
        String ip = session.getRemoteIpAddress();
        if (ip == null) return false;
        String trimmed = ip.trim();
        return "127.0.0.1".equals(trimmed)
                || "::1".equals(trimmed)
                || "0:0:0:0:0:0:0:1".equals(trimmed)
                || "::ffff:127.0.0.1".equalsIgnoreCase(trimmed);
    }

    private String extractProvidedPin(IHTTPSession session, String optionalBodyJson) {
        Map<String, String> headers = session.getHeaders();
        if (headers != null) {
            String fromHeader = headers.get("x-admin-pin");
            if (fromHeader != null && !fromHeader.trim().isEmpty()) {
                return fromHeader.trim();
            }
        }
        Map<String, List<String>> params = session.getParameters();
        if (params != null && params.containsKey("pin") && !params.get("pin").isEmpty()) {
            String fromQuery = params.get("pin").get(0);
            if (fromQuery != null && !fromQuery.trim().isEmpty()) {
                return fromQuery.trim();
            }
        }
        if (optionalBodyJson != null && !optionalBodyJson.trim().isEmpty()) {
            try {
                JSONObject obj = new JSONObject(optionalBodyJson);
                String fromBody = obj.optString("pin", "").trim();
                if (!fromBody.isEmpty()) {
                    return fromBody;
                }
            } catch (Exception ignored) {
            }
        }
        return "";
    }

    private static final class AuthOutcome {
        final AccountStore.Account account;
        final Response errorResponse;

        AuthOutcome(AccountStore.Account account, Response errorResponse) {
            this.account = account;
            this.errorResponse = errorResponse;
        }
    }

    private String extractProvidedToken(IHTTPSession session) {
        Map<String, String> headers = session.getHeaders();
        if (headers != null) {
            String tok = headers.get("x-admin-token");
            if (tok != null && !tok.trim().isEmpty()) {
                return tok.trim();
            }
        }
        return "";
    }

    private AccountStore.Account createLocalTvAccount() {
        return new AccountStore.Account(
                "local-stb-tv",
                "stb-tv",
                "Layar STB Lokal",
                AccountStore.ROLE_SUPER_ADMIN,
                AccountStore.Permissions.forRole(AccountStore.ROLE_SUPER_ADMIN, null),
                "",
                "",
                true,
                0L
        );
    }

    private AuthOutcome resolveAuthorizedAccount(IHTTPSession session) {
        if (isLoopbackClient(session)) {
            return new AuthOutcome(createLocalTvAccount(), null);
        }

        String clientIp = session.getRemoteIpAddress();
        String safeIp = (clientIp != null && !clientIp.trim().isEmpty()) ? clientIp.trim() : "unknown";
        long now = System.currentTimeMillis();
        synchronized (pinLockByIp) {
            PinLockState lockState = pinLockByIp.get(safeIp);
            if (lockState != null && lockState.lockedUntilMs > now) {
                long waitSec = Math.max(1, (lockState.lockedUntilMs - now + 999) / 1000);
                return new AuthOutcome(null, authErrorResponse(
                        Response.Status.TOO_MANY_REQUESTS,
                        "Terlalu banyak percobaan login salah. Coba lagi dalam " + waitSec + " detik.",
                        "RATE_LIMITED"
                ));
            }
        }

        // 1. Cek session token hasil login multi-akun (X-Admin-Token)
        String token = extractProvidedToken(session);
        if (!token.isEmpty()) {
            AccountStore.Account byToken = AccountStore.resolveSession(context, token);
            if (byToken != null) {
                return new AuthOutcome(byToken, null);
            }
        }

        // 2. Fallback kompatibilitas mundur: X-Admin-Pin
        String suppliedPin = extractProvidedPin(session, null);
        if (!suppliedPin.isEmpty()) {
            AccountStore.Account byPin = AccountStore.authenticateLegacyPin(context, suppliedPin);
            if (byPin != null) {
                synchronized (pinLockByIp) {
                    pinLockByIp.remove(safeIp);
                }
                return new AuthOutcome(byPin, null);
            }
            recordFailedPinAttempt(safeIp, now);
            return new AuthOutcome(null, authErrorResponse(
                    Response.Status.UNAUTHORIZED,
                    "Sesi berakhir atau PIN Admin salah. Silakan login kembali.",
                    "INVALID_PIN"
            ));
        }

        return new AuthOutcome(null, authErrorResponse(
                Response.Status.UNAUTHORIZED,
                "Silakan login dengan akun pengurus STB terlebih dahulu.",
                "AUTH_REQUIRED"
        ));
    }

    private void recordFailedPinAttempt(String safeIp, long now) {
        synchronized (pinLockByIp) {
            PinLockState lockState = pinLockByIp.get(safeIp);
            if (lockState == null) {
                lockState = new PinLockState();
                pinLockByIp.put(safeIp, lockState);
            }
            lockState.failedAttempts++;
            if (lockState.failedAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
                lockState.lockedUntilMs = now + PIN_LOCKOUT_MS;
                lockState.failedAttempts = 0;
            }
        }
    }

    private Response handleAuthVerify(IHTTPSession session) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        BleProtocol.BleSettings bleSettings = BleProtocol.extractBleSettings(prefs.getString(KEY_CONFIG_JSON, "{}"));

        if (isLoopbackClient(session)) {
            AccountStore.Account localAcc = createLocalTvAccount();
            try {
                return jsonResponse(Response.Status.OK, new JSONObject()
                        .put("ok", true)
                        .put("token", "")
                        .put("user", localAcc.toPublicJson())
                        .put("mosqueName", bleSettings.mosqueName)
                        .put("deviceName", bleSettings.deviceName));
            } catch (Exception e) {
                return utf8JsonResponse(Response.Status.OK, "{\"ok\":true}");
            }
        }

        String clientIp = session.getRemoteIpAddress();
        String safeIp = (clientIp != null && !clientIp.trim().isEmpty()) ? clientIp.trim() : "unknown";
        long now = System.currentTimeMillis();
        synchronized (pinLockByIp) {
            PinLockState lockState = pinLockByIp.get(safeIp);
            if (lockState != null && lockState.lockedUntilMs > now) {
                long waitSec = Math.max(1, (lockState.lockedUntilMs - now + 999) / 1000);
                return authErrorResponse(
                        Response.Status.TOO_MANY_REQUESTS,
                        "Terlalu banyak percobaan login salah. Coba lagi dalam " + waitSec + " detik.",
                        "RATE_LIMITED"
                );
            }
        }

        String body = "";
        try {
            body = readUtf8Body(session);
        } catch (Exception ignored) {
        }

        String username = "";
        String password = "";
        if (body != null && !body.trim().isEmpty()) {
            try {
                JSONObject obj = new JSONObject(body);
                username = obj.optString("username", "").trim();
                password = obj.optString("password", "").trim();
                if (password.isEmpty()) {
                    password = obj.optString("pin", "").trim();
                }
            } catch (Exception ignored) {
            }
        }
        if (password.isEmpty()) {
            password = extractProvidedPin(session, body);
        }

        AccountStore.Account authed = !username.isEmpty()
                ? AccountStore.authenticateCredentials(context, username, password)
                : AccountStore.authenticateLegacyPin(context, password);

        if (authed == null) {
            recordFailedPinAttempt(safeIp, now);
            return authErrorResponse(
                    Response.Status.UNAUTHORIZED,
                    !username.isEmpty()
                            ? "Username atau Password/PIN salah, atau akun sedang dinonaktifkan."
                            : "PIN Admin salah. Periksa kembali PIN pada pengaturan STB.",
                    "INVALID_CREDENTIALS"
            );
        }

        synchronized (pinLockByIp) {
            pinLockByIp.remove(safeIp);
        }
        String token = AccountStore.createSession(authed);
        try {
            JSONObject resp = new JSONObject()
                    .put("ok", true)
                    .put("token", token)
                    .put("user", authed.toPublicJson())
                    .put("mosqueName", bleSettings.mosqueName)
                    .put("deviceName", bleSettings.deviceName);
            String savedConfigRaw = prefs.getString(KEY_CONFIG_JSON, "{}");
            if (savedConfigRaw != null && !savedConfigRaw.trim().isEmpty()) {
                try {
                    JSONObject cfgObj = new JSONObject(savedConfigRaw);
                    if (cfgObj.length() > 0) {
                        resp.put("config", cfgObj);
                    }
                } catch (Exception ignored) {
                }
            }
            return jsonResponse(Response.Status.OK, resp);
        } catch (Exception e) {
            return utf8JsonResponse(Response.Status.OK, "{\"ok\":true}");
        }
    }

    private Response authErrorResponse(Response.Status status, String message, String code) {
        try {
            return jsonResponse(status, new JSONObject()
                    .put("error", message)
                    .put("code", code));
        } catch (Exception e) {
            return utf8JsonResponse(status, "{\"error\":\"Unauthorized\",\"code\":\"AUTH_REQUIRED\"}");
        }
    }

    static boolean isAllowedProxyUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            URL url = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                return false;
            }
            if (url.getUserInfo() != null && !url.getUserInfo().isEmpty()) {
                return false;
            }
            int port = url.getPort();
            if (port != -1 && port != 443) {
                return false;
            }
            String host = url.getHost();
            return host != null && PROXY_ALLOWED_HOSTS.contains(host.toLowerCase());
        } catch (Exception e) {
            return false;
        }
    }

    private Response handleAllowlistedNetProxy(IHTTPSession session) {
        Map<String, List<String>> params = session.getParameters();
        String targetUrl = null;
        if (params != null && params.containsKey("url") && !params.get("url").isEmpty()) {
            targetUrl = params.get("url").get(0);
        }
        if (!isAllowedProxyUrl(targetUrl)) {
            return errorJsonResponse(Response.Status.FORBIDDEN, "Host tujuan proxy tidak diizinkan.");
        }

        try {
            ProxyFetchResult result;
            try {
                // 1. Coba koneksi HTTPS standar memakai trust store sistem terlebih dahulu
                result = executeProxyGet(targetUrl.trim(), false);
            } catch (SSLException sslEx) {
                // 2. Fallback khusus Android 6.0 (CA Let's Encrypt ISRG Root X1 belum ada di ROM lama)
                Log.w(TAG, "HTTPS standar gagal di Android 6, memakai fallback TLSv1.2 untuk host publik: " + sslEx.getMessage());
                result = executeProxyGet(targetUrl.trim(), true);
            }

            Response.Status status = (result.statusCode >= 200 && result.statusCode < 300)
                    ? Response.Status.OK
                    : (result.statusCode == 404 ? Response.Status.NOT_FOUND : Response.Status.BAD_REQUEST);
            Response res = newFixedLengthResponse(
                    status,
                    "application/json; charset=utf-8",
                    new ByteArrayInputStream(result.body),
                    result.body.length
            );
            res.addHeader("Cache-Control", "no-store");
            return withCors(res);
        } catch (Exception e) {
            Log.w(TAG, "Gagal melakukan proxy HTTPS ke " + targetUrl, e);
            return errorJsonResponse(Response.Status.INTERNAL_ERROR, "Gagal mengambil data dari server publik.");
        }
    }

    private static final class ProxyFetchResult {
        final int statusCode;
        final byte[] body;

        ProxyFetchResult(int statusCode, byte[] body) {
            this.statusCode = statusCode;
            this.body = body;
        }
    }

    private ProxyFetchResult executeProxyGet(String targetUrl, boolean useLegacyTlsFallback) throws IOException {
        String currentUrl = targetUrl;
        for (int redirectCount = 0; redirectCount < 3; redirectCount++) {
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(12_000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent", "JasmaSTB/4.0 (Android 6; Jam Sholat Digital)");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Accept-Language", "id,en;q=0.8");

            if (useLegacyTlsFallback && conn instanceof HttpsURLConnection) {
                SSLSocketFactory factory = createLegacyTlsSocketFactory();
                if (factory != null) {
                    ((HttpsURLConnection) conn).setSSLSocketFactory(factory);
                }
            }

            try {
                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                    String location = conn.getHeaderField("Location");
                    if (location == null || !isAllowedProxyUrl(location)) {
                        throw new IOException("Redirect keluar dari daftar host yang diizinkan.");
                    }
                    currentUrl = location.trim();
                    continue;
                }

                InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (stream != null) {
                    byte[] buf = new byte[8192];
                    int total = 0;
                    int read;
                    while ((read = stream.read(buf)) != -1) {
                        total += read;
                        if (total > MAX_PROXY_RESPONSE_BYTES) {
                            throw new IOException("Respons API publik melebihi batas 2 MB.");
                        }
                        out.write(buf, 0, read);
                    }
                    stream.close();
                }
                return new ProxyFetchResult(code, out.toByteArray());
            } finally {
                conn.disconnect();
            }
        }
        throw new IOException("Terlalu banyak redirect pada API publik.");
    }

    private SSLSocketFactory createLegacyTlsSocketFactory() {
        try {
            TrustManager[] trustManagers = new TrustManager[]{
                    new X509TrustManager() {
                        @Override
                        public void checkClientTrusted(X509Certificate[] chain, String authType) {
                        }

                        @Override
                        public void checkServerTrusted(X509Certificate[] chain, String authType) {
                        }

                        @Override
                        public X509Certificate[] getAcceptedIssuers() {
                            return new X509Certificate[0];
                        }
                    }
            };
            SSLContext sc;
            try {
                sc = SSLContext.getInstance("TLSv1.2");
            } catch (Exception ignored) {
                sc = SSLContext.getInstance("TLS");
            }
            sc.init(null, trustManagers, new SecureRandom());
            return sc.getSocketFactory();
        } catch (Exception e) {
            Log.w(TAG, "Gagal membuat SSLSocketFactory fallback Android 6", e);
            return null;
        }
    }

    private Response withCors(Response res) {
        res.addHeader("Access-Control-Allow-Origin", "*");
        res.addHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        res.addHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Range, X-Media-Filename, X-Admin-Pin, X-Admin-Token, X-Jasma-Client");
        res.addHeader("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length");
        return res;
    }

    private boolean isLocalhostRequest(IHTTPSession session) {
        String ip = session.getRemoteIpAddress();
        return "127.0.0.1".equals(ip)
                || "::1".equals(ip)
                || "0:0:0:0:0:0:0:1".equals(ip)
                || "localhost".equalsIgnoreCase(ip);
    }

    private boolean isJasmaAdminAppRequest(IHTTPSession session) {
        Map<String, String> headers = session.getHeaders();
        if (headers == null) return false;
        String clientHeader = headers.get("x-jasma-client");
        if ("jasma-admin-app".equalsIgnoreCase(clientHeader != null ? clientHeader.trim() : "")) {
            return true;
        }
        String ua = headers.get("user-agent");
        return ua != null && ua.contains("JasmaAdminApp");
    }

    private Response buildBrowserRestrictedHtmlResponse() {
        String html = "<!doctype html><html lang='id'><head><meta charset='utf-8'/>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
                + "<title>Akses Browser Dibatasi — Jasma STB</title></head>"
                + "<body style='margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
                + "background:#071411;color:#f5f5f4;font-family:sans-serif;padding:24px;'>"
                + "<div style='max-width:460px;background:#0b201b;border:1px solid #065f46;border-radius:16px;padding:28px;text-align:center;'>"
                + "<h2 style='margin:0 0 10px 0;color:#fbbf24;font-size:20px;'>Akses Browser Publik Dibatasi</h2>"
                + "<p style='margin:0;color:#d6d3d1;font-size:14px;line-height:1.6;'>"
                + "Admin masjid mengaktifkan pembatasan akses browser pada STB Jam Sholat ini. "
                + "Gunakan <b>Aplikasi Jasma Admin</b> resmi atau buka pengaturan langsung di layar TV STB."
                + "</p></div></body></html>";
        Response res = newFixedLengthResponse(Response.Status.FORBIDDEN, "text/html; charset=utf-8", html);
        res.addHeader("Cache-Control", "no-store");
        return res;
    }

    private Response jsonResponse(Response.Status status, JSONObject payload) {
        return utf8JsonResponse(status, payload.toString());
    }

    private Response errorJsonResponse(Response.Status status, String message) {
        try {
            return jsonResponse(status, new JSONObject().put("error", message));
        } catch (Exception e) {
            return utf8JsonResponse(status, "{\"error\":\"Internal error\"}");
        }
    }

    private void unzipFile(File zipFile, File targetDirectory) throws IOException {
        String canonicalTargetDir = targetDirectory.getCanonicalPath() + File.separator;
        byte[] buffer = new byte[8192];

        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry ze;
            while ((ze = zis.getNextEntry()) != null) {
                File outFile = new File(targetDirectory, ze.getName());
                String canonicalOutPath = outFile.getCanonicalPath();
                if (!canonicalOutPath.startsWith(canonicalTargetDir)) {
                    throw new IOException("Entri ZIP tidak aman terdeteksi: " + ze.getName());
                }

                File dir = ze.isDirectory() ? outFile : outFile.getParentFile();
                if (dir != null && !dir.isDirectory() && !dir.mkdirs()) {
                    throw new FileNotFoundException("Gagal membuat folder: " + dir.getAbsolutePath());
                }
                if (ze.isDirectory()) {
                    zis.closeEntry();
                    continue;
                }

                try (FileOutputStream fout = new FileOutputStream(outFile)) {
                    int count;
                    while ((count = zis.read(buffer)) != -1) {
                        fout.write(buffer, 0, count);
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private void deleteRecursive(File fileOrDirectory) {
        if (fileOrDirectory == null || !fileOrDirectory.exists()) {
            return;
        }
        if (fileOrDirectory.isDirectory()) {
            File[] children = fileOrDirectory.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        fileOrDirectory.delete();
    }
}
