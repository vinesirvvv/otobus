package com.ugur.kalemai;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";
    private static final int REQ_FILE = 4711;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private WebViewAssetLoader assetLoader;
    private volatile boolean penButton = false;
    private boolean fullscreen = false;

    // Samsung S Pen yan tuşu basılıyken gelen özel olaylar
    private static final int SPEN_ACTION_DOWN = 211;
    private static final int SPEN_ACTION_UP = 212;
    private static final int SPEN_ACTION_MOVE = 213;
    private static final int SPEN_ACTION_CANCEL = 214;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        createWebView();
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
    }

    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(0xFFF3F4F8);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openExternal(u);
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // WebView çöktüyse uygulamayı kapatmadan yeniden oluştur
                if (web != null) {
                    web.destroy();
                    web = null;
                }
                createWebView();
                web.loadUrl(START_URL);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(Intent.createChooser(intent, "Dosya seç"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    toast("Dosya seçici açılamadı");
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
    }

    /* ---------- kalem yan tuşu ---------- */
    private void updatePenButton(MotionEvent ev, int action) {
        boolean stylus = false, pressed = false;
        for (int i = 0; i < ev.getPointerCount(); i++) {
            int t = ev.getToolType(i);
            if (t == MotionEvent.TOOL_TYPE_STYLUS || t == MotionEvent.TOOL_TYPE_ERASER) stylus = true;
            if (t == MotionEvent.TOOL_TYPE_ERASER) pressed = true;
        }
        if (action >= SPEN_ACTION_DOWN && action <= SPEN_ACTION_MOVE) { stylus = true; pressed = true; }
        if (!stylus) return;
        int bs = ev.getButtonState();
        if ((bs & (MotionEvent.BUTTON_STYLUS_PRIMARY | MotionEvent.BUTTON_STYLUS_SECONDARY | MotionEvent.BUTTON_SECONDARY | MotionEvent.BUTTON_TERTIARY)) != 0) pressed = true;
        if (action == SPEN_ACTION_UP || action == SPEN_ACTION_CANCEL || action == MotionEvent.ACTION_HOVER_EXIT) pressed = (bs & (MotionEvent.BUTTON_STYLUS_PRIMARY | MotionEvent.BUTTON_SECONDARY)) != 0;
        setPenButton(pressed);
    }

    private void setPenButton(boolean pressed) {
        if (pressed == penButton) return;
        penButton = pressed;
        if (web != null) web.evaluateJavascript("window.__penBtn && window.__penBtn(" + pressed + ")", null);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        int action = ev.getActionMasked();
        updatePenButton(ev, action);
        boolean spen = action >= SPEN_ACTION_DOWN && action <= SPEN_ACTION_CANCEL;
        if (spen || (hasStylus(ev) && (ev.getButtonState() != 0 || hasEraserTool(ev)))) {
            // Tuşlu kalem olayını, tarayıcının özel davranışlarına (uzun basma, sağ tık) takılmadan
            // düz kalem dokunuşu olarak ilet. Tuşun basılı olduğunu web tarafı köprüden öğrenir.
            int mapped = action;
            if (action == SPEN_ACTION_DOWN) mapped = MotionEvent.ACTION_DOWN;
            else if (action == SPEN_ACTION_UP) mapped = MotionEvent.ACTION_UP;
            else if (action == SPEN_ACTION_MOVE) mapped = MotionEvent.ACTION_MOVE;
            else if (action == SPEN_ACTION_CANCEL) mapped = MotionEvent.ACTION_CANCEL;
            MotionEvent clean = plainStylusEvent(ev, mapped);
            boolean r = super.dispatchTouchEvent(clean);
            clean.recycle();
            return r;
        }
        return super.dispatchTouchEvent(ev);
    }

    private static boolean hasStylus(MotionEvent ev) {
        for (int i = 0; i < ev.getPointerCount(); i++) {
            int t = ev.getToolType(i);
            if (t == MotionEvent.TOOL_TYPE_STYLUS || t == MotionEvent.TOOL_TYPE_ERASER) return true;
        }
        return false;
    }

    private static boolean hasEraserTool(MotionEvent ev) {
        for (int i = 0; i < ev.getPointerCount(); i++) if (ev.getToolType(i) == MotionEvent.TOOL_TYPE_ERASER) return true;
        return false;
    }

    /** Düğme durumu sıfırlanmış, silgi ucu kaleme çevrilmiş kopya (geçmiş noktalarıyla birlikte). */
    private static MotionEvent plainStylusEvent(MotionEvent ev, int maskedAction) {
        int n = ev.getPointerCount();
        MotionEvent.PointerProperties[] props = new MotionEvent.PointerProperties[n];
        for (int i = 0; i < n; i++) {
            props[i] = new MotionEvent.PointerProperties();
            ev.getPointerProperties(i, props[i]);
            if (props[i].toolType == MotionEvent.TOOL_TYPE_ERASER) props[i].toolType = MotionEvent.TOOL_TYPE_STYLUS;
        }
        int action = maskedAction;
        if (maskedAction == MotionEvent.ACTION_POINTER_DOWN || maskedAction == MotionEvent.ACTION_POINTER_UP) {
            action |= ev.getActionIndex() << MotionEvent.ACTION_POINTER_INDEX_SHIFT;
        }
        int hs = ev.getHistorySize();
        MotionEvent out;
        if (hs == 0) {
            out = MotionEvent.obtain(ev.getDownTime(), ev.getEventTime(), action, n, props, coordsAt(ev, -1),
                    ev.getMetaState(), 0, ev.getXPrecision(), ev.getYPrecision(), ev.getDeviceId(),
                    ev.getEdgeFlags(), ev.getSource(), ev.getFlags());
        } else {
            out = MotionEvent.obtain(ev.getDownTime(), ev.getHistoricalEventTime(0), action, n, props, coordsAt(ev, 0),
                    ev.getMetaState(), 0, ev.getXPrecision(), ev.getYPrecision(), ev.getDeviceId(),
                    ev.getEdgeFlags(), ev.getSource(), ev.getFlags());
            for (int h = 1; h < hs; h++) out.addBatch(ev.getHistoricalEventTime(h), coordsAt(ev, h), ev.getMetaState());
            out.addBatch(ev.getEventTime(), coordsAt(ev, -1), ev.getMetaState());
        }
        return out;
    }

    private static MotionEvent.PointerCoords[] coordsAt(MotionEvent ev, int pos) {
        int n = ev.getPointerCount();
        MotionEvent.PointerCoords[] c = new MotionEvent.PointerCoords[n];
        for (int i = 0; i < n; i++) {
            c[i] = new MotionEvent.PointerCoords();
            if (pos < 0) ev.getPointerCoords(i, c[i]);
            else ev.getHistoricalPointerCoords(i, pos, c[i]);
        }
        return c;
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        updatePenButton(ev, ev.getActionMasked());
        return super.dispatchGenericMotionEvent(ev);
    }

    /* ---------- tam ekran ---------- */
    @SuppressWarnings("deprecation")
    private void applyFullscreen() {
        View d = getWindow().getDecorView();
        if (fullscreen) {
            d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && fullscreen) applyFullscreen();
    }

    private void openExternal(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            toast("Bağlantı açılamadı");
        }
    }

    private void toast(final String msg) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("(window.__onBack && window.__onBack()) ? 1 : 0", value -> {
            if (!"1".equals(value)) finish();
        });
    }

    @Override
    protected void onPause() {
        if (web != null) web.evaluateJavascript("window.__flush && window.__flush()", null);
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** JavaScript'ten çağrılan köprü */
    private class Bridge {
        @JavascriptInterface
        public boolean saveFile(String base64, String name, String mime) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                OutputStream os;
                String where;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Kalem AI");
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return false;
                    os = getContentResolver().openOutputStream(uri);
                    where = "İndirilenler/Kalem AI";
                } else {
                    File dir = new File(getExternalFilesDir(null), "Kalem AI");
                    if (!dir.exists() && !dir.mkdirs()) return false;
                    File f = new File(dir, safe);
                    os = new FileOutputStream(f);
                    where = dir.getAbsolutePath();
                }
                if (os == null) return false;
                os.write(bytes);
                os.close();
                toast("Kaydedildi: " + where + "/" + safe);
                return true;
            } catch (Exception e) {
                toast("Kaydedilemedi: " + e.getMessage());
                return false;
            }
        }

        @JavascriptInterface
        public boolean penButton() {
            return penButton;
        }

        @JavascriptInterface
        public void setFullscreen(boolean on) {
            runOnUiThread(() -> {
                fullscreen = on;
                applyFullscreen();
            });
        }

        @JavascriptInterface
        public boolean share(String base64, String name, String mime) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists() && !dir.mkdirs()) return false;
                File f = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "_"));
                FileOutputStream os = new FileOutputStream(f);
                os.write(bytes);
                os.close();
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try {
                        startActivity(Intent.createChooser(send, "Paylaş"));
                    } catch (Exception e) {
                        toast("Paylaşılamadı");
                    }
                });
                return true;
            } catch (Exception e) {
                toast("Paylaşılamadı: " + e.getMessage());
                return false;
            }
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> openExternal(Uri.parse(url)));
        }
    }
}
