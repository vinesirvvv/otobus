package com.ugur.kalemai;

import android.app.Activity;
import android.content.ClipData;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.database.Cursor;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.media.ExifInterface;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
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

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStreamReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";
    private static final int REQ_FILE = 4711;
    private static final int REQ_SPEECH = 4712;
    private static final int REQ_PHOTO = 4713;
    private static final int REQ_PDF = 4714;

    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    private final ConcurrentHashMap<String, String> results = new ConcurrentHashMap<>();
    private File photoFile;
    private final ConcurrentHashMap<String, StringBuilder> streams = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, HttpURLConnection> conns = new ConcurrentHashMap<>();
    private final Set<String> cancelled = ConcurrentHashMap.newKeySet();
    private TextToSpeech tts;
    private boolean ttsReady = false;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private WebViewAssetLoader assetLoader;
    private volatile boolean penButton = false;
    private boolean fullscreen = false;
    private boolean darkUi = false;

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
        web.setBackgroundColor(0xFFF5F5F8);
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
            d.setSystemUiVisibility(darkUi ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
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

    private void js(final String code) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    private static String readAll(InputStream is) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        is.close();
        return new String(bo.toByteArray(), StandardCharsets.UTF_8);
    }

    private String displayName(Uri uri) {
        String name = "PDF";
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
        }
        return name.replaceAll("(?i)\\.pdf$", "");
    }

    /** PDF sayfalarını JPEG'e çevirip web tarafına verir (PdfRenderer, API 21+). */
    private void renderPdf(final Uri uri) {
        pool.execute(() -> {
            ParcelFileDescriptor pfd = null;
            PdfRenderer r = null;
            try {
                pfd = getContentResolver().openFileDescriptor(uri, "r");
                r = new PdfRenderer(pfd);
                int n = Math.min(r.getPageCount(), 150);
                results.put("pdf_name", displayName(uri));
                for (int i = 0; i < n; i++) {
                    PdfRenderer.Page pg = r.openPage(i);
                    int w = 1400;
                    int h = Math.max(1, Math.round(w * (float) pg.getHeight() / Math.max(1, pg.getWidth())));
                    if (h > 2400) { w = Math.round(w * 2400f / h); h = 2400; }
                    Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    bmp.eraseColor(Color.WHITE);
                    pg.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    pg.close();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.JPEG, 82, bo);
                    bmp.recycle();
                    results.put("pdf_" + i, "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
                    js("window.__pdfProgress && window.__pdfProgress(" + (i + 1) + "," + n + ")");
                }
                results.put("pdf_count", String.valueOf(n));
                js("window.__pdfDone && window.__pdfDone(true)");
            } catch (Exception e) {
                toast("PDF açılamadı: " + e.getMessage());
                js("window.__pdfDone && window.__pdfDone(false)");
            } finally {
                try { if (r != null) r.close(); } catch (Exception ignored) { }
                try { if (pfd != null) pfd.close(); } catch (Exception ignored) { }
            }
        });
    }

    private void handlePhoto() {
        pool.execute(() -> {
            try {
                if (photoFile == null || !photoFile.exists() || photoFile.length() == 0) {
                    js("window.__photoDone && window.__photoDone(false)");
                    return;
                }
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(photoFile.getAbsolutePath(), o);
                int sample = 1;
                while (Math.max(o.outWidth, o.outHeight) / sample > 2400) sample *= 2;
                BitmapFactory.Options o2 = new BitmapFactory.Options();
                o2.inSampleSize = sample;
                Bitmap bmp = BitmapFactory.decodeFile(photoFile.getAbsolutePath(), o2);
                int rot = 0;
                try {
                    int or = new ExifInterface(photoFile.getAbsolutePath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                    if (or == ExifInterface.ORIENTATION_ROTATE_90) rot = 90;
                    else if (or == ExifInterface.ORIENTATION_ROTATE_180) rot = 180;
                    else if (or == ExifInterface.ORIENTATION_ROTATE_270) rot = 270;
                } catch (Exception ignored) {
                }
                float k = Math.min(1f, 1600f / Math.max(bmp.getWidth(), bmp.getHeight()));
                Matrix m = new Matrix();
                m.postScale(k, k);
                if (rot != 0) m.postRotate(rot);
                Bitmap out = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                out.compress(Bitmap.CompressFormat.JPEG, 85, bo);
                results.put("photo", "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
                js("window.__photoDone && window.__photoDone(true)");
            } catch (Exception e) {
                toast("Fotoğraf alınamadı");
                js("window.__photoDone && window.__photoDone(false)");
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_SPEECH) {
            String text = null;
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> r = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (r != null && !r.isEmpty()) text = r.get(0);
            }
            if (text != null) results.put("speech", text);
            js("window.__speechDone && window.__speechDone(" + (text != null) + ")");
            return;
        }
        if (requestCode == REQ_PDF) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) renderPdf(data.getData());
            else js("window.__pdfDone && window.__pdfDone(false)");
            return;
        }
        if (requestCode == REQ_PHOTO) {
            if (resultCode == RESULT_OK) handlePhoto();
            else js("window.__photoDone && window.__photoDone(false)");
            return;
        }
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
        pool.shutdownNow();
        if (tts != null) tts.shutdown();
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

        /** Ağ isteği (CORS ve WebView kısıtlarından bağımsız). Sonuç __httpDone ile bildirilir.
         *  stream=true ise "data:" satırları geldikçe __httpChunk ile bildirilir (SSE). */
        @JavascriptInterface
        public void http(final String id, final String method, final String url, final String headersJson, final String body, final int timeoutMs, final boolean stream) {
            pool.execute(() -> {
                int status = 0;
                String text = "";
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    conns.put(id, c);
                    c.setConnectTimeout(Math.min(15000, Math.max(5000, timeoutMs)));
                    c.setReadTimeout(Math.max(5000, timeoutMs));
                    c.setRequestMethod(method);
                    c.setUseCaches(false);
                    JSONObject h = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
                    Iterator<String> keys = h.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        c.setRequestProperty(k, h.getString(k));
                    }
                    if (body != null && !body.isEmpty() && !"GET".equals(method)) {
                        byte[] b = body.getBytes(StandardCharsets.UTF_8);
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(b.length);
                        OutputStream os = c.getOutputStream();
                        os.write(b);
                        os.close();
                    }
                    status = c.getResponseCode();
                    if (stream && status < 400) {
                        StringBuilder sb = new StringBuilder();
                        streams.put(id, sb);
                        BufferedReader br = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                        String line;
                        while ((line = br.readLine()) != null) {
                            if (cancelled.contains(id)) break;
                            if (line.startsWith("data:")) {
                                synchronized (sb) {
                                    sb.append(line.substring(5).trim()).append('\n');
                                }
                                js("window.__httpChunk && window.__httpChunk(" + JSONObject.quote(id) + ")");
                            }
                        }
                        br.close();
                    } else {
                        InputStream is = status >= 400 ? c.getErrorStream() : c.getInputStream();
                        text = is == null ? "" : readAll(is);
                    }
                } catch (java.net.SocketTimeoutException e) {
                    status = -1;
                    text = "timeout";
                } catch (Exception e) {
                    status = cancelled.contains(id) ? -2 : 0;
                    text = e.getClass().getSimpleName() + ": " + e.getMessage();
                } finally {
                    if (c != null) c.disconnect();
                    conns.remove(id);
                }
                if (cancelled.remove(id)) {
                    streams.remove(id);
                    return;
                }
                results.put(id, text);
                js("window.__httpDone && window.__httpDone(" + JSONObject.quote(id) + "," + status + ")");
            });
        }

        @JavascriptInterface
        public String takeChunks(String id) {
            StringBuilder sb = streams.get(id);
            if (sb == null) return "";
            synchronized (sb) {
                String r = sb.toString();
                sb.setLength(0);
                return r;
            }
        }

        @JavascriptInterface
        public void cancel(String id) {
            cancelled.add(id);
            final HttpURLConnection c = conns.get(id);
            if (c != null) pool.execute(c::disconnect);
        }

        @JavascriptInterface
        public boolean speak(final String text) {
            runOnUiThread(() -> {
                if (tts == null) {
                    tts = new TextToSpeech(MainActivity.this, st -> {
                        ttsReady = st == TextToSpeech.SUCCESS;
                        if (ttsReady) {
                            tts.setLanguage(new Locale("tr", "TR"));
                            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "kalem");
                        } else toast("Sesli okuma bu cihazda yok");
                    });
                } else if (ttsReady) {
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "kalem");
                }
            });
            return true;
        }

        @JavascriptInterface
        public void setDark(final boolean dark) {
            runOnUiThread(() -> {
                try {
                    darkUi = dark;
                    int c = dark ? 0xFF0E0F13 : 0xFFF5F5F8;
                    getWindow().setStatusBarColor(c);
                    getWindow().setNavigationBarColor(dark ? 0xFF0E0F13 : 0xFF000000);
                    if (web != null) web.setBackgroundColor(c);
                    View d = getWindow().getDecorView();
                    int f = d.getSystemUiVisibility();
                    if (dark) f &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR; else f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (!fullscreen) d.setSystemUiVisibility(f);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void stopSpeak() {
            runOnUiThread(() -> {
                if (tts != null) tts.stop();
            });
        }

        @JavascriptInterface
        public String take(String id) {
            String r = results.remove(id);
            return r == null ? "" : r;
        }

        @JavascriptInterface
        public boolean speech() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR");
                    i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Konuş, yazayım…");
                    startActivityForResult(i, REQ_SPEECH);
                } catch (Exception e) {
                    toast("Bu cihazda sesle yazma bulunamadı (Google uygulaması gerekli)");
                    js("window.__speechDone && window.__speechDone(false)");
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean takePhoto() {
            runOnUiThread(() -> {
                try {
                    File dir = new File(getCacheDir(), "share");
                    if (!dir.exists()) dir.mkdirs();
                    photoFile = new File(dir, "foto_" + System.currentTimeMillis() + ".jpg");
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", photoFile);
                    Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    i.putExtra(MediaStore.EXTRA_OUTPUT, uri);
                    i.setClipData(ClipData.newRawUri("foto", uri));
                    i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(i, REQ_PHOTO);
                } catch (Exception e) {
                    toast("Kamera açılamadı");
                    js("window.__photoDone && window.__photoDone(false)");
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean importPdf() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("application/pdf");
                    startActivityForResult(i, REQ_PDF);
                } catch (Exception e) {
                    toast("Dosya seçici açılamadı");
                    js("window.__pdfDone && window.__pdfDone(false)");
                }
            });
            return true;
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
