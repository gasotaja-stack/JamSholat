package com.sekolah.jamsholat;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import fi.iki.elonen.NanoHTTPD;

public class LocalAdminServer extends NanoHTTPD {
    private static final String TAG = "LocalAdminServer";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_CONFIG_JSON = "config_json";
    private static final String KEY_USE_CUSTOM_WEB = "use_custom_web";
    private static final String WEB_UPDATE_DIR = "web_update";
    private static final String WEB_STAGING_DIR = "web_update_staging";
    private static final String WEB_BACKUP_DIR = "web_update_backup";

    private final Context context;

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

        // 1. Terima simpanan pengaturan dari HP / TV (POST /api/settings)
        if ("/api/settings".equals(uri) && Method.POST.equals(method)) {
            try {
                Map<String, String> files = new HashMap<>();
                session.parseBody(files);
                String jsonBody = files.get("postData");
                if (jsonBody == null || jsonBody.trim().isEmpty()) {
                    jsonBody = "{}";
                }

                // Validasi bahwa payload benar-benar objek JSON yang valid
                new JSONObject(jsonBody);

                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(KEY_CONFIG_JSON, jsonBody).apply();

                if (context instanceof MainActivity) {
                    ((MainActivity) context).reloadWebSettings(jsonBody);
                }

                return jsonResponse(Response.Status.OK, new JSONObject().put("status", "ok"));
            } catch (Exception e) {
                Log.e(TAG, "Gagal menyimpan pengaturan", e);
                return errorJsonResponse(Response.Status.BAD_REQUEST,
                        e.getMessage() != null ? e.getMessage() : "Payload pengaturan tidak valid.");
            }
        }

        // 2. Kirim data pengaturan saat ini ke HP / TV (GET /api/settings)
        if ("/api/settings".equals(uri) && Method.GET.equals(method)) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
            Response res = newFixedLengthResponse(Response.Status.OK, "application/json", savedJson);
            res.addHeader("Cache-Control", "no-store");
            return withCors(res);
        }

        // 3. Endpoint Upload File Update ZIP secara manual (POST /api/upload-update)
        if ("/api/upload-update".equals(uri) && Method.POST.equals(method)) {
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
                prefs.edit().putBoolean(KEY_USE_CUSTOM_WEB, true).apply();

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
                    ? "text/html"
                    : getMimeTypeForFile(targetFile.getName());

            Response res = newChunkedResponse(Response.Status.OK, mimeType, new FileInputStream(targetFile));
            if (targetFile.equals(indexFile)) {
                res.addHeader("Cache-Control", "no-cache");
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
            String mimeType = getMimeTypeForFile(assetPath);
            Response res = newChunkedResponse(Response.Status.OK, mimeType, inputStream);
            if ("public/index.html".equals(assetPath)) {
                res.addHeader("Cache-Control", "no-cache");
            }
            return res;
        } catch (Exception e) {
            try {
                InputStream indexStream = context.getAssets().open("public/index.html");
                Response res = newChunkedResponse(Response.Status.OK, "text/html", indexStream);
                res.addHeader("Cache-Control", "no-cache");
                return res;
            } catch (Exception ex) {
                return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not Found");
            }
        }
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

    private Response withCors(Response res) {
        res.addHeader("Access-Control-Allow-Origin", "*");
        res.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.addHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
        return res;
    }

    private Response jsonResponse(Response.Status status, JSONObject payload) {
        return withCors(newFixedLengthResponse(status, "application/json", payload.toString()));
    }

    private Response errorJsonResponse(Response.Status status, String message) {
        try {
            return jsonResponse(status, new JSONObject().put("error", message));
        } catch (Exception e) {
            return withCors(newFixedLengthResponse(status, "application/json", "{\"error\":\"Internal error\"}"));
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
