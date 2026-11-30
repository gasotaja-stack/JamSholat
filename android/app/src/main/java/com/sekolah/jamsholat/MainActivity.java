package com.sekolah.jamsholat;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_USE_CUSTOM_WEB = "use_custom_web";
    private LocalAdminServer adminServer;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Izinkan autoplay media bersuara (YouTube Live, video, audio terjadwal) tanpa klik layar di STB/TV
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        }

        try {
            adminServer = new LocalAdminServer(this, 8080);
            adminServer.start();
        } catch (Exception e) {
            Log.e(TAG, "Gagal menjalankan LocalAdminServer di port 8080", e);
        }

        // Cek apakah sudah pernah di-update manual via upload ZIP
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_USE_CUSTOM_WEB, false)) {
            loadCustomWebFolder();
        }
    }

    public void loadCustomWebFolder() {
        runOnUiThread(() -> {
            File updateDir = new File(getFilesDir(), "web_update");
            File indexFile = new File(updateDir, "index.html");
            if (indexFile.isFile() && getBridge() != null) {
                // Arahkan Capacitor agar memuat asset dari folder internal web_update
                getBridge().setServerBasePath(updateDir.getAbsolutePath());
            } else {
                // Jika folder update tidak valid/rusak, kembalikan ke aset bawaan APK agar TV tidak blank
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                prefs.edit().putBoolean(KEY_USE_CUSTOM_WEB, false).apply();
            }
        });
    }

    public void reloadWebSettings(String json) {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String safeJsonString = JSONObject.quote(json != null ? json : "{}");
                getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('stb-settings-updated', { detail: " + safeJsonString + " }));",
                        null
                );
            }
        });
    }

    @Override
    public void onDestroy() {
        if (adminServer != null) {
            adminServer.stop();
            adminServer = null;
        }
        super.onDestroy();
    }
}
