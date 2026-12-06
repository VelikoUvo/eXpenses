package rs.fiskal.racuni;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Obaveštenja: JS (garancije, ponavljajući troškovi) pošalje spisak budućih podsetnika
 * [{id, at (ms), title, text}]; ovde se čuvaju i jedan alarm se uvek postavi na najraniji.
 * Posle restarta telefona (BOOT_COMPLETED) alarm se ponovo postavi.
 */
public class Podsetnici extends BroadcastReceiver {
    static final String KANAL = "podsetnici";
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("podsetnici", Context.MODE_PRIVATE); }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            // prikaži sve dospele i skloni ih sa spiska
            try {
                JSONArray a = new JSONArray(prefs(ctx).getString("list", "[]")), ostalo = new JSONArray();
                long now = System.currentTimeMillis();
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.getJSONObject(i);
                    if (o.optLong("at") <= now + 60000) show(ctx, o.optString("id"), o.optString("title"), o.optString("text"));
                    else ostalo.put(o);
                }
                prefs(ctx).edit().putString("list", ostalo.toString()).apply();
            } catch (Exception e) { }
        }
        schedule(ctx);
    }

    static void save(Context ctx, String json) {
        prefs(ctx).edit().putString("list", json == null ? "[]" : json).apply();
        schedule(ctx);
    }

    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 1, new Intent(ctx, Podsetnici.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        long first = Long.MAX_VALUE;
        try {
            JSONArray a = new JSONArray(prefs(ctx).getString("list", "[]"));
            for (int i = 0; i < a.length(); i++) first = Math.min(first, a.getJSONObject(i).optLong("at", Long.MAX_VALUE));
        } catch (Exception e) { }
        if (first == Long.MAX_VALUE) return;
        // nije potrebno tačno vreme (bez posebne dozvole); Android ga pomeri najviše malo
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(first, System.currentTimeMillis() + 5000), pi);
    }

    static void show(Context ctx, String id, String title, String text) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        if (nm.getNotificationChannel(KANAL) == null)
            nm.createNotificationChannel(new NotificationChannel(KANAL, "eXpenses", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(ctx, KANAL)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        nm.notify(id == null ? 0 : id.hashCode(), n);
    }
}
