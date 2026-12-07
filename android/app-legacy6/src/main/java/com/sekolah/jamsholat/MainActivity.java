package com.sekolah.jamsholat;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Activity Kiosk murni Android SDK (minSdk 23 / Android 6.0 Marshmallow) tanpa Capacitor 8 / AndroidX.
 * Menjalankan seluruh server lokal STB (HTTP 8080, UDP Discovery 8081, Bluetooth BLE GATT Server,
 * dan Database Multi-Akun SHA-256) lalu memuat UI Jasma langsung dari http://127.0.0.1:8080/#/.
 */
public class MainActivity extends Activity {
    private static final String TAG = "JasmaLegacy6";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_USE_CUSTOM_WEB = "use_custom_web";
    private static final String KEY_WEB_UPDATE_APK_VERSION = "web_update_apk_version";
    private static final long DOUBLE_BACK_EXIT_WINDOW_MS = 2500L;

    private int activeHttpPort = LanDiscoveryServer.HTTP_PORT;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private TextView errorOverlay;
    private LocalAdminServer adminServer;
    private LanDiscoveryServer lanDiscoveryServer;
    private BleAdminServer bleAdminServer;
    private NativeStreamPlayer nativeStreamPlayer;
    private long lastBackPressedMs = 0L;
    private String detectedWebViewVersion = "tidak terdeteksi";
    private boolean mainFrameHadError = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyImmersiveFullscreen();

        // Jika pengguna baru saja memasang APK versi lebih baru, reset web_update lama agar aset APK baru langsung aktif!
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_USE_CUSTOM_WEB, false)) {
            int webUpdateApkVer = prefs.getInt(KEY_WEB_UPDATE_APK_VERSION, 0);
            if (BuildConfig.VERSION_CODE > webUpdateApkVer) {
                prefs.edit().putBoolean(KEY_USE_CUSTOM_WEB, false).apply();
            }
        }

        String serverStartupError = null;
        activeHttpPort = LanDiscoveryServer.resolveConfiguredHttpPort(this);
        // 1. Jalankan seluruh server lokal STB terlebih dahulu sebelum WebView memuat http://127.0.0.1:<port>
        try {
            adminServer = new LocalAdminServer(this, activeHttpPort);
            adminServer.start();
        } catch (Exception e) {
            if (activeHttpPort != LanDiscoveryServer.HTTP_PORT) {
                try {
                    activeHttpPort = LanDiscoveryServer.HTTP_PORT;
                    adminServer = new LocalAdminServer(this, activeHttpPort);
                    adminServer.start();
                } catch (Exception e2) {
                    serverStartupError = "Gagal memulai LocalAdminServer (port " + activeHttpPort + "): " + e2.getMessage();
                    Log.e(TAG, serverStartupError, e2);
                }
            } else {
                serverStartupError = "Gagal memulai LocalAdminServer (port " + activeHttpPort + "): " + e.getMessage();
                Log.e(TAG, serverStartupError, e);
            }
        }

        try {
            lanDiscoveryServer = new LanDiscoveryServer(this);
            lanDiscoveryServer.start();
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai LanDiscoveryServer di UDP port " + LanDiscoveryServer.DISCOVERY_PORT, e);
        }

        try {
            bleAdminServer = new BleAdminServer(this, json -> reloadWebSettings(json, false));
            bleAdminServer.syncWithSavedConfig();
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai BleAdminServer", e);
        }

        // 2. Bangun WebView layar penuh secara programatik (nol dependensi XML/AndroidX)
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#020617"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#020617"));
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        // Hindari cache lama dari instalasi APK sebelumnya untuk server lokal 127.0.0.1
        ws.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        inspectWebViewVersion(ws.getUserAgentString());

        // Overlay diagnostik native (hanya muncul jika server lokal atau main frame gagal dimuat)
        errorOverlay = new TextView(this);
        errorOverlay.setBackgroundColor(Color.parseColor("#EE090D16"));
        errorOverlay.setTextColor(Color.parseColor("#F8FAFC"));
        errorOverlay.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        errorOverlay.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        errorOverlay.setPadding(48, 36, 48, 36);
        errorOverlay.setVisibility(View.GONE);
        errorOverlay.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                if (consoleMessage != null && consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    Log.w(TAG, "WebView JS Error: " + consoleMessage.message()
                            + " (" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + ")");
                }
                return super.onConsoleMessage(consoleMessage);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return false;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                mainFrameHadError = false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!mainFrameHadError && errorOverlay != null && errorOverlay.getVisibility() == View.VISIBLE && adminServer != null) {
                    errorOverlay.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    mainFrameHadError = true;
                    String desc = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && error != null && error.getDescription() != null)
                            ? error.getDescription().toString()
                            : "Unknown WebView error";
                    Log.e(TAG, "Gagal memuat halaman utama STB dari LocalAdminServer: " + desc);
                    showNativeDiagnostic("Gagal memuat halaman utama STB:\n" + desc);
                }
            }
        });

        root.addView(webView);
        root.addView(errorOverlay);
        setContentView(root);

        nativeStreamPlayer = new NativeStreamPlayer(this, webView, Color.parseColor("#020617"));
        nativeStreamPlayer.attach();

        if (serverStartupError != null) {
            showNativeDiagnostic(serverStartupError);
        } else {
            webView.clearCache(true);
            webView.loadUrl("http://127.0.0.1:" + activeHttpPort + "/#/");
        }
    }

    private void showNativeDiagnostic(String reason) {
        runOnUiThread(() -> {
            if (errorOverlay == null) return;
            String text = "Jasma v5.4 (Android 6) — Diagnostik Native STB\n\n"
                    + reason + "\n\n"
                    + "Android SDK: " + Build.VERSION.SDK_INT + " (" + Build.VERSION.RELEASE + ")\n"
                    + "WebView Chrome: " + detectedWebViewVersion + "\n"
                    + "Endpoint Lokal: http://127.0.0.1:" + activeHttpPort + "/#/\n\n"
                    + "Coba tutup aplikasi (tekan Back 2x) lalu buka ulang. "
                    + "Jika tetap gagal, pastikan tidak ada aplikasi lain yang memakai port " + activeHttpPort + ".";
            errorOverlay.setText(text);
            errorOverlay.setVisibility(View.VISIBLE);
        });
    }

    private void inspectWebViewVersion(String ua) {
        if (ua == null) return;
        Matcher m = Pattern.compile("Chrome/([0-9.]+)").matcher(ua);
        if (m.find()) {
            detectedWebViewVersion = m.group(1);
            try {
                int major = Integer.parseInt(detectedWebViewVersion.split("\\.")[0]);
                Log.i(TAG, "Android System WebView Chrome version: " + detectedWebViewVersion + " (major=" + major + ")");
                if (major < 44) {
                    Toast.makeText(
                            this,
                            "WebView terlalu lama (Chrome " + major + "). Perbarui Android System WebView ke v106.",
                            Toast.LENGTH_LONG
                    ).show();
                }
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (nativeStreamPlayer != null) {
            nativeStreamPlayer.onResume();
        }
        if (webView != null) {
            webView.onResume();
        }
        applyImmersiveFullscreen();
    }

    @Override
    protected void onPause() {
        if (nativeStreamPlayer != null) {
            nativeStreamPlayer.onPause();
        }
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveFullscreen() {
        try {
            View decorView = getWindow().getDecorView();
            decorView.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        } catch (Exception e) {
            Log.w(TAG, "Gagal menerapkan immersive fullscreen", e);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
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
                    this,
                    "Tekan Back sekali lagi untuk keluar dari Jam Sholat",
                    Toast.LENGTH_SHORT
            ).show();
        }
    }

    public void scheduleServerPortRestart(int newPort) {
        if (newPort < 1024 || newPort > 65535 || newPort == LanDiscoveryServer.DISCOVERY_PORT) {
            return;
        }
        mainHandler.postDelayed(() -> {
            int previousPort = activeHttpPort;
            if (newPort == previousPort && adminServer != null) {
                return;
            }
            if (adminServer != null) {
                try {
                    adminServer.stop();
                } catch (Exception ignored) {
                }
                adminServer = null;
            }
            try {
                adminServer = new LocalAdminServer(this, newPort);
                adminServer.start();
                activeHttpPort = newPort;
            } catch (Exception e) {
                Log.e(TAG, "Gagal memindahkan LocalAdminServer ke port " + newPort + ", kembali ke " + previousPort, e);
                try {
                    adminServer = new LocalAdminServer(this, previousPort);
                    adminServer.start();
                    activeHttpPort = previousPort;
                } catch (Exception ignored) {
                }
            }
            if (webView != null) {
                webView.clearCache(true);
                webView.loadUrl("http://127.0.0.1:" + activeHttpPort + "/?v=" + System.currentTimeMillis() + "#/");
            }
            Toast.makeText(
                    MainActivity.this,
                    "Port server STB aktif di :" + activeHttpPort,
                    Toast.LENGTH_SHORT
            ).show();
        }, 600L);
    }

    public void loadCustomWebFolder() {
        runOnUiThread(() -> {
            if (webView != null) {
                webView.clearCache(true);
                // Pakai query cache-buster agar WebView Android 6 benar-benar memuat ulang HTML/JS baru (bukan sekadar hash navigation no-op)
                webView.loadUrl("http://127.0.0.1:" + activeHttpPort + "/?v=" + System.currentTimeMillis() + "#/");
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
                Log.w(TAG, "Gagal menyinkronkan ulang BleAdminServer", e);
            }
        }
        runOnUiThread(() -> {
            if (webView != null) {
                String safeJsonString = JSONObject.quote(json != null ? json : "{}");
                webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('stb-settings-updated', { detail: " + safeJsonString + " }));",
                        null
                );
            }
        });
    }

    @Override
    protected void onDestroy() {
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
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
