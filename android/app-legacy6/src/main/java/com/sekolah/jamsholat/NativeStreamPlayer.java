package com.sekolah.jamsholat;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.rtsp.RtspMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import org.json.JSONObject;

/**
 * Native Media3 ExoPlayer controller untuk memutar aliran RTSP (CCTV/Kamera Mimbar)
 * dan HLS (.m3u8) langsung di STB Android 6+ maupun Android 7+ di balik WebView transparan.
 */
public class NativeStreamPlayer {
    private static final String TAG = "JasmaNativePlayer";
    private static final String JS_BRIDGE_NAME = "JasmaNativePlayer";

    private final Activity activity;
    private final WebView webView;
    private final int defaultWebViewBgColor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout videoContainer;
    private TextureView textureView;
    private ExoPlayer player;

    private String activeUrl = null;
    private boolean activeMuted = false;
    private boolean activeFullscreen = true;
    private float boundX = 0f;
    private float boundY = 0f;
    private float boundW = 0f;
    private float boundH = 0f;
    private int videoWidth = 0;
    private int videoHeight = 0;
    private boolean forceRtspTcp = true;
    private int retryCount = 0;
    private boolean destroyed = false;

    private final Runnable retryRunnable = () -> {
        if (!destroyed && activeUrl != null && !activeUrl.isEmpty()) {
            Log.i(TAG, "Mencoba menghubungkan ulang stream (attempt=" + retryCount + ", tcp=" + forceRtspTcp + ")");
            startInternal(activeUrl, activeMuted);
        }
    };

    public NativeStreamPlayer(Activity activity, WebView webView, int defaultWebViewBgColor) {
        this.activity = activity;
        this.webView = webView;
        this.defaultWebViewBgColor = defaultWebViewBgColor;
    }

    public void attach() {
        Runnable task = () -> {
            if (destroyed || webView == null) return;
            ensureVideoLayerAttached();
            webView.addJavascriptInterface(new JsBridge(), JS_BRIDGE_NAME);
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run();
        } else {
            mainHandler.post(task);
        }
    }

    private void ensureVideoLayerAttached() {
        if (videoContainer != null) return;
        ViewParent parent = webView.getParent();
        if (!(parent instanceof ViewGroup)) {
            Log.w(TAG, "Parent WebView bukan ViewGroup, layer video native tidak bisa dipasang.");
            return;
        }
        ViewGroup parentGroup = (ViewGroup) parent;

        videoContainer = new FrameLayout(activity);
        videoContainer.setBackgroundColor(Color.BLACK);
        videoContainer.setVisibility(View.GONE);
        videoContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        textureView = new TextureView(activity);
        FrameLayout.LayoutParams tvLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
                Gravity.TOP | Gravity.START
        );
        textureView.setLayoutParams(tvLp);
        videoContainer.addView(textureView);

        // Pasang tepat di belakang WebView (index 0) agar header, jadwal sholat, modal, dan overlay tetap di atas
        int webIndex = parentGroup.indexOfChild(webView);
        parentGroup.addView(videoContainer, Math.max(0, webIndex));
    }

    public void onPause() {
        mainHandler.post(() -> {
            mainHandler.removeCallbacks(retryRunnable);
            if (player != null) {
                player.setPlayWhenReady(false);
            }
        });
    }

    public void onResume() {
        mainHandler.post(() -> {
            if (!destroyed && activeUrl != null && player != null) {
                player.setPlayWhenReady(true);
            }
        });
    }

    public void destroy() {
        destroyed = true;
        mainHandler.post(() -> {
            mainHandler.removeCallbacks(retryRunnable);
            releasePlayerOnly();
            activeUrl = null;
            if (videoContainer != null) {
                videoContainer.setVisibility(View.GONE);
            }
        });
    }

    private void releasePlayerOnly() {
        if (player != null) {
            try {
                player.clearVideoTextureView(textureView);
                player.stop();
                player.release();
            } catch (Exception e) {
                Log.w(TAG, "Gagal melepas ExoPlayer", e);
            }
            player = null;
        }
        videoWidth = 0;
        videoHeight = 0;
    }

    @OptIn(markerClass = UnstableApi.class)
    private void startInternal(String url, boolean muted) {
        if (destroyed) return;
        ensureVideoLayerAttached();
        if (videoContainer == null || textureView == null) {
            dispatchStateToJs("error", "Layer video native belum siap.", url);
            return;
        }

        mainHandler.removeCallbacks(retryRunnable);
        releasePlayerOnly();

        activeUrl = url;
        activeMuted = muted;

        webView.setBackgroundColor(Color.TRANSPARENT);
        webView.invalidate();
        videoContainer.setVisibility(View.VISIBLE);
        applyTextureBounds();

        dispatchStateToJs("buffering", "Menghubungkan aliran video...", url);

        try {
            DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(activity)
                    .setEnableDecoderFallback(true);

            DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                    .setBufferDurationsMs(2000, 6000, 800, 1500)
                    .build();

            ExoPlayer newPlayer = new ExoPlayer.Builder(activity, renderersFactory)
                    .setLoadControl(loadControl)
                    .build();
            player = newPlayer;
            newPlayer.setVideoTextureView(textureView);
            newPlayer.setVolume(muted ? 0f : 1f);
            newPlayer.setRepeatMode(Player.REPEAT_MODE_OFF);

            newPlayer.addListener(new Player.Listener() {
                @Override
                public void onPlaybackStateChanged(int playbackState) {
                    if (destroyed || player != newPlayer) return;
                    if (playbackState == Player.STATE_BUFFERING) {
                        dispatchStateToJs("buffering", "Memuat stream video...", activeUrl);
                    } else if (playbackState == Player.STATE_READY) {
                        retryCount = 0;
                        dispatchStateToJs("playing", "", activeUrl);
                    } else if (playbackState == Player.STATE_ENDED) {
                        if (isRtsp(activeUrl)) {
                            scheduleReconnect();
                        } else {
                            dispatchStateToJs("ended", "", activeUrl);
                        }
                    }
                }

                @Override
                public void onVideoSizeChanged(VideoSize size) {
                    if (destroyed || player != newPlayer) return;
                    videoWidth = size.width;
                    videoHeight = size.height;
                    applyAspectRatioMatrix();
                }

                @Override
                public void onPlayerError(PlaybackException error) {
                    if (destroyed || player != newPlayer) return;
                    String msg = error != null && error.getMessage() != null
                            ? error.getMessage()
                            : "Gagal memutar aliran video.";
                    Log.w(TAG, "ExoPlayer error (" + maskCredentials(activeUrl) + "): " + msg);
                    dispatchStateToJs("error", msg, activeUrl);
                    if (isRtsp(activeUrl)) {
                        // Ganti transport TCP <-> UDP jika salah satunya ditolak oleh kamera/router
                        forceRtspTcp = !forceRtspTcp;
                    }
                    scheduleReconnect();
                }
            });

            MediaSource mediaSource = buildMediaSource(url);
            if (mediaSource != null) {
                newPlayer.setMediaSource(mediaSource);
            } else {
                newPlayer.setMediaItem(MediaItem.fromUri(Uri.parse(url)));
            }
            newPlayer.setPlayWhenReady(true);
            newPlayer.prepare();
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai ExoPlayer untuk " + maskCredentials(url), e);
            dispatchStateToJs("error", e.getMessage() != null ? e.getMessage() : "Gagal memulai player RTSP.", url);
            scheduleReconnect();
        }
    }

    @OptIn(markerClass = UnstableApi.class)
    private MediaSource buildMediaSource(String url) {
        MediaItem mediaItem = MediaItem.fromUri(Uri.parse(url));
        if (isRtsp(url)) {
            return new RtspMediaSource.Factory()
                    .setForceUseRtpTcp(forceRtspTcp)
                    .setTimeoutMs(10_000L)
                    .createMediaSource(mediaItem);
        }
        if (isHls(url)) {
            DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                    .setAllowCrossProtocolRedirects(true)
                    .setConnectTimeoutMs(10_000)
                    .setReadTimeoutMs(12_000)
                    .setUserAgent("JasmaSTB/5.3");
            return new HlsMediaSource.Factory(httpFactory)
                    .setAllowChunklessPreparation(true)
                    .createMediaSource(mediaItem);
        }
        return null;
    }

    private void scheduleReconnect() {
        if (destroyed || activeUrl == null || activeUrl.isEmpty()) return;
        retryCount++;
        long delayMs = Math.min(12_000L, 3500L + (retryCount * 1500L));
        mainHandler.removeCallbacks(retryRunnable);
        mainHandler.postDelayed(retryRunnable, delayMs);
    }

    private void stopInternal() {
        mainHandler.removeCallbacks(retryRunnable);
        activeUrl = null;
        retryCount = 0;
        forceRtspTcp = true;
        releasePlayerOnly();
        if (videoContainer != null) {
            videoContainer.setVisibility(View.GONE);
        }
        if (webView != null) {
            webView.setBackgroundColor(defaultWebViewBgColor);
        }
        dispatchStateToJs("stopped", "", "");
    }

    private void applyTextureBounds() {
        if (textureView == null || videoContainer == null) return;
        FrameLayout.LayoutParams lp;
        boolean isNormalized = boundW > 0f && boundW <= 1.001f && boundH > 0f && boundH <= 1.001f;
        if (activeFullscreen || (!isNormalized && (boundW <= 10f || boundH <= 10f))) {
            lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Gravity.TOP | Gravity.START
            );
            lp.leftMargin = 0;
            lp.topMargin = 0;
        } else if (isNormalized) {
            int containerW = videoContainer.getWidth();
            int containerH = videoContainer.getHeight();
            if (containerW <= 0 || containerH <= 0) {
                containerW = activity.getResources().getDisplayMetrics().widthPixels;
                containerH = activity.getResources().getDisplayMetrics().heightPixels;
            }
            int wPx = Math.max(1, Math.round(boundW * containerW));
            int hPx = Math.max(1, Math.round(boundH * containerH));
            int xPx = Math.max(0, Math.round(boundX * containerW));
            int yPx = Math.max(0, Math.round(boundY * containerH));
            lp = new FrameLayout.LayoutParams(wPx, hPx, Gravity.TOP | Gravity.START);
            lp.leftMargin = xPx;
            lp.topMargin = yPx;
        } else {
            float density = activity.getResources().getDisplayMetrics().density;
            int wPx = Math.max(1, Math.round(boundW * density));
            int hPx = Math.max(1, Math.round(boundH * density));
            int xPx = Math.max(0, Math.round(boundX * density));
            int yPx = Math.max(0, Math.round(boundY * density));
            lp = new FrameLayout.LayoutParams(wPx, hPx, Gravity.TOP | Gravity.START);
            lp.leftMargin = xPx;
            lp.topMargin = yPx;
        }
        textureView.setLayoutParams(lp);
        textureView.post(this::applyAspectRatioMatrix);
    }

    private void applyAspectRatioMatrix() {
        if (textureView == null || videoWidth <= 0 || videoHeight <= 0) return;
        int viewW = textureView.getWidth();
        int viewH = textureView.getHeight();
        if (viewW <= 0 || viewH <= 0) return;

        float videoRatio = (float) videoWidth / (float) videoHeight;
        float viewRatio = (float) viewW / (float) viewH;

        float scaleX = 1f;
        float scaleY = 1f;
        if (videoRatio > viewRatio) {
            scaleY = viewRatio / videoRatio;
        } else {
            scaleX = videoRatio / viewRatio;
        }
        Matrix matrix = new Matrix();
        matrix.setScale(scaleX, scaleY, viewW / 2f, viewH / 2f);
        textureView.setTransform(matrix);
    }

    private void dispatchStateToJs(String status, String message, String url) {
        if (destroyed || webView == null) return;
        try {
            JSONObject detail = new JSONObject()
                    .put("status", status)
                    .put("message", message != null ? message : "")
                    .put("url", maskCredentials(url));
            String js = "window.dispatchEvent(new CustomEvent('jasma-native-player-state', { detail: "
                    + detail.toString() + " }));";
            mainHandler.post(() -> {
                if (!destroyed && webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            });
        } catch (Exception ignored) {
        }
    }

    private static boolean isRtsp(String url) {
        if (url == null) return false;
        String lower = url.trim().toLowerCase();
        return lower.startsWith("rtsp://") || lower.startsWith("rtsps://");
    }

    private static boolean isHls(String url) {
        if (url == null) return false;
        String lower = url.trim().toLowerCase();
        return lower.contains(".m3u8");
    }

    private static String maskCredentials(String url) {
        if (url == null) return "";
        return url.replaceAll("(?i)(rtsps?://[^:/@]+):([^/@]+)@", "$1:****@");
    }

    private final class JsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void play(String url, boolean muted, float x, float y, float w, float h, boolean fullscreen) {
            if (url == null || url.trim().isEmpty()) {
                mainHandler.post(NativeStreamPlayer.this::stopInternal);
                return;
            }
            final String cleanUrl = url.trim();
            mainHandler.post(() -> {
                boundX = x;
                boundY = y;
                boundW = w;
                boundH = h;
                activeFullscreen = fullscreen;
                if (cleanUrl.equals(activeUrl) && player != null) {
                    activeMuted = muted;
                    player.setVolume(muted ? 0f : 1f);
                    applyTextureBounds();
                    return;
                }
                forceRtspTcp = true;
                retryCount = 0;
                startInternal(cleanUrl, muted);
            });
        }

        @JavascriptInterface
        public void updateBounds(float x, float y, float w, float h, boolean fullscreen) {
            mainHandler.post(() -> {
                boundX = x;
                boundY = y;
                boundW = w;
                boundH = h;
                activeFullscreen = fullscreen;
                applyTextureBounds();
            });
        }

        @JavascriptInterface
        public void setMuted(boolean muted) {
            mainHandler.post(() -> {
                activeMuted = muted;
                if (player != null) {
                    player.setVolume(muted ? 0f : 1f);
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            mainHandler.post(NativeStreamPlayer.this::stopInternal);
        }
    }
}
