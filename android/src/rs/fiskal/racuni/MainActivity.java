package rs.fiskal.racuni;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.SharedPreferences;
import android.provider.OpenableColumns;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String ORIGIN = "https://app.local/";
    private static final int REQ_CAMERA = 1;
    private static final int REQ_EXPORT = 2;
    private static final int REQ_IMPORT = 3;
    private static final int REQ_FILE = 4;
    private static final int REQ_PHOTO = 5;
    private static final int REQ_AUTOLOC = 6;
    private Uri photoUri;
    private WebView printView;   // mora da živi dok traje štampa

    private WebView web;
    private android.widget.FrameLayout root;
    private View barTop, barBottom;   // boja ispod statusne i navigacione trake (Android 15+ crta od ivice do ivice)
    private android.widget.LinearLayout overlay;
    private WebView pv;
    private int pvSeq = 0;
    private Db db;

    /** Jezik interfejsa (kv „lang“, inače po zemlji) — za poruke koje pravi Java deo. */
    String lang() {
        String l = db == null ? null : db.kvGet("lang");
        if (l == null || l.isEmpty()) { String c = db == null ? null : db.kvGet("country"); l = "AL".equals(c) ? "sq" : "sr"; }
        return l;
    }
    String tr(String sr, String en, String sq) { String l = lang(); return "en".equals(l) ? en : "sq".equals(l) ? sq : sr; }
    private SftpBackup sftp;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingUrl;
    private boolean pendingScan;
    private boolean pageReady = false;

    // ---------------------------------------------------------------- lifecycle

    /** Android 15+: aplikacija se crta i ispod sistemskih traka — WebView se pomera unutra, a ispod traka stoje obojene trake. */
    private void edgeToEdge(String status, String nav) {
        barTop = new View(this); barBottom = new View(this);
        barTop.setBackgroundColor(Color.parseColor(status)); barBottom.setBackgroundColor(Color.parseColor(nav));
        root.addView(barTop, new android.widget.FrameLayout.LayoutParams(-1, 0, android.view.Gravity.TOP));
        root.addView(barBottom, new android.widget.FrameLayout.LayoutParams(-1, 0, android.view.Gravity.BOTTOM));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            public android.view.WindowInsets onApplyWindowInsets(View v, android.view.WindowInsets ins) {
                android.graphics.Insets b = ins.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets k = ins.getInsets(android.view.WindowInsets.Type.ime());
                int bottom = Math.max(b.bottom, k.bottom);   // tastatura: umesto adjustResize
                android.widget.FrameLayout.LayoutParams lp = (android.widget.FrameLayout.LayoutParams) web.getLayoutParams();
                lp.setMargins(b.left, b.top, b.right, bottom); web.setLayoutParams(lp);
                barTop.getLayoutParams().height = b.top; barTop.requestLayout();
                barBottom.getLayoutParams().height = bottom; barBottom.requestLayout();
                return android.view.WindowInsets.CONSUMED;
            }
        });
        lightBars(!isDark(status));
    }
    private static boolean isDark(String hex) {
        int c = Color.parseColor(hex);
        return (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000 < 128;
    }
    private void lightBars(boolean light) {
        android.view.WindowInsetsController c = getWindow().getInsetsController(); if (c == null) return;
        int m = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        c.setSystemBarsAppearance(light ? m : 0, m);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        android.content.SharedPreferences uiP = getSharedPreferences("ui", MODE_PRIVATE);
        w.setStatusBarColor(Color.parseColor(uiP.getString("status", "#e7eae8")));
        w.setNavigationBarColor(Color.parseColor(uiP.getString("nav", "#ffffff")));

        installCrashLogger();
        db = new Db(this);
        sftp = new SftpBackup(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(uiP.getString("nav", "#ffffff")));
        root = new android.widget.FrameLayout(this);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 35) edgeToEdge(uiP.getString("status", "#e7eae8"), uiP.getString("nav", "#ffffff"));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);

        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            /** Ako prikaz (WebView) pukne, npr. zbog memorije, aplikacija se ne gasi nego se prikaz ponovo pokrene. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                try {
                    android.widget.Toast.makeText(MainActivity.this, "Prikaz je ponovo pokrenut (premalo memorije). Pokušaj sa manjom slikom ili samo donjim delom računa.", android.widget.Toast.LENGTH_LONG).show();
                } catch (Throwable t) { }
                ui.post(new Runnable() { public void run() { recreate(); } });
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("app.local".equals(u.getHost())) return asset(u.getPath());
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("app.local".equals(u.getHost())) return false;
                openExternal(u.toString());
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (pendingScan) { pendingScan = false; js("window.App && App.scan()"); }
                if (pendingUrl != null) {
                    deliverUrl(pendingUrl);
                    pendingUrl = null;
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                ui.post(new Runnable() {
                    public void run() {
                        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(request.getResources());
                        } else {
                            pendingPermission = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                        }
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                if (params != null && params.isCaptureEnabled()) return takePhoto();
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("image/*");
                try {
                    startActivityForResult(Intent.createChooser(i, tr("Izaberi sliku", "Choose an image", "Zgjidh një imazh")), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        handleIntent(getIntent());
        web.loadUrl(ORIGIN + "index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent != null && Widget.SKENIRAJ.equals(intent.getAction())) {   // dugme „Skeniraj“ na widgetu
            if (pageReady) js("window.App && App.scan()"); else pendingScan = true;
            return;
        }
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return;
        String url = intent.getData().toString();
        if (pageReady) deliverUrl(url); else pendingUrl = url;
    }

    private void deliverUrl(String url) {
        js("window.App && App.handleScanned(" + JSONObject.quote(url) + ")");
    }

    @Override
    public void onBackPressed() {
        if (overlay != null) { closeOverlay(); js("window.App && App.onPursClosed && App.onPursClosed()"); return; }
        web.evaluateJavascript("window.App ? App.back() : false", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) MainActivity.super.onBackPressed();
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        if (anyDirty()) { ui.removeCallbacks(autoBackupTask); autoBackup(); }
        js("window.App && App.onPause()");
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        js("window.App && App.onSystemTheme && App.onSystemTheme(" + isSystemDark() + ")");
    }

    boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (anyDirty()) { ui.removeCallbacks(autoBackupTask); ui.postDelayed(autoBackupTask, 3000); }   // npr. bekap odložen zbog roaminga
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == REQ_CAMERA && pendingPermission != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                pendingPermission.grant(pendingPermission.getResources());
            } else {
                pendingPermission.deny();
                toast(tr("Bez dozvole za kameru skeniranje nije moguće", "Scanning is not possible without camera permission", "Pa leje për kamerën skanimi nuk është i mundur"));
            }
            pendingPermission = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_AUTOLOC) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri u = data.getData();
                try {
                    getContentResolver().takePersistableUriPermission(u,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (Exception ignored) { }
                prefs().edit().putString("uri", u.toString()).putString("err", "").apply();
                backupNow();
            }
            return;
        }
        if (requestCode == REQ_PHOTO) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(resultCode == RESULT_OK && photoUri != null ? new Uri[]{photoUri} : null);
                fileCallback = null;
            }
            return;
        }
        if (requestCode == REQ_FILE) {
            if (fileCallback != null) {
                Uri[] r = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) r = new Uri[]{data.getData()};
                fileCallback.onReceiveValue(r);
                fileCallback = null;
            }
            return;
        }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        final Uri uri = data.getData();
        if (requestCode == REQ_EXPORT) {
            new Thread(new Runnable() {
                public void run() {
                    try {
                        OutputStream os = getContentResolver().openOutputStream(uri, "wt");
                        os.write(db.exportJson().getBytes(StandardCharsets.UTF_8));
                        os.close();
                        js("App.onBackupDone(true," + JSONObject.quote("Bekap je sačuvan") + ")");
                    } catch (Exception e) {
                        js("App.onBackupDone(false," + JSONObject.quote("Greška: " + e.getMessage()) + ")");
                    }
                }
            }).start();
        } else if (requestCode == REQ_IMPORT) {
            new Thread(new Runnable() {
                public void run() {
                    try {
                        InputStream is = getContentResolver().openInputStream(uri);
                        String txt = new String(readAll(is), StandardCharsets.UTF_8);
                        is.close();
                        int n = db.importJson(txt);
                        ui.post(new Runnable() { public void run() { markDirty(); } });
                        js("App.onImportDone(true," + JSONObject.quote("Vraćeno računa: " + n) + ")");
                    } catch (Exception e) {
                        js("App.onImportDone(false," + JSONObject.quote("Neispravan bekap: " + e.getMessage()) + ")");
                    }
                }
            }).start();
        }
    }

    // ---------------------------------------------------------------- helpers

    private void js(final String code) {
        ui.post(new Runnable() {
            public void run() { web.evaluateJavascript(code, null); }
        });
    }

    private void toast(final String msg) {
        ui.post(new Runnable() {
            public void run() { Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show(); }
        });
    }

    // ---------------------------------------------------------------- zapis o padu aplikacije
    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    java.io.StringWriter sw = new java.io.StringWriter();
                    e.printStackTrace(new java.io.PrintWriter(sw));
                    String txt = sw.toString();
                    if (txt.length() > 6000) txt = txt.substring(0, 6000);
                    getSharedPreferences("crash", MODE_PRIVATE).edit()
                            .putString("last", "Verzija " + BuildInfo.VERSION + " · " + new Date() + "\nNit: " + t.getName() + "\n" + txt).commit();
                } catch (Throwable ignored) { }
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
    }

    /** Pošalji trenutni bekap kao fajl preko „Podeli” (npr. Google Drive-u). */
    void shareBackupNamed(String name, String title) {
        try {
            File dir = new File(getCacheDir(), "share");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            File f = new File(dir, name);
            FileOutputStream fo = new FileOutputStream(f);
            fo.write(db.exportJson().getBytes(StandardCharsets.UTF_8));
            fo.close();
            Uri uri = Uri.parse("content://rs.fiskal.racuni.files/" + Uri.encode(name));
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_STREAM, uri);
            i.putExtra(Intent.EXTRA_SUBJECT, name);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            launch(Intent.createChooser(i, title), -1);
        } catch (Exception e) {
            toast(tr("Greška: ", "Error: ", "Gabim: ") + e.getMessage());
        }
    }

    // ---------------------------------------------------------------- automatski bekap (Google Drive ili druga lokacija preko SAF-a)
    private SharedPreferences prefs() { return getSharedPreferences("backup", MODE_PRIVATE); }

    private final Runnable autoBackupTask = new Runnable() { public void run() { autoBackup(); } };
    private volatile boolean resumed = false;

    private boolean anyDirty() {
        return (prefs().getBoolean("dirty", false) && prefs().getString("uri", "").length() > 0)
                || (sftp.p().getBoolean("dirty", false) && sftp.enabled());
    }

    /** Da li telefon trenutno ide na internet preko mobilne mreže u roamingu (Wi-Fi se ne računa). */
    boolean isRoaming() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            android.net.Network n = cm.getActiveNetwork();
            if (n == null) return false;
            android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(n);
            if (nc == null || !nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)) return false;
            if (android.os.Build.VERSION.SDK_INT >= 28)
                return !nc.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING);
            android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager) getSystemService(TELEPHONY_SERVICE);
            return tm != null && tm.isNetworkRoaming();
        } catch (Throwable e) {
            return false;
        }
    }

    /** Automatski bekap: u roamingu prvo pita (samo dok je aplikacija otvorena), inače radi odmah. */
    void autoBackup() {
        if (!anyDirty()) return;
        if (isRoaming()) {
            long last = prefs().getLong("roamAsked", 0);
            if (resumed && System.currentTimeMillis() - last > 2 * 3600 * 1000L) {
                prefs().edit().putLong("roamAsked", System.currentTimeMillis()).apply();
                int kb = 1;
                try { kb = Math.max(1, db.exportJson().length() / 1024); } catch (Throwable ignored) { }
                js("window.App && App.askRoamingBackup && App.askRoamingBackup(" + kb + ")");
            }
            return;   // ostaje „čeka bekap” dok ne potvrdiš ili dok ne izađeš iz roaminga
        }
        backupNow();
    }

    /** Posle svake izmene podataka: bekap za 20 s (više izmena zaredom = jedan bekap). */
    void markDirty() {
        prefs().edit().putBoolean("dirty", true).apply();
        sftp.p().edit().putBoolean("dirty", true).apply();
        ui.removeCallbacks(autoBackupTask);
        ui.postDelayed(autoBackupTask, 8000);
    }

    void backupNow() {
        final String us = prefs().getString("uri", "");
        if (sftp.enabled()) sftpUpload(false);
        if (us.length() == 0) return;
        new Thread(new Runnable() {
            public void run() {
                synchronized (MainActivity.this) {
                    Uri u = Uri.parse(us);
                    byte[] data;
                    try { data = db.exportJson().getBytes(StandardCharsets.UTF_8); }
                    catch (Throwable e) { prefs().edit().putString("err", "Greška u bazi: " + e.getMessage()).apply(); return; }
                    String err = null;
                    for (String mode : new String[]{"wt", "rwt", "w"}) {
                        try {
                            OutputStream os = getContentResolver().openOutputStream(u, mode);
                            if (os == null) throw new Exception("lokacija nije dostupna");
                            os.write(data);
                            os.flush();
                            os.close();
                            err = null;
                            break;
                        } catch (SecurityException e) {
                            err = "Nema dozvole za upis — izaberi lokaciju ponovo";
                            break;
                        } catch (Throwable e) {
                            err = e.getMessage() == null ? e.toString() : e.getMessage();
                        }
                    }
                    SharedPreferences.Editor ed = prefs().edit();
                    if (err == null) ed.putLong("ok", System.currentTimeMillis()).putString("err", "").putBoolean("dirty", false);
                    else ed.putString("err", err).putLong("errAt", System.currentTimeMillis());
                    ed.apply();
                    js("window.App && App.onAutoBackup && App.onAutoBackup()");
                }
            }
        }).start();
    }

    /** Bekap na Linux server (SFTP). report=true: poruka korisniku i kad uspe. */
    void sftpUpload(final boolean report) {
        new Thread(new Runnable() {
            public void run() {
                synchronized (sftp) {
                    String err = null;
                    try {
                        sftp.upload(db.exportJson().getBytes(StandardCharsets.UTF_8));
                    } catch (Throwable e) {
                        err = SftpBackup.friendly(e);
                    }
                    SharedPreferences.Editor ed = sftp.p().edit();
                    if (err == null) ed.putLong("ok", System.currentTimeMillis()).putString("err", "").putBoolean("dirty", false);
                    else ed.putString("err", err).putLong("errAt", System.currentTimeMillis());
                    ed.apply();
                    if (report) js("App.onSftpDone(" + (err == null) + "," + JSONObject.quote(err == null ? "Bekap je poslat na server" : "Greška: " + err) + ")");
                    else js("window.App && App.onAutoBackup && App.onAutoBackup()");
                }
            }
        }).start();
    }

    String backupInfo() {
        try {
            SharedPreferences p = prefs();
            JSONObject o = new JSONObject();
            String us = p.getString("uri", "");
            o.put("set", us.length() > 0);
            o.put("name", p.getString("name", "fiskalni-racuni-bekap.json"));
            o.put("ok", p.getLong("ok", 0));
            o.put("err", p.getString("err", ""));
            o.put("dirty", p.getBoolean("dirty", false));
            if (us.length() > 0) {
                Uri u = Uri.parse(us);
                String auth = u.getAuthority() == null ? "" : u.getAuthority().toLowerCase(Locale.ROOT);
                o.put("gdrive", auth.contains("com.google.android.apps.docs"));
                o.put("local", auth.contains("externalstorage") || auth.contains("media.documents") || auth.contains("downloads"));
                o.put("provider", auth);
                try {
                    Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
                    if (c != null) { try { if (c.moveToFirst()) o.put("file", c.getString(0)); } finally { c.close(); } }
                } catch (Exception ignored) { }
            }
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    // ---------------------------------------------------------------- PURS provera ručnim unosom (kad QR nije čitljiv)
    private static final String PURS_DETECT =
            "(function(){var t=document.body?(document.body.innerText||''):'';" +
            "if(!/=+\\s*(ФИСКАЛНИ РАЧУН|FISKALNI RA[ČC]UN)\\s*=+/i.test(t))return '';" +
            "return location.href+'\\n'+document.documentElement.outerHTML;})()";

    /** Prikazuje sajt Poreske uprave unutar aplikacije, popunjava formu podacima sa računa
     *  i čeka da se pojavi račun; tada stranicu vraća aplikaciji i zatvara se. */
    void openOverlay(final String url, final String fillScript) {
        closeOverlay();
        final int seq = ++pvSeq;
        float dp = getResources().getDisplayMetrics().density;
        overlay = new android.widget.LinearLayout(this);
        overlay.setOrientation(android.widget.LinearLayout.VERTICAL);
        overlay.setBackgroundColor(Color.WHITE);
        android.widget.LinearLayout bar = new android.widget.LinearLayout(this);
        bar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        bar.setPadding((int) (12 * dp), (int) (8 * dp), (int) (8 * dp), (int) (8 * dp));
        bar.setBackgroundColor(Color.parseColor("#2b3bd3"));
        android.widget.TextView t = new android.widget.TextView(this);
        t.setText("Proveri podatke i pokreni proveru na sajtu Poreske uprave");
        t.setTextColor(Color.WHITE);
        t.setTextSize(14);
        bar.addView(t, new android.widget.LinearLayout.LayoutParams(0, -2, 1));
        android.widget.Button close = new android.widget.Button(this);
        close.setText("Zatvori");
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { closeOverlay(); js("window.App && App.onPursClosed && App.onPursClosed()"); }
        });
        bar.addView(close);
        overlay.addView(bar, new android.widget.LinearLayout.LayoutParams(-1, -2));
        pv = new WebView(this);
        pv.getSettings().setJavaScriptEnabled(true);
        pv.getSettings().setDomStorageEnabled(true);
        pv.setWebViewClient(new WebViewClient() {
            boolean filled = false;
            @Override
            public void onPageFinished(WebView v, String u) {
                if (!filled && fillScript != null && fillScript.length() > 0) {
                    filled = true;
                    v.evaluateJavascript(fillScript, null);
                }
            }
        });
        overlay.addView(pv, new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(overlay, new android.widget.FrameLayout.LayoutParams(-1, -1));
        pv.loadUrl(url);
        pollOverlay(seq);
    }

    private void pollOverlay(final int seq) {
        ui.postDelayed(new Runnable() {
            public void run() {
                if (pv == null || seq != pvSeq) return;
                pv.evaluateJavascript(PURS_DETECT, new ValueCallback<String>() {
                    public void onReceiveValue(String r) {
                        if (seq != pvSeq) return;
                        String s = "";
                        try { Object o = new org.json.JSONTokener(r).nextValue(); if (o instanceof String) s = (String) o; } catch (Exception ignored) { }
                        if (s.length() > 0) {
                            int nl = s.indexOf('\n');
                            String u = s.substring(0, nl), html = s.substring(nl + 1);
                            closeOverlay();
                            js("App.onPursPage(" + JSONObject.quote(u) + "," + JSONObject.quote(html) + ")");
                        } else pollOverlay(seq);
                    }
                });
            }
        }, 1200);
    }

    void closeOverlay() {
        pvSeq++;
        if (overlay != null) {
            root.removeView(overlay);
            try { pv.destroy(); } catch (Throwable ignored) { }
        }
        overlay = null;
        pv = null;
    }

    /** Fotografisanje sistemskom kamerom (ona sama bira makro/ultra-wide objektiv i fokus na blizinu). */
    private boolean takePhoto() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            fileCallback.onReceiveValue(null); fileCallback = null;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            toast(tr("Dozvoli kameru pa pokušaj ponovo", "Allow the camera and try again", "Lejo kamerën dhe provo sërish"));
            return true;
        }
        try {
            File dir = new File(getCacheDir(), "photo");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            String name = "racun-" + System.currentTimeMillis() + ".jpg";
            new File(dir, name).createNewFile();
            photoUri = Uri.parse("content://rs.fiskal.racuni.files/photo/" + name);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
            i.setClipData(ClipData.newRawUri("", photoUri));
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i, REQ_PHOTO);
            return true;
        } catch (Exception e) {
            if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
            toast(tr("Ne mogu da otvorim kameru", "Cannot open the camera", "Nuk mund ta hap kamerën"));
            return true;
        }
    }

    private void launch(final Intent i, final int req) {
        ui.post(new Runnable() {
            public void run() {
                try {
                    if (req >= 0) startActivityForResult(i, req); else startActivity(i);
                } catch (Exception e) {
                    toast(tr("Nije pronađena aplikacija za ovu radnju", "No app found for this action", "Nuk u gjet aplikacion për këtë veprim"));
                }
            }
        });
    }

    /** Lokacija prodavnice u aplikaciji za mape (Google Maps ili druga koja podržava geo:). */
    private void openMap(String query) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(query)));
            startActivity(i);
        } catch (Exception e) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW,
                        Uri.parse("https://www.google.com/maps/search/?api=1&query=" + Uri.encode(query))));
            } catch (Exception e2) {
                toast(tr("Nema aplikacije za mape", "No maps app", "Nuk ka aplikacion hartash"));
            }
        }
    }

    private void openExternal(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            // ne vraćaj PURS link nazad u ovu aplikaciju — otvori ga u pregledaču
            Intent chooser = Intent.createChooser(i, tr("Otvori u pregledaču", "Open in browser", "Hape në shfletues"));
            chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new android.content.ComponentName[]{
                    new android.content.ComponentName(this, MainActivity.class)});
            startActivity(chooser);
        } catch (Exception e) {
            toast(tr("Nema aplikacije za otvaranje linka", "No app to open the link", "Nuk ka aplikacion për të hapur lidhjen"));
        }
    }

    private String uaCache = null;
    /** Pravi identitet pregledača (WebView/Chrome) — neki sajtovi odbijaju „nepoznate” programe. */
    String browserUa() {
        if (uaCache == null) {
            try { uaCache = android.webkit.WebSettings.getDefaultUserAgent(this); } catch (Throwable t) { uaCache = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"; }
        }
        return uaCache;
    }

    private static byte[] readAll(InputStream is) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }

    private static final Map<String, String> MIME = new HashMap<String, String>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "application/javascript");
        MIME.put("css", "text/css");
        MIME.put("png", "image/png");
        MIME.put("svg", "image/svg+xml");
        MIME.put("json", "application/json");
        MIME.put("wasm", "application/wasm");
        MIME.put("woff2", "font/woff2");
    }

    private WebResourceResponse asset(String path) {
        if (path == null || path.equals("/")) path = "/index.html";
        String ext = path.substring(path.lastIndexOf('.') + 1);
        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
        try {
            InputStream is = getAssets().open("www" + path);
            WebResourceResponse r = new WebResourceResponse(mime, "UTF-8", is);
            Map<String, String> h = new HashMap<String, String>();
            h.put("Cache-Control", "no-cache");
            r.setResponseHeaders(h);
            return r;
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private static String stamp() {
        return new SimpleDateFormat("yyyy-MM-dd_HHmm", Locale.US).format(new Date());
    }

    // ---------------------------------------------------------------- JS bridge

    public class Bridge {

        /** POST zahtev (npr. provera računa u Crnoj Gori vraća JSON sa stavkama). */
        @JavascriptInterface
        public void fetchPost(final String url, final String body, final String contentType, final String cbId) {
            new Thread(new Runnable() {
                public void run() {
                    boolean ok = false;
                    String res;
                    try {
                        URL u = new URL(url);
                        if (!"https".equals(u.getProtocol())) throw new Exception("Dozvoljen je samo https link");
                        HttpURLConnection c = (HttpURLConnection) u.openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(20000);
                        c.setRequestMethod("POST");
                        c.setDoOutput(true);
                        c.setRequestProperty("User-Agent", browserUa());
                        c.setRequestProperty("Content-Type", contentType);
                        c.setRequestProperty("Accept", "application/json, text/plain, */*");
                        OutputStream os = c.getOutputStream();
                        os.write(body.getBytes(StandardCharsets.UTF_8));
                        os.close();
                        int code = c.getResponseCode();
                        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                        res = is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8);
                        if (code >= 400) res = "HTTP " + code + " " + res;
                        else ok = true;
                        c.disconnect();
                    } catch (Throwable e) {
                        res = e.getClass().getSimpleName() + ": " + e.getMessage();
                    }
                    js("App.onFetched(" + JSONObject.quote(cbId) + "," + ok + "," + JSONObject.quote(res) + ")");
                }
            }).start();
        }

        /** Preuzima stranicu (PURS verifikacija) u pozadini; rezultat vraća u App.onFetched(id, ok, tekst). */
        @JavascriptInterface
        public void fetchUrl(final String url, final String cbId) {
            new Thread(new Runnable() {
                public void run() {
                    boolean ok = false;
                    String body;
                    try {
                        URL u = new URL(url);
                        if (!"https".equals(u.getProtocol())) throw new Exception("Dozvoljen je samo https link");
                        HttpURLConnection c = (HttpURLConnection) u.openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(20000);
                        c.setInstanceFollowRedirects(true);
                        c.setRequestProperty("User-Agent", browserUa());
                        c.setRequestProperty("Accept", "text/html,application/xhtml+xml");
                        c.setRequestProperty("Accept-Language", "sr-RS,sr;q=0.9");
                        int code = c.getResponseCode();
                        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                        body = is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8);
                        if (code >= 400) body = "HTTP " + code;
                        else ok = true;
                        c.disconnect();
                    } catch (Exception e) {
                        body = e.getClass().getSimpleName() + ": " + e.getMessage();
                    }
                    js("App.onFetched(" + JSONObject.quote(cbId) + "," + ok + "," + JSONObject.quote(body) + ")");
                }
            }).start();
        }

        /**
         * Rezervni način: stranicu otvara skriveni pregledač (kao Chrome), izvršava JavaScript na stranici
         * i vraća HTML kad se pojavi žurnal računa (ili posle ~20 s). Za stranice koje sadržaj učitavaju naknadno
         * ili ne vole „robote”.
         */
        @JavascriptInterface
        public void fetchRendered(final String url, final String cbId) {
            if (url == null || !url.startsWith("https://")) { js("App.onFetched(" + JSONObject.quote(cbId) + ",false,\"samo https\")"); return; }
            ui.post(new Runnable() {
                public void run() {
                    final WebView hw = new WebView(MainActivity.this);
                    final boolean[] done = {false};
                    final int[] tries = {0};
                    hw.getSettings().setJavaScriptEnabled(true);
                    hw.getSettings().setDomStorageEnabled(true);
                    hw.setAlpha(0f);
                    root.addView(hw, new android.widget.FrameLayout.LayoutParams(4, 4));
                    final Runnable[] poll = new Runnable[1];
                    poll[0] = new Runnable() {
                        public void run() {
                            if (done[0]) return;
                            hw.evaluateJavascript("(function(){return document.documentElement?document.documentElement.outerHTML:''})()", new ValueCallback<String>() {
                                public void onReceiveValue(String v) {
                                    if (done[0]) return;
                                    String html = "";
                                    try { html = new JSONArray("[" + v + "]").getString(0); } catch (Exception e) { }
                                    tries[0]++;
                                    boolean ready = html.contains("ФИСКАЛНИ РАЧУН") || html.contains("FISKALNI RA") || html.contains("није пронађен");
                                    if (ready || tries[0] >= 25) {
                                        done[0] = true;
                                        js("App.onFetched(" + JSONObject.quote(cbId) + "," + (html.length() > 0) + "," + JSONObject.quote(html) + ")");
                                        try { root.removeView(hw); hw.destroy(); } catch (Throwable t) { }
                                    } else ui.postDelayed(poll[0], 800);
                                }
                            });
                        }
                    };
                    hw.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String u) { ui.postDelayed(poll[0], 600); }
                    });
                    hw.loadUrl(url);
                    ui.postDelayed(poll[0], 4000);
                }
            });
        }

        @JavascriptInterface
        public String dbList() { return db.list(); }

        @JavascriptInterface
        public String dbGet(long id) { return db.get(id); }

        @JavascriptInterface
        public long dbFindByUrl(String url) { return db.findByUrl(url); }

        @JavascriptInterface
        public String dbSearch(String q) { return db.search(q); }

        @JavascriptInterface
        public String dbSearchHits(String q) { return db.searchHits(q); }

        @JavascriptInterface
        public String kvGet(String k) { return db.kvGet(k); }

        @JavascriptInterface
        public void kvSet(String k, String v) { db.kvSet(k, v); markDirtyUi(); }

        private void markDirtyUi() { ui.post(new Runnable() { public void run() { markDirty(); } }); }

        @JavascriptInterface
        public long dbSave(String url, String journal, String meta) { markDirtyUi(); return db.save(url, journal, meta); }

        @JavascriptInterface
        public void dbDelete(long id) { db.delete(id); markDirtyUi(); }

        @JavascriptInterface
        public String backupInfo() { return MainActivity.this.backupInfo(); }

        @JavascriptInterface
        public String sftpInfo() { return sftp.info(); }

        @JavascriptInterface
        public void pursOverlay(final String url, final String fillScript) {
            if (url == null || !(url.startsWith("https://suf.purs.gov.rs/") || url.startsWith("https://suf.poreskaupravars.org/"))) return;
            ui.post(new Runnable() { public void run() { openOverlay(url, fillScript); } });
        }

        @JavascriptInterface
        public boolean isSystemDark() { return MainActivity.this.isSystemDark(); }

        /** Boje sistemskih traka prema temi aplikacije. */
        @JavascriptInterface
        public void setBars(final String status, final String nav, final boolean darkTheme) {
            ui.post(new Runnable() {
                public void run() {
                    try {
                        Window w = getWindow();
                        w.setStatusBarColor(Color.parseColor(status));
                        w.setNavigationBarColor(Color.parseColor(nav));
                        View d = w.getDecorView();
                        int f = d.getSystemUiVisibility();
                        int light = View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (darkTheme) f &= ~light; else f |= light;
                        d.setSystemUiVisibility(f);
                        web.setBackgroundColor(Color.parseColor(nav));
                        if (barTop != null) { barTop.setBackgroundColor(Color.parseColor(status)); barBottom.setBackgroundColor(Color.parseColor(nav)); lightBars(!darkTheme); }
                        getSharedPreferences("ui", MODE_PRIVATE).edit().putString("status", status).putString("nav", nav).apply();
                    } catch (Throwable ignored) { }
                }
            });
        }

        /** Tekst poslednjeg pada aplikacije (ako ga je bilo) — prikazuje se jednom pri sledećem pokretanju. */
        @JavascriptInterface
        public String lastCrash() {
            SharedPreferences c = getSharedPreferences("crash", MODE_PRIVATE);
            String t = c.getString("last", "");
            c.edit().remove("last").apply();
            return t;
        }

        /** Sačuvaj podešavanja servera i odmah probaj bekap. Vraća "" ili grešku. */
        @JavascriptInterface
        public String sftpSave(String json) {
            try { sftp.save(json); } catch (Throwable e) { return String.valueOf(e); }
            if (sftp.enabled()) sftpUpload(true);
            return "";
        }

        @JavascriptInterface
        public void sftpBackupNow() { sftpUpload(true); }

        @JavascriptInterface
        public String sftpGenKey() {
            try { return sftp.generateKey(); } catch (Throwable e) { return "ERR:" + e; }
        }

        @JavascriptInterface
        public void sftpForgetHostKey() { sftp.forgetHostKey(); }

        @JavascriptInterface
        public void sftpRestore() {
            new Thread(new Runnable() {
                public void run() {
                    try {
                        int n = db.importJson(new String(sftp.download(), StandardCharsets.UTF_8));
                        ui.post(new Runnable() { public void run() { markDirty(); } });
                        js("App.onImportDone(true," + JSONObject.quote("Vraćeno sa servera računa: " + n) + ")");
                    } catch (Throwable e) {
                        js("App.onImportDone(false," + JSONObject.quote("Greška: " + SftpBackup.friendly(e)) + ")");
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void copyText(String t) {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("tekst", t));
        }

        @JavascriptInterface
        public void backupNow() { MainActivity.this.backupNow(); }

        @JavascriptInterface
        public boolean isRoaming() { return MainActivity.this.isRoaming(); }

        /** Zemlja mobilne mreže na koju je telefon prijavljen (ISO, npr. "RO"); prazno ako nema signala. */
        @JavascriptInterface
        public String networkCountry() {
            try {
                android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager) getSystemService(android.content.Context.TELEPHONY_SERVICE);
                String c = tm == null ? null : tm.getNetworkCountryIso();
                return c == null ? "" : c.toUpperCase(Locale.US);
            } catch (Throwable t) { return ""; }
        }

        /** Odgovor na pitanje o bekapu u roamingu. */
        @JavascriptInterface
        public void roamingAnswer(boolean yes) {
            if (yes) MainActivity.this.backupNow();
            else prefs().edit().putLong("roamAsked", System.currentTimeMillis()).apply();
        }

        @JavascriptInterface
        public void chooseBackupLocation(String name) {
            if (name == null || name.trim().length() == 0) name = "fiskalni-racuni-bekap.json";
            name = name.trim();
            if (!name.toLowerCase(Locale.ROOT).endsWith(".json")) name += ".json";
            prefs().edit().putString("name", name).apply();
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE, name);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            launch(i, REQ_AUTOLOC);
        }

        /** OneDrive ne podržava „Sačuvaj kao” (ACTION_CREATE_DOCUMENT), samo otvaranje postojećeg fajla.
         *  Zato: 1) početni fajl se pošalje u OneDrive preko „Podeli”, 2) zatim se taj fajl izabere ovde. */
        @JavascriptInterface
        public void sendInitialBackup(String name) {
            if (name == null || name.trim().length() == 0) name = "fiskalni-racuni-bekap.json";
            name = name.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
            if (!name.toLowerCase(Locale.ROOT).endsWith(".json")) name += ".json";
            prefs().edit().putString("name", name).apply();
            shareBackupNamed(name, "Pošalji bekap");
        }

        @JavascriptInterface
        public void pickExistingBackup() {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            launch(i, REQ_AUTOLOC);
        }

        @JavascriptInterface
        public void exportBackup() {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE, "fiskalni-racuni-" + stamp() + ".json");
            launch(i, REQ_EXPORT);
        }

        @JavascriptInterface
        public void importBackup() {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
            launch(i, REQ_IMPORT);
        }

        /** Deli bekap fajl (npr. u Google Drive). */
        @JavascriptInterface
        public void shareBackup() { shareBackupNamed("fiskalni-racuni-" + stamp() + ".json", "Pošalji bekap"); }

        /** Podaci za widget na početnom ekranu. */
        @JavascriptInterface
        public void setWidget(String json) { Widget.save(MainActivity.this, json); }

        /** Budući podsetnici iz JS-a: [{id, at, title, text}] (zamenjuje prethodni spisak). */
        @JavascriptInterface
        public void setReminders(String json) { Podsetnici.save(MainActivity.this, json); }

        /** Obaveštenje odmah (npr. prekoračen budžet). */
        @JavascriptInterface
        public void notifyNow(String id, String title, String text) { Podsetnici.show(MainActivity.this, id, title, text); }

        /** Na Androidu 13+ traži dozvolu za obaveštenja (samo jednom, kad zatreba). */
        @JavascriptInterface
        public void askNotifications() {
            if (android.os.Build.VERSION.SDK_INT < 33) return;
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return;
            SharedPreferences p = getSharedPreferences("podsetnici", MODE_PRIVATE);
            if (p.getBoolean("asked", false)) return;
            p.edit().putBoolean("asked", true).apply();
            ui.post(new Runnable() { public void run() { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 77); } });
        }

        /** Deli fajl napravljen u JS-u (npr. izvoz u .xlsx): sadržaj stiže kao base64. */
        @JavascriptInterface
        public void shareFile(String name, String mime, String b64) {
            try {
                name = name.replaceAll("[^A-Za-z0-9._-]", "_");
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File f = new File(dir, name);
                FileOutputStream fo = new FileOutputStream(f);
                fo.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT));
                fo.close();
                Uri uri = Uri.parse("content://rs.fiskal.racuni.files/" + Uri.encode(name));
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.putExtra(Intent.EXTRA_SUBJECT, name);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                launch(Intent.createChooser(i, tr("Sačuvaj ili pošalji", "Save or send", "Ruaj ose dërgo")), -1);
            } catch (Exception e) {
                toast(tr("Greška: ", "Error: ", "Gabim: ") + e.getMessage());
            }
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.putExtra(Intent.EXTRA_TEXT, text);
            launch(Intent.createChooser(i, tr("Podeli račun", "Share receipt", "Ndaj faturën")), -1);
        }

        /** Sistemski dijalog za štampu — u njemu je i „Sačuvaj kao PDF”. */
        @JavascriptInterface
        public void printHtml(final String html, final String name) {
            ui.post(new Runnable() {
                public void run() {
                    final WebView pw = new WebView(MainActivity.this);
                    pw.getSettings().setJavaScriptEnabled(false);
                    pw.setWebViewClient(new WebViewClient() {
                        boolean done = false;
                        @Override
                        public void onPageFinished(WebView v, String url) {
                            if (done) return;
                            done = true;
                            try {
                                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                                PrintAttributes attrs = new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME).build();
                                pm.print(name, v.createPrintDocumentAdapter(name), attrs);
                            } catch (Exception e) {
                                toast(tr("Štampa nije dostupna", "Printing is not available", "Printimi nuk është i disponueshëm"));
                            }
                        }
                    });
                    printView = pw;
                    pw.loadDataWithBaseURL("https://app.local/", html, "text/html", "UTF-8", null);
                }
            });
        }

        @JavascriptInterface
        public void openExternal(String url) { MainActivity.this.openExternal(url); }

        @JavascriptInterface
        public void openMap(final String q) {
            ui.post(new Runnable() { public void run() { MainActivity.this.openMap(q); } });
        }

        @JavascriptInterface
        public void toast(String msg) { MainActivity.this.toast(msg); }

        @JavascriptInterface
        public void vibrate() {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) v.vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE));
            } catch (Exception ignored) { }
        }
    }

    // ---------------------------------------------------------------- SQLite

    static class Db extends SQLiteOpenHelper {
        Db(Activity a) { super(a, "racuni.db", null, 2); }

        @Override
        public void onCreate(SQLiteDatabase d) {
            d.execSQL("CREATE TABLE racuni (" +
                    "id INTEGER PRIMARY KEY AUTOINCREMENT," +
                    "url TEXT NOT NULL UNIQUE," +
                    "journal TEXT," +          // tekstualni žurnal računa (bez slike)
                    "meta TEXT," +             // JSON: prodavac, iznos, vreme, broj računa...
                    "created INTEGER," +
                    "updated INTEGER)");
            onUpgrade(d, 1, 2);
        }

        @Override
        public void onUpgrade(SQLiteDatabase d, int o, int n) {
            // v2: podaci aplikacije (kategorije, pravila po prodavnici, uštede) kao JSON po ključu
            if (o < 2) d.execSQL("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)");
        }

        synchronized String kvGet(String k) {
            Cursor c = getReadableDatabase().rawQuery("SELECT v FROM kv WHERE k=?", new String[]{k});
            try { return c.moveToFirst() && !c.isNull(0) ? c.getString(0) : ""; } finally { c.close(); }
        }

        synchronized void kvSet(String k, String v) {
            ContentValues cv = new ContentValues();
            cv.put("k", k); cv.put("v", v);
            getWritableDatabase().insertWithOnConflict("kv", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        }

        /** Spajanje podataka iz bekapa: nizovi po "id", objekti po ključu; postojeće vrednosti imaju prednost. */
        private void kvMerge(String k, Object incoming) throws Exception {
            String cur = kvGet(k);
            if (cur.length() == 0) { kvSet(k, incoming.toString()); return; }
            Object c = new org.json.JSONTokener(cur).nextValue();
            if (c instanceof JSONArray && incoming instanceof JSONArray) {
                JSONArray a = (JSONArray) c, b = (JSONArray) incoming;
                java.util.HashSet<String> ids = new java.util.HashSet<String>();
                for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) ids.add(o.optString("id")); }
                for (int i = 0; i < b.length(); i++) {
                    JSONObject o = b.optJSONObject(i);
                    if (o != null && !ids.contains(o.optString("id"))) a.put(o);
                }
                kvSet(k, a.toString());
            } else if (c instanceof JSONObject && incoming instanceof JSONObject) {
                JSONObject a = (JSONObject) c, b = (JSONObject) incoming;
                java.util.Iterator<String> it = b.keys();
                while (it.hasNext()) { String key = it.next(); if (!a.has(key)) a.put(key, b.get(key)); }
                kvSet(k, a.toString());
            }
        }

        synchronized String list() {
            JSONArray arr = new JSONArray();
            Cursor c = getReadableDatabase().rawQuery(
                    "SELECT id,url,meta,created, (journal IS NOT NULL AND journal<>'') FROM racuni ORDER BY created DESC", null);
            try {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("id", c.getLong(0));
                    o.put("url", c.getString(1));
                    o.put("meta", c.isNull(2) ? "{}" : c.getString(2));
                    o.put("created", c.getLong(3));
                    o.put("hasJournal", c.getInt(4) == 1);
                    arr.put(o);
                }
            } catch (Exception ignored) {
            } finally { c.close(); }
            return arr.toString();
        }

        synchronized String get(long id) {
            Cursor c = getReadableDatabase().rawQuery(
                    "SELECT id,url,journal,meta,created FROM racuni WHERE id=?", new String[]{String.valueOf(id)});
            try {
                if (!c.moveToFirst()) return "null";
                JSONObject o = new JSONObject();
                o.put("id", c.getLong(0));
                o.put("url", c.getString(1));
                o.put("journal", c.isNull(2) ? "" : c.getString(2));
                o.put("meta", c.isNull(3) ? "{}" : c.getString(3));
                o.put("created", c.getLong(4));
                return o.toString();
            } catch (Exception e) {
                return "null";
            } finally { c.close(); }
        }

        synchronized String search(String q) {
            JSONArray arr = new JSONArray();
            String like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            String cy = toCyr(q).replace("%", "\\%").replace("_", "\\_");
            String lo = "%" + cy + "%", up = "%" + cy.toUpperCase(Locale.ROOT) + "%";
            Cursor c = getReadableDatabase().rawQuery(
                    "SELECT id FROM racuni WHERE journal LIKE ?1 ESCAPE '\\' OR meta LIKE ?1 ESCAPE '\\'" +
                    " OR journal LIKE ?2 ESCAPE '\\' OR meta LIKE ?2 ESCAPE '\\'" +
                    " OR journal LIKE ?3 ESCAPE '\\' OR meta LIKE ?3 ESCAPE '\\'",
                    new String[]{like, lo, up});
            try { while (c.moveToNext()) arr.put(c.getLong(0)); } finally { c.close(); }
            return arr.toString();
        }

        /** Latinica -> ćirilica, da pretraga "hleb" nađe "ХЛЕБ" u žurnalu. */
        static String toCyr(String s) {
            String[][] di = {{"lj", "љ"}, {"nj", "њ"}, {"dž", "џ"}};
            String t = s.toLowerCase(Locale.ROOT);
            for (String[] p : di) t = t.replace(p[0], p[1]);
            String lat = "abvgdđežzijklmnoprstćufhcčš";
            String cyr = "абвгдђежзијклмнопрстћуфхцчш";
            StringBuilder b = new StringBuilder();
            for (char ch : t.toCharArray()) {
                int i = lat.indexOf(ch);
                b.append(i >= 0 ? cyr.charAt(i) : ch);
            }
            return b.toString();
        }

        // ---- pretraga bez obzira na pismo, kvačice i veličinu slova; više reči = sve moraju da postoje
        private final HashMap<Long, String[]> searchCache = new HashMap<Long, String[]>();

        static String norm(String s) {
            if (s == null) return "";
            String t = s.toLowerCase(Locale.ROOT);
            String[][] cy = {{"љ","lj"},{"њ","nj"},{"џ","dz"},{"ђ","dj"},{"ћ","c"},{"ч","c"},{"ш","s"},{"ж","z"},{"đ","dj"},
                {"а","a"},{"б","b"},{"в","v"},{"г","g"},{"д","d"},{"е","e"},{"з","z"},{"и","i"},{"ј","j"},{"к","k"},{"л","l"},{"м","m"},
                {"н","n"},{"о","o"},{"п","p"},{"р","r"},{"с","s"},{"т","t"},{"у","u"},{"ф","f"},{"х","h"},{"ц","c"}};
            for (String[] p : cy) t = t.replace(p[0], p[1]);
            t = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
            return t.replaceAll("[^a-z0-9]+", " ").trim();
        }

        private static String metaText(String meta) {
            StringBuilder b = new StringBuilder();
            try {
                JSONObject m = new JSONObject(meta == null ? "{}" : meta);
                for (String k : new String[]{"shop", "company", "address", "city", "pursAddress", "pursCity", "country", "note", "number", "pib"})
                    if (m.has(k)) b.append(m.optString(k)).append('\n');
                JSONArray it = m.optJSONArray("items");
                if (it != null) for (int i = 0; i < it.length(); i++) { JSONObject o = it.optJSONObject(i); if (o != null) b.append(o.optString("name")).append('\n'); }
            } catch (Exception e) { }
            return b.toString();
        }

        synchronized String searchHits(String q) {
            JSONArray arr = new JSONArray();
            String nq = norm(q);
            if (nq.length() == 0) return arr.toString();
            String[] words = nq.split(" ");
            Cursor c = getReadableDatabase().rawQuery("SELECT id, journal, meta FROM racuni", null);
            try {
                while (c.moveToNext()) {
                    long id = c.getLong(0);
                    String j = c.isNull(1) ? "" : c.getString(1), mt = metaText(c.isNull(2) ? "" : c.getString(2));
                    String sig = j.length() + ":" + mt.hashCode();
                    String[] cached = searchCache.get(id);
                    String all;
                    if (cached != null && cached[0].equals(sig)) all = cached[1];
                    else { all = " " + norm(mt.replace('\n', ' ')) + " " + norm(j) + " "; searchCache.put(id, new String[]{sig, all}); }
                    boolean ok = true;
                    for (String w : words) if (all.indexOf(w) < 0) { ok = false; break; }
                    if (!ok) continue;
                    // red koji objašnjava pogodak: najviše pogođenih reči (stavka sa računa, komentar, adresa…)
                    String best = ""; int bestN = 0;
                    for (String line : (mt + "\n" + j).split("\n")) {
                        String nl = norm(line); if (nl.length() == 0) continue;
                        int n = 0; for (String w : words) if (nl.indexOf(w) >= 0) n++;
                        if (n > bestN) { bestN = n; best = line.trim().replaceAll("\\s{2,}", "  "); }
                    }
                    JSONObject o = new JSONObject();
                    o.put("id", id); o.put("hit", best.length() > 90 ? best.substring(0, 90) : best);
                    arr.put(o);
                }
            } catch (Exception e) {
            } finally { c.close(); }
            return arr.toString();
        }

        synchronized long findByUrl(String url) {
            Cursor c = getReadableDatabase().rawQuery("SELECT id FROM racuni WHERE url=?", new String[]{url});
            try { return c.moveToFirst() ? c.getLong(0) : -1; } finally { c.close(); }
        }

        synchronized long save(String url, String journal, String meta) {
            return upsert(getWritableDatabase(), url, journal, meta, System.currentTimeMillis(), false);
        }

        private long upsert(SQLiteDatabase d, String url, String journal, String meta, long created, boolean keepExistingJournal) {
            long now = System.currentTimeMillis();
            long id = findByUrl(url);
            ContentValues v = new ContentValues();
            v.put("url", url);
            v.put("meta", meta);
            v.put("updated", now);
            if (id >= 0) {
                v.put("meta", keepUserFields(id, meta));
                if (journal != null && journal.length() > 0) v.put("journal", journal);
                if (keepExistingJournal && (journal == null || journal.length() == 0)) v.remove("meta");
                d.update("racuni", v, "id=?", new String[]{String.valueOf(id)});
                return id;
            }
            v.put("journal", journal);
            v.put("created", created);
            return d.insert("racuni", null, v);
        }

        /** Kategorija koju je korisnik dodelio ne sme da nestane kad se račun ponovo preuzme. */
        private String keepUserFields(long id, String meta) {
            try {
                JSONObject nw = new JSONObject(meta == null ? "{}" : meta);
                Cursor c = getReadableDatabase().rawQuery("SELECT meta FROM racuni WHERE id=?", new String[]{String.valueOf(id)});
                String old = null;
                try { if (c.moveToFirst() && !c.isNull(0)) old = c.getString(0); } finally { c.close(); }
                if (old == null) return meta;
                JSONObject o = new JSONObject(old);
                for (String f : new String[]{"cat", "catAuto", "catManual", "split", "note", "trip", "tripOff"}) if (!nw.has(f) && o.has(f)) nw.put(f, o.get(f));
                return nw.toString();
            } catch (Exception e) {
                return meta;
            }
        }

        synchronized void delete(long id) {
            getWritableDatabase().delete("racuni", "id=?", new String[]{String.valueOf(id)});
        }

        synchronized String exportJson() throws Exception {
            JSONArray items = new JSONArray();
            Cursor c = getReadableDatabase().rawQuery("SELECT url,journal,meta,created FROM racuni ORDER BY created", null);
            try {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("url", c.getString(0));
                    o.put("journal", c.isNull(1) ? "" : c.getString(1));
                    o.put("meta", new JSONObject(c.isNull(2) ? "{}" : c.getString(2)));
                    o.put("created", c.getLong(3));
                    items.put(o);
                }
            } finally { c.close(); }
            JSONObject root = new JSONObject();
            root.put("app", "fiskalni-racuni");
            root.put("version", 1);
            root.put("exported", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US).format(new Date()));
            root.put("count", items.length());
            root.put("items", items);
            JSONObject data = new JSONObject();
            Cursor k = getReadableDatabase().rawQuery("SELECT k,v FROM kv", null);
            try {
                while (k.moveToNext()) {
                    try { data.put(k.getString(0), new org.json.JSONTokener(k.getString(1)).nextValue()); } catch (Exception ignored) { }
                }
            } finally { k.close(); }
            root.put("data", data);
            return root.toString(1);
        }

        synchronized int importJson(String txt) throws Exception {
            JSONObject root = new JSONObject(txt);
            if (!"fiskalni-racuni".equals(root.optString("app"))) throw new Exception("nije bekap ove aplikacije");
            JSONArray items = root.getJSONArray("items");
            SQLiteDatabase d = getWritableDatabase();
            d.beginTransaction();
            int n = 0;
            try {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject o = items.getJSONObject(i);
                    String url = o.optString("url");
                    if (url.length() == 0) continue;
                    Object m = o.opt("meta");
                    String meta = m == null ? "{}" : m.toString();
                    upsert(d, url, o.optString("journal"), meta, o.optLong("created", System.currentTimeMillis()), true);
                    n++;
                }
                JSONObject data = root.optJSONObject("data");
                if (data != null) {
                    java.util.Iterator<String> it = data.keys();
                    while (it.hasNext()) { String key = it.next(); kvMerge(key, data.get(key)); }
                }
                d.setTransactionSuccessful();
            } finally { d.endTransaction(); }
            return n;
        }
    }
}
