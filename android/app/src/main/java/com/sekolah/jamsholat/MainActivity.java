package com.sekolah.jamsholat;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_USE_CUSTOM_WEB = "use_custom_web";
    private static final String KEY_WEB_UPDATE_APK_VERSION = "web_update_apk_version";
    private static final long DOUBLE_BACK_EXIT_WINDOW_MS = 2500L;

    private LocalAdminServer adminServer;
    private BleAdminServer bleAdminServer;
    private LanDiscoveryServer lanDiscoveryServer;
    private NativeStreamPlayer nativeStreamPlayer;
    private long lastBackPressedMs = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Daftarkan Capacitor plugin native BLE sebelum Bridge dibuat
        registerPlugin(BleAdminPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebSettings settings = getBridge().getWebView().getSettings();
            if (BuildConfig.IS_ADMIN_ONLY_APP) {
                // Tandai WebView secara sinkron agar React langsung membuka halaman Admin saja
                String ua = settings.getUserAgentString();
                if (ua == null || !ua.contains("JasmaAdminApp")) {
                    settings.setUserAgentString((ua != null ? ua : "") + " JasmaAdminApp/5.0");
                }
            } else {
                // Mode TV/STB: jaga layar tetap menyala, fullscreen kiosk, & izinkan autoplay media bersuara
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                settings.setMediaPlaybackRequiresUserGesture(false);
                applyStbImmersiveFullscreen();
                setupStbDoubleBackGuard();
                nativeStreamPlayer = new NativeStreamPlayer(this, getBridge().getWebView(), Color.parseColor("#050E0B"));
                nativeStreamPlayer.attach();
            }
        } else if (!BuildConfig.IS_ADMIN_ONLY_APP) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            applyStbImmersiveFullscreen();
            setupStbDoubleBackGuard();
        }

        // Mode khusus HP Admin tidak menjalankan server HTTP/BLE STB dan tidak memuat web_update STB
        if (BuildConfig.IS_ADMIN_ONLY_APP) {
            return;
        }

        try {
            adminServer = new LocalAdminServer(this, 8080);
            adminServer.start();
        } catch (Exception e) {
            Log.e(TAG, "Gagal menjalankan LocalAdminServer di port 8080", e);
        }

        try {
            lanDiscoveryServer = new LanDiscoveryServer(this);
            lanDiscoveryServer.start();
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai LanDiscoveryServer di UDP port 8081", e);
        }

        try {
            bleAdminServer = new BleAdminServer(this, json -> reloadWebSettings(json, false));
            bleAdminServer.syncWithSavedConfig();
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai BleAdminServer", e);
        }

        // Cek apakah sudah pernah di-update manual via upload ZIP.
        // Jika pengguna baru saja memasang APK versi lebih baru, reset web_update lama agar aset APK baru langsung aktif!
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_USE_CUSTOM_WEB, false)) {
            int webUpdateApkVer = prefs.getInt(KEY_WEB_UPDATE_APK_VERSION, 0);
            if (BuildConfig.VERSION_CODE > webUpdateApkVer) {
                prefs.edit().putBoolean(KEY_USE_CUSTOM_WEB, false).apply();
            } else {
                loadCustomWebFolder();
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (nativeStreamPlayer != null) {
            nativeStreamPlayer.onResume();
        }
        if (!BuildConfig.IS_ADMIN_ONLY_APP) {
            applyStbImmersiveFullscreen();
        }
    }

    @Override
    public void onPause() {
        if (nativeStreamPlayer != null) {
            nativeStreamPlayer.onPause();
        }
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && !BuildConfig.IS_ADMIN_ONLY_APP) {
            applyStbImmersiveFullscreen();
        }
    }

    /**
     * Menyembunyikan Status Bar & Navigation Bar Android secara otomatis (Immersive Sticky)
     * agar tampilan TV / STB masjid benar-benar penuh 100% layar tanpa bar sistem.
     */
    private void applyStbImmersiveFullscreen() {
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
            WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                controller.hide(WindowInsetsCompat.Type.systemBars());
            }
        } catch (Exception e) {
            Log.w(TAG, "Gagal menerapkan mode immersive fullscreen STB", e);
        }
    }

    /**
     * Mencegah keluar aplikasi tidak sengaja saat tombol Back remote STB tertekan sekali:
     * kirim Escape ke WebView (untuk menutup modal/overlay jika terbuka) dan minta tekan 2x untuk keluar.
     */
    private void setupStbDoubleBackGuard() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));",
                            null
                    );
                }
                long now = System.currentTimeMillis();
                if (now - lastBackPressedMs <= DOUBLE_BACK_EXIT_WINDOW_MS) {
                    finish();
                } else {
                    lastBackPressedMs = now;
                    Toast.makeText(
                            MainActivity.this,
                            "Tekan Back sekali lagi untuk keluar dari Jam Sholat",
                            Toast.LENGTH_SHORT
                    ).show();
                }
            }
        });
    }

    public void loadCustomWebFolder() {
        if (BuildConfig.IS_ADMIN_ONLY_APP) {
            return;
        }
        runOnUiThread(() -> {
            File updateDir = new File(getFilesDir(), "web_update");
            File indexFile = new File(updateDir, "index.html");
            if (indexFile.isFile() && getBridge() != null) {
                if (getBridge().getWebView() != null) {
                    getBridge().getWebView().clearCache(true);
                }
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
        reloadWebSettings(json, true);
    }

    public void reloadWebSettings(String json, boolean refreshBle) {
        if (refreshBle && bleAdminServer != null) {
            try {
                bleAdminServer.syncWithSavedConfig();
            } catch (Exception e) {
                Log.w(TAG, "Gagal menyinkronkan ulang BleAdminServer setelah perubahan pengaturan", e);
            }
        }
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

    public JSONObject getBleServerStatusJson() {
        if (bleAdminServer == null) {
            return new JSONObject();
        }
        return bleAdminServer.getStatusJson();
    }

    public void refreshBleAdminServer() {
        if (bleAdminServer != null) {
            bleAdminServer.syncWithSavedConfig();
        }
    }

    public void stopBleAdminServer() {
        if (bleAdminServer != null) {
            bleAdminServer.stop();
        }
    }

    @Override
    public void onDestroy() {
        if (nativeStreamPlayer != null) {
            nativeStreamPlayer.destroy();
            nativeStreamPlayer = null;
        }
        if (lanDiscoveryServer != null) {
            lanDiscoveryServer.stop();
            lanDiscoveryServer = null;
        }
        if (bleAdminServer != null) {
            bleAdminServer.stop();
            bleAdminServer = null;
        }
        if (adminServer != null) {
            adminServer.stop();
            adminServer = null;
        }
        super.onDestroy();
    }
}
