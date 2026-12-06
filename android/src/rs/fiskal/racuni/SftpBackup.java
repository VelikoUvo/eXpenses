package rs.fiskal.racuni;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.jcraft.jsch.ChannelSftp;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.KeyPair;
import com.jcraft.jsch.Session;
import com.jcraft.jsch.SftpException;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Bekap na sopstveni Linux server preko SFTP-a (SSH).
 * Prijava lozinkom ili ključem koji aplikacija napravi (javni ključ se doda u ~/.ssh/authorized_keys).
 * Lozinka i privatni ključ su šifrovani ključem iz Android Keystore-a.
 * Ključ servera se pamti pri prvom povezivanju; ako se kasnije promeni, bekap se odbija.
 */
class SftpBackup {
    private final Context ctx;

    SftpBackup(Context c) { ctx = c; }

    SharedPreferences p() { return ctx.getSharedPreferences("sftp", Context.MODE_PRIVATE); }

    boolean enabled() { return p().getBoolean("on", false) && p().getString("host", "").length() > 0; }

    // ------------------------------------------------------------ podešavanja
    String info() {
        try {
            SharedPreferences s = p();
            JSONObject o = new JSONObject();
            o.put("on", s.getBoolean("on", false));
            o.put("host", s.getString("host", ""));
            o.put("port", s.getInt("port", 22));
            o.put("user", s.getString("user", ""));
            o.put("path", s.getString("path", ""));
            o.put("auth", s.getString("auth", "password"));
            o.put("hasPassword", s.getString("pw", "").length() > 0);
            o.put("pubkey", s.getString("pub", ""));
            o.put("hostkey", s.getString("hostkey", ""));
            o.put("ok", s.getLong("ok", 0));
            o.put("err", s.getString("err", ""));
            o.put("dirty", s.getBoolean("dirty", false));
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** cfg: {on, host, port, user, path, auth, password (prazno = ne menjaj)} */
    void save(String json) throws Exception {
        JSONObject c = new JSONObject(json);
        SharedPreferences.Editor e = p().edit();
        String host = c.optString("host").trim();
        if (!host.equals(p().getString("host", ""))) e.putString("hostkey", "");   // novi server: ponovo upamti ključ
        e.putBoolean("on", c.optBoolean("on", true));
        e.putString("host", host);
        e.putInt("port", c.optInt("port", 22));
        e.putString("user", c.optString("user").trim());
        e.putString("path", c.optString("path").trim());
        e.putString("auth", c.optString("auth", "password"));
        String pw = c.optString("password", "");
        if (pw.length() > 0) e.putString("pw", enc(pw));
        e.putString("err", "");
        e.apply();
    }

    void forgetHostKey() { p().edit().putString("hostkey", "").apply(); }

    /** Napravi par ključeva (ECDSA P-256) i vrati javni ključ za authorized_keys. */
    String generateKey() throws Exception {
        JSch j = new JSch();
        KeyPair kp = KeyPair.genKeyPair(j, KeyPair.ECDSA, 256);
        ByteArrayOutputStream prv = new ByteArrayOutputStream(), pub = new ByteArrayOutputStream();
        kp.writePrivateKey(prv);
        kp.writePublicKey(pub, "fiskalni-racuni-android");
        kp.dispose();
        String pubS = new String(pub.toByteArray(), StandardCharsets.UTF_8).trim();
        p().edit().putString("prv", enc(new String(prv.toByteArray(), StandardCharsets.UTF_8)))
                .putString("pub", pubS).putString("auth", "key").apply();
        return pubS;
    }

    // ------------------------------------------------------------ prenos
    private Session connect(JSch j) throws Exception {
        SharedPreferences s = p();
        String auth = s.getString("auth", "password");
        if ("key".equals(auth)) {
            String prv = dec(s.getString("prv", ""));
            if (prv.length() == 0) throw new Exception("ključ nije napravljen");
            j.addIdentity("app", prv.getBytes(StandardCharsets.UTF_8), null, null);
        }
        Session ses = j.getSession(s.getString("user", ""), s.getString("host", ""), s.getInt("port", 22));
        if (!"key".equals(auth)) ses.setPassword(dec(s.getString("pw", "")));
        ses.setConfig("StrictHostKeyChecking", "no");          // proveravamo sami, ispod
        ses.setConfig("PreferredAuthentications", "key".equals(auth) ? "publickey" : "password,keyboard-interactive");
        ses.setConfig("server_host_key", "ecdsa-sha2-nistp256,ecdsa-sha2-nistp384,ecdsa-sha2-nistp521,rsa-sha2-512,rsa-sha2-256,ssh-ed25519");
        ses.setUserInfo(new com.jcraft.jsch.UserInfo() {   // keyboard-interactive = ista lozinka
            public String getPassphrase() { return null; }
            public String getPassword() { try { return dec(p().getString("pw", "")); } catch (Exception e) { return null; } }
            public boolean promptPassword(String m) { return true; }
            public boolean promptPassphrase(String m) { return false; }
            public boolean promptYesNo(String m) { return true; }
            public void showMessage(String m) { }
        });
        ses.connect(15000);
        String fp = ses.getHostKey().getType() + " " + ses.getHostKey().getFingerPrint(j);
        String known = s.getString("hostkey", "");
        if (known.length() == 0) s.edit().putString("hostkey", fp).apply();
        else if (!known.equals(fp)) {
            ses.disconnect();
            throw new Exception("ključ servera se promenio (" + fp + "). Ako si reinstalirao server, dodirni „Zaboravi ključ servera”.");
        }
        return ses;
    }

    /** Upload u privremeni fajl pa preimenovanje — na serveru nikad ne ostane polovičan bekap. */
    void upload(byte[] data) throws Exception {
        String path = p().getString("path", "");
        if (path.length() == 0) throw new Exception("nije upisana putanja fajla na serveru");
        JSch j = new JSch();
        Session ses = connect(j);
        try {
            ChannelSftp ch = (ChannelSftp) ses.openChannel("sftp");
            ch.connect(15000);
            try {
                int slash = path.lastIndexOf('/');
                if (slash > 0) mkdirs(ch, path.substring(0, slash));
                String tmp = path + ".tmp";
                ch.put(new ByteArrayInputStream(data), tmp);
                try {
                    ch.rename(tmp, path);
                } catch (SftpException e) {
                    try { ch.rm(path); } catch (SftpException ignored) { }
                    ch.rename(tmp, path);
                }
            } finally { ch.disconnect(); }
        } finally { ses.disconnect(); }
    }

    byte[] download() throws Exception {
        JSch j = new JSch();
        Session ses = connect(j);
        try {
            ChannelSftp ch = (ChannelSftp) ses.openChannel("sftp");
            ch.connect(15000);
            try {
                InputStream is = ch.get(p().getString("path", ""));
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n;
                while ((n = is.read(buf)) > 0) b.write(buf, 0, n);
                is.close();
                return b.toByteArray();
            } finally { ch.disconnect(); }
        } finally { ses.disconnect(); }
    }

    private static void mkdirs(ChannelSftp ch, String dir) throws SftpException {
        StringBuilder sb = new StringBuilder();
        for (String part : dir.split("/")) {
            if (part.length() == 0) continue;
            if (sb.length() > 0 || dir.startsWith("/")) sb.append('/');
            sb.append(part);
            String d = sb.toString();
            try { ch.stat(d); } catch (SftpException e) { ch.mkdir(d); }
        }
    }

    static String friendly(Throwable e) {
        String m = e.getMessage() == null ? e.toString() : e.getMessage();
        if (m.contains("Auth fail") || m.contains("Auth cancel")) return "prijava nije uspela — proveri korisničko ime i lozinku/ključ";
        if (m.contains("UnknownHost")) return "server nije pronađen (proveri adresu; ako je kod kuće, da li je telefon na istoj mreži ili na VPN-u)";
        if (m.contains("timeout") || m.contains("timed out") || m.contains("connect failed") || m.contains("Connection refused") || m.contains("ENETUNREACH") || m.contains("EHOSTUNREACH"))
            return "server nije dostupan (" + m + ")";
        if (m.contains("Permission denied")) return "nema dozvole za upis u tu putanju na serveru";
        if (m.contains("No such file")) return "putanja na serveru ne postoji";
        return m;
    }

    // ------------------------------------------------------------ šifrovanje lozinke/ključa (Android Keystore, AES-GCM)
    private static final String KS_ALIAS = "fiskalni-sftp";

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KS_ALIAS)) return (SecretKey) ks.getKey(KS_ALIAS, null);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KS_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    private String enc(String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = c.getIV(), ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
    }

    private String dec(String s) throws Exception {
        if (s == null || s.length() == 0) return "";
        String[] parts = s.split(":");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
}
