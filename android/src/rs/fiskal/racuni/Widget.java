package rs.fiskal.racuni;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Widget na početnom ekranu: za glavne kategorije meseca udeo u potrošnji (%) i linija toka potrošnje
 * kroz mesec. BEZ iznosa (vidi ga svako ko pogleda telefon). Podatke šalje JS (setWidget):
 * { month, day, dim, cats: [{ n, p, d: [0 … 1] }] } – d je zbir do svakog dana, sveden na 0–1.
 * Ceo widget se crta kao jedna slika u veličini widgeta, da tekst ne bude sitan.
 */
public class Widget extends AppWidgetProvider {
    static final String SKENIRAJ = "rs.fiskal.racuni.SKENIRAJ";
    static final int[] BOJE = {0xFF5BD39A, 0xFFF2A35E, 0xFF7FA8F2, 0xFFC48DEB, 0xFFF27F8F, 0xFF4FD1D9, 0xFFE8D36A, 0xFFF28FC6, 0xFF9BD45B, 0xFFC9A98A};
    static final int OSTALO = 0xFF8A8F99;   // „Ostalo“ sivo, da ne vuče pažnju

    @Override
    public void onUpdate(Context ctx, AppWidgetManager wm, int[] ids) { refresh(ctx); }

    static final String NOVI_MESEC = "rs.fiskal.racuni.WIDGET_NOVI_MESEC";

    @Override
    public void onReceive(Context ctx, Intent i) {
        if (NOVI_MESEC.equals(i.getAction())) { refresh(ctx); return; }
        super.onReceive(ctx, i);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager wm, int id, Bundle o) { refresh(ctx); }   // promenjena veličina

    static void save(Context ctx, String json) {
        ctx.getSharedPreferences("widget", Context.MODE_PRIVATE).edit().putString("data", json).apply();
        refresh(ctx);
    }

    // tri veličine: Widget (veliki, linije), Widget1x1 (prsten), Widget2x1 (prsten + spisak)
    static void refresh(Context ctx) {
        AppWidgetManager wm = AppWidgetManager.getInstance(ctx);
        JSONObject o;
        try { o = new JSONObject(ctx.getSharedPreferences("widget", Context.MODE_PRIVATE).getString("data", "{}")); }
        catch (Exception e) { o = new JSONObject(); }
        // počeo je novi mesec, a aplikacija još nije otvorena: podaci za 1. dan novog meseca (JS ih šalje unapred)
        java.util.Calendar cal = java.util.Calendar.getInstance();
        String ym = String.format(java.util.Locale.ROOT, "%04d-%02d", cal.get(java.util.Calendar.YEAR), cal.get(java.util.Calendar.MONTH) + 1);
        JSONObject nx = o.optJSONObject("next");
        if (o.has("ym") && !ym.equals(o.optString("ym")) && nx != null && ym.equals(nx.optString("ym"))) o = nx;
        zakaziNoviMesec(ctx);
        float dp = ctx.getResources().getDisplayMetrics().density;
        Class<?>[] vrste = { Widget.class, Widget1x1.class, Widget2x1.class };
        int[][] podraz = { { 300, 200 }, { 70, 70 }, { 150, 70 } };   // dp, ako launcher ne javi veličinu
        for (int t = 0; t < vrste.length; t++) {
            int[] ids = wm.getAppWidgetIds(new ComponentName(ctx, vrste[t]));
            if (ids == null) continue;
            for (int id : ids) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), t == 0 ? R.layout.widget : R.layout.widget_mali);
                JSONArray cats = o.optJSONArray("cats");
                if (cats != null && cats.length() > 0) {
                    Bundle op = wm.getAppWidgetOptions(id);
                    // uspravno: širina = MIN_WIDTH, visina = MAX_HEIGHT
                    int w = op.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0), h = op.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
                    if (w < 40) w = podraz[t][0]; if (h < 40) h = podraz[t][1];
                    float s = Math.min(dp, 1000f / w);   // ograniči veličinu slike
                    int W = Math.round(w * s), H = Math.round(h * s);
                    try {
                        v.setImageViewBitmap(R.id.w_img, t == 0 ? draw(o, cats, W, H, s) : t == 1 ? draw1x1(o, cats, W, H, s) : draw2x1(o, cats, W, H, s));
                        v.setViewVisibility(R.id.w_img, View.VISIBLE);
                        v.setViewVisibility(R.id.w_empty, View.GONE);
                    } catch (Exception e) { }
                }
                Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 10, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
                wm.updateAppWidget(id, v);
            }
        }
    }

    /** osvežavanje widgeta u ponoć prvog dana sledećeg meseca (bez buđenja telefona) */
    static void zakaziNoviMesec(Context ctx) {
        try {
            java.util.Calendar c = java.util.Calendar.getInstance();
            c.set(java.util.Calendar.DAY_OF_MONTH, 1); c.add(java.util.Calendar.MONTH, 1);
            c.set(java.util.Calendar.HOUR_OF_DAY, 0); c.set(java.util.Calendar.MINUTE, 0); c.set(java.util.Calendar.SECOND, 30); c.set(java.util.Calendar.MILLISECOND, 0);
            Intent i = new Intent(ctx, Widget.class).setAction(NOVI_MESEC);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 20, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            ((android.app.AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE)).set(android.app.AlarmManager.RTC, c.getTimeInMillis(), pi);
        } catch (Exception e) { }
    }

    static int[] boje(JSONArray cats) {
        int n = cats.length(); int[] col = new int[n];
        for (int i = 0, k = 0; i < n; i++) { JSONObject x = cats.optJSONObject(i); col[i] = x != null && x.optBoolean("o") ? OSTALO : BOJE[k++ % BOJE.length]; }
        return col;
    }

    static final int CRVENA = 0xFFFF6B6B, SIVA = 0xFF8A8F99;
    // boja procenta: ispunjenje budžeta u boji kategorije (crveno preko 100%), udeo bez budžeta sivo
    static int bojaP(JSONObject k, int col) { return !k.optBoolean("b") ? SIVA : k.optInt("p") > 100 ? CRVENA : col; }

    // prsten ispunjenja: siva staza, luk do p% (preko 100% crveno), crtica = koliko je meseca prošlo (el)
    static void prsten(Canvas c, float p, float el, int col, float cx, float cy, float r, float th) {
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG); t.setStyle(Paint.Style.STROKE); t.setStrokeWidth(th);
        RectF box = new RectF(cx - r, cy - r, cx + r, cy + r);
        t.setColor(0xFF2E3138); c.drawArc(box, 0, 360, false, t);
        t.setStrokeCap(Paint.Cap.ROUND); t.setColor(p > 100 ? CRVENA : col);
        if (p > 0) c.drawArc(box, -90, Math.max(2, 360f * Math.min(1, p / 100f)), false, t);
        if (el > 0 && el < 1) {
            double a = Math.toRadians(-90 + 360 * el);
            Paint mk = new Paint(Paint.ANTI_ALIAS_FLAG); mk.setColor(0xFFE6E8EC); mk.setStrokeWidth(Math.max(1.5f, th * 0.3f)); mk.setStrokeCap(Paint.Cap.ROUND);
            float r0 = r - th * 0.75f, r1 = r + th * 0.75f;
            c.drawLine(cx + r0 * (float) Math.cos(a), cy + r0 * (float) Math.sin(a), cx + r1 * (float) Math.cos(a), cy + r1 * (float) Math.sin(a), mk);
        }
    }
    // šta ide u prsten: plan meseca, ili kategorija sa budžetom koja je najviše potrošila od svog budžeta
    static Object[] glavni(JSONObject o, JSONArray cats, int[] col) {
        JSONObject pl = o.optJSONObject("plan");
        if (pl != null) return new Object[] { (float) pl.optDouble("p"), (float) pl.optDouble("el"), 0xFF5BD39A, o.optString("month") };
        JSONObject k = cats.optJSONObject(0);
        return new Object[] { (float) k.optInt("p"), 0f, k.optBoolean("b") ? col[0] : SIVA, k.optString("n") };
    }

    /** 1×1: prsten ispunjenja plana (ili najpotrošenijeg budžeta), u sredini procenat i sitno mesec/naziv */
    static Bitmap draw1x1(JSONObject o, JSONArray cats, int W, int H, float u) {
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        int[] col = boje(cats);
        Object[] g = glavni(o, cats, col);
        float p = (Float) g[0];
        float d = Math.min(W, H) - 14 * u, th = Math.max(4 * u, d * 0.09f), r = d / 2 - th / 2, cx = W / 2f, cy = H / 2f;
        prsten(c, p, (Float) g[1], (Integer) g[2], cx, cy, r, th);
        Paint pct = new Paint(Paint.ANTI_ALIAS_FLAG); pct.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        pct.setColor(p > 100 ? CRVENA : 0xFFF2F3F5); pct.setTextSize(Math.min(r * 0.62f, 16 * u)); pct.setTextAlign(Paint.Align.CENTER);
        Paint nm = new Paint(Paint.ANTI_ALIAS_FLAG); nm.setColor(0xFFB4B8C0); nm.setTextSize(Math.min(r * 0.3f, 9 * u)); nm.setTextAlign(Paint.Align.CENTER);
        c.drawText(Math.round(p) + "%", cx, cy + pct.getTextSize() * 0.2f, pct);
        c.drawText(fit((String) g[3], nm, (r - th) * 1.7f), cx, cy + pct.getTextSize() * 0.2f + nm.getTextSize() * 1.25f, nm);
        return b;
    }

    /** 2×1: prsten levo (plan meseca), desno kategorije sitnim slovima: tačka · naziv · % budžeta */
    static Bitmap draw2x1(JSONObject o, JSONArray cats, int W, int H, float u) {
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        int[] col = boje(cats);
        Object[] g = glavni(o, cats, col);
        float p0 = (Float) g[0];
        float pad = 9 * u, d = Math.min(H - 2 * pad, W * 0.3f), th = Math.max(3.5f * u, d * 0.1f), r = d / 2 - th / 2, cx = pad + d / 2, cy = H / 2f;
        prsten(c, p0, (Float) g[1], (Integer) g[2], cx, cy, r, th);
        Paint mon = new Paint(Paint.ANTI_ALIAS_FLAG); mon.setColor(p0 > 100 ? CRVENA : 0xFFF2F3F5); mon.setTextAlign(Paint.Align.CENTER);
        mon.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); mon.setTextSize(Math.min(r * 0.5f, 11 * u));
        c.drawText(Math.round(p0) + "%", cx, cy + mon.getTextSize() * 0.36f, mon);

        float L = pad + d + 8 * u, R = W - pad;
        int n = Math.min(cats.length(), 4);   // kao ranije: najviše 4 reda, da slova ne budu presitna
        float fs = Math.min(10.5f * u, (H - 2 * pad) / Math.max(n, 3) * 0.75f), lh = fs * 1.33f;
        int vid = Math.max(1, Math.min(n, (int) ((H - 2 * pad) / lh)));
        float y = cy - lh * vid / 2 + lh / 2;
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint nm = new Paint(Paint.ANTI_ALIAS_FLAG); nm.setColor(0xFFDADDE3); nm.setTextSize(fs);
        Paint pc = new Paint(Paint.ANTI_ALIAS_FLAG); pc.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); pc.setTextSize(fs); pc.setTextAlign(Paint.Align.RIGHT);
        for (int i = 0; i < vid; i++, y += lh) {
            JSONObject k = cats.optJSONObject(i); if (k == null) continue;
            dot.setColor(col[i]); c.drawCircle(L + fs * 0.3f, y, fs * 0.3f, dot);
            String p = k.optInt("p") + "%";
            pc.setColor(bojaP(k, col[i])); c.drawText(p, R, y + fs * 0.36f, pc);
            c.drawText(fit(k.optString("n"), nm, R - pc.measureText(p) - 6 * u - (L + fs)), L + fs, y + fs * 0.36f, nm);
        }
        return b;
    }

    /** W×H piksela, u = piksela po dp.
     *  Zaglavlje: mesec + „plan 64% · 28. dan od 30“, ispod traka plana meseca (crtica = koliko je meseca prošlo).
     *  Redova koliko stane po visini (kategorije sa najvećom potrošnjom).
     *  Red: naziv, ispod % ispunjenja budžeta i iznos „potrošeno / budžet“ · desno linija toka potrošnje kroz mesec do isprekidane crte budžeta
     *  (prazno desno = dani do kraja meseca). Kategorija bez budžeta: udeo u potrošnji, sivo. */
    static Bitmap draw(JSONObject o, JSONArray cats, int W, int H, float u) {
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        int n = cats.length(), day = Math.max(1, o.optInt("day", 1)), dim = Math.max(day, o.optInt("dim", 30));
        float pad = 16 * u, L = pad, Rw = W - pad;
        int[] col = boje(cats);

        // zaglavlje
        Paint head = new Paint(Paint.ANTI_ALIAS_FLAG);
        head.setColor(0xFFB4B8C0); head.setTextSize(12 * u); head.setLetterSpacing(0.22f); head.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        float hb = pad + 11 * u;
        c.drawText(o.optString("month").toUpperCase(), L, hb, head);
        Paint sub = new Paint(Paint.ANTI_ALIAS_FLAG); sub.setColor(0xFF7A7E88); sub.setTextSize(11 * u);
        String st = o.optString("sub");
        c.drawText(st, Rw - sub.measureText(st), hb, sub);

        // traka plana meseca
        JSONObject plan = o.optJSONObject("plan");
        float by = hb + 9 * u, bh = 6 * u;
        if (plan != null) {
            float pp = (float) plan.optDouble("p") / 100f, el = (float) plan.optDouble("el");
            Paint tr = new Paint(Paint.ANTI_ALIAS_FLAG); tr.setColor(0xFF2E3138);
            c.drawRoundRect(new RectF(L, by, Rw, by + bh), bh / 2, bh / 2, tr);
            tr.setColor(pp > 1 ? CRVENA : pp > el * 1.05f ? 0xFFF2C14E : 0xFF5BD39A);
            if (pp > 0) c.drawRoundRect(new RectF(L, by, L + Math.max(bh, (Rw - L) * Math.min(1, pp)), by + bh), bh / 2, bh / 2, tr);
            tr.setColor(0xFFE6E8EC); tr.setStrokeWidth(Math.max(1.5f, 1.5f * u));
            float mx = L + (Rw - L) * el; c.drawLine(mx, by - 2.5f * u, mx, by + bh + 2.5f * u, tr);
        } else bh = 0;
        // zbir i plan: „337.730 / 361.991“ levo, „ostalo 24.261“ (ili crveno „preko plana …“) desno
        String tA = o.optString("tA");
        if (!tA.isEmpty()) {
            float ty = by + bh + (bh > 0 ? 17 : 11) * u;
            Paint ta = new Paint(Paint.ANTI_ALIAS_FLAG); ta.setColor(0xFFF2F3F5); ta.setTextSize(14 * u); ta.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            c.drawText(tA, L, ty, ta);
            Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG); tp.setColor(0xFF8A8F99); tp.setTextSize(11 * u);
            String pA = o.optString("pA");
            if (!pA.isEmpty()) c.drawText(" / " + pA, L + ta.measureText(tA), ty, tp);
            String rest = o.optString("rest");
            if (!rest.isEmpty()) { tp.setColor(o.optBoolean("over") ? CRVENA : 0xFF8A8F99); c.drawText(rest, Rw - tp.measureText(rest), ty, tp); }
            bh = ty - by - 4 * u;
        }
        // broj redova po visini: veći widget → više kategorija (najveća potrošnja prva)
        float top = by + bh + 8 * u, avail = H - pad * 0.7f - top;
        n = Math.max(1, Math.min(n, (int) (avail / (40 * u))));
        float rowH = avail / n;

        Paint sep = new Paint(); sep.setColor(0xFF26282E); sep.setStrokeWidth(Math.max(1, u * 0.7f));
        Paint pct = new Paint(Paint.ANTI_ALIAS_FLAG); pct.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        Paint name = new Paint(Paint.ANTI_ALIAS_FLAG); name.setColor(0xFFDADDE3);
        Paint amt = new Paint(Paint.ANTI_ALIAS_FLAG); amt.setColor(0xFF8A8F99);
        Paint base = new Paint(Paint.ANTI_ALIAS_FLAG); base.setColor(0xFF30333B); base.setStrokeWidth(Math.max(1, u));
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setStyle(Paint.Style.STROKE); line.setStrokeWidth(2.2f * u); line.setStrokeCap(Paint.Cap.ROUND); line.setStrokeJoin(Paint.Join.ROUND);
        Paint area = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);

        // red: gore naziv, ispod % budžeta (boja) i iznos „potrošeno / budžet“ sitno sivo; desno grafik
        float ns = Math.min(Math.max(rowH * 0.3f, 11 * u), 14 * u), ps = Math.min(Math.max(rowH * 0.36f, 13 * u), 19 * u), as = Math.max(10 * u, ns * 0.88f);
        float gap = Math.max(2 * u, Math.min(5 * u, rowH - ns - ps - 6 * u));
        name.setTextSize(ns); pct.setTextSize(ps); amt.setTextSize(as);
        float maxW = 0;   // kolona teksta koliko treba najdužem nazivu (42–58% širine), ostatak grafik
        for (int i = 0; i < n; i++) { JSONObject k = cats.optJSONObject(i); if (k != null) maxW = Math.max(maxW, name.measureText(k.optString("n"))); }
        float cL = L + Math.max((Rw - L) * 0.42f, Math.min((Rw - L) * 0.58f, maxW + 10 * u)), cR = Rw, tw = cL - 10 * u - L;
        for (int i = 0; i < n; i++) {
            JSONObject k = cats.optJSONObject(i); if (k == null) continue;
            float y0 = top + i * rowH, y1 = y0 + rowH, cy = (y0 + y1) / 2;
            if (i > 0) c.drawLine(L, y0, Rw, y0, sep);
            float h2 = ns + gap + ps, t = cy - h2 / 2;
            c.drawText(fit(k.optString("n"), name, tw), L, t + ns * 0.8f, name);
            String p = k.optInt("p") + "%";
            pct.setColor(bojaP(k, col[i]));
            float pb = t + ns + gap + ps * 0.8f;
            c.drawText(p, L, pb, pct);
            String a = k.optString("a"), bt = k.optString("bt");
            float ax = L + pct.measureText(p) + 6 * u;
            String am = !bt.isEmpty() && amt.measureText(a + " / " + bt) <= L + tw - ax ? a + " / " + bt : a;   // budžet samo ako staje
            if (ax < L + tw) c.drawText(fit(am, amt, L + tw - ax), ax, pb, amt);

            float gy0 = y0 + rowH * 0.2f, gy1 = y1 - rowH * 0.2f;
            c.drawLine(cL, gy1, cR, gy1, base);   // ceo mesec
            if (k.has("lim")) {   // budžet kategorije: isprekidana crta
                float ly = gy1 - (float) Math.min(1, k.optDouble("lim")) * (gy1 - gy0);
                Paint dash = new Paint(Paint.ANTI_ALIAS_FLAG); dash.setStyle(Paint.Style.STROKE); dash.setStrokeWidth(Math.max(1, 1.2f * u));
                dash.setColor(Color.argb(130, Color.red(col[i]), Color.green(col[i]), Color.blue(col[i])));
                dash.setPathEffect(new DashPathEffect(new float[] { 4 * u, 3 * u }, 0));
                Path dp = new Path(); dp.moveTo(cL, ly); dp.lineTo(cR, ly); c.drawPath(dp, dash);
            }
            JSONArray d = k.optJSONArray("d");
            int m = d == null ? 0 : d.length();
            if (m < 2) continue;
            float[] xs = new float[m], ys = new float[m];
            for (int j = 0; j < m; j++) {
                xs[j] = cL + (cR - cL) * j / dim;
                ys[j] = gy1 - (float) Math.max(0, Math.min(1, d.optDouble(j, 0))) * (gy1 - gy0);
            }
            Path pl = new Path();
            pl.moveTo(xs[0], ys[0]);
            for (int j = 1; j < m; j++) { float mx = (xs[j - 1] + xs[j]) / 2; pl.cubicTo(mx, ys[j - 1], mx, ys[j], xs[j], ys[j]); }
            Path pa = new Path(pl);
            pa.lineTo(xs[m - 1], gy1); pa.lineTo(xs[0], gy1); pa.close();
            area.setShader(new LinearGradient(0, gy0, 0, gy1, Color.argb(70, Color.red(col[i]), Color.green(col[i]), Color.blue(col[i])),
                    Color.argb(0, Color.red(col[i]), Color.green(col[i]), Color.blue(col[i])), Shader.TileMode.CLAMP));
            c.drawPath(pa, area);
            line.setColor(col[i]); c.drawPath(pl, line);
            dot.setColor(0xFF1B1C21); c.drawCircle(xs[m - 1], ys[m - 1], 4.6f * u, dot);
            dot.setColor(col[i]); c.drawCircle(xs[m - 1], ys[m - 1], 3f * u, dot);
        }
        return b;
    }

    static String fit(String s, Paint p, float max) {
        if (p.measureText(s) <= max) return s;
        while (s.length() > 1 && p.measureText(s + "…") > max) s = s.substring(0, s.length() - 1);
        return s + "…";
    }
}
