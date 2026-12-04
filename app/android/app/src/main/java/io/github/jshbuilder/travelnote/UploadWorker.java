package io.github.jshbuilder.travelnote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Data;
import androidx.work.ForegroundInfo;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 사진·영상 하나를 구글 드라이브로 올리고 앨범에 등록한다 (앱을 닫아도, 재부팅해도 안드로이드가 끝까지 실행).
 * 1) 서버 함수 drive(upload) → 이어 올리기 주소  2) 그 주소로 파일 전송  3) add_media로 앨범 등록
 * 끊기면 그 파일은 처음부터 다시 (최대 5번). 그래도 안 되면 '실패 목록'에 남겨 앱에서 다시 올리기.
 */
public class UploadWorker extends Worker {
    static final String CHANNEL = "uploads";
    static final String PREFS = "bg_upload";
    static final int MAX_TRIES = 5;

    public UploadWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Data d = getInputData();
        String name = d.getString("name");
        try {
            setForegroundAsync(foreground("사진·영상 올리는 중", name == null ? "" : name));
        } catch (Exception ignored) {
            // 알림 권한이 없어도 업로드는 계속
        }
        SharedPreferences p = getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String base = p.getString("url", null);
        String key = p.getString("key", null);
        String owner = p.getString("owner", null);
        if (base == null || key == null || owner == null) return Result.failure();
        try {
            // 1) 업로드 주소
            JSONObject req = new JSONObject();
            req.put("action", "upload");
            req.put("trip", d.getString("trip"));
            req.put("title", d.getString("title"));
            req.put("name", name);
            req.put("mime", d.getString("mime"));
            req.put("size", d.getLong("size", 0));
            req.put("owner_key", owner);
            HttpURLConnection c1 = post(base + "/functions/v1/drive", key, null, req.toString());
            int s1 = c1.getResponseCode();
            String b1 = read(s1 < 400 ? c1.getInputStream() : c1.getErrorStream());
            if (s1 == 400 || s1 == 401 || s1 == 403 || s1 == 404) return fail(d, "업로드 주소: " + b1);
            if (s1 >= 300) throw new IOException("업로드 주소 " + s1);
            String uploadUrl = new JSONObject(b1).getString("upload_url");

            // 2) 파일 보내기 (휴대폰 저장소에서 바로 흘려 보냄 → 큰 영상도 메모리 걱정 없음)
            Uri uri = Uri.parse(d.getString("uri"));
            long size = d.getLong("size", -1);
            HttpURLConnection c2 = (HttpURLConnection) new URL(uploadUrl).openConnection();
            c2.setRequestMethod("PUT");
            c2.setDoOutput(true);
            c2.setConnectTimeout(30000);
            c2.setReadTimeout(120000);
            c2.setRequestProperty("Content-Type", d.getString("mime"));
            if (size > 0) c2.setFixedLengthStreamingMode(size);
            else c2.setChunkedStreamingMode(1 << 20);
            try (InputStream in = getApplicationContext().getContentResolver().openInputStream(uri);
                 OutputStream out = c2.getOutputStream()) {
                if (in == null) return fail(d, "파일을 열 수 없어요 (지워졌거나 권한이 없음)");
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (isStopped()) throw new IOException("중단됨");
                    out.write(buf, 0, n);
                }
            }
            int s2 = c2.getResponseCode();
            String b2 = read(s2 < 400 ? c2.getInputStream() : c2.getErrorStream());
            if (s2 >= 300) throw new IOException("드라이브 " + s2);
            String fileId = new JSONObject(b2).getString("id");

            // 3) 앨범 등록
            JSONObject m = new JSONObject();
            m.put("p_trip", d.getString("trip"));
            m.put("p_item", d.getString("item") == null ? JSONObject.NULL : d.getString("item"));
            m.put("p_kind", d.getString("mime") != null && d.getString("mime").startsWith("video/") ? "video" : "photo");
            m.put("p_path", "gd:" + fileId);
            m.put("p_caption", JSONObject.NULL);
            m.put("p_by", d.getString("by") == null ? JSONObject.NULL : d.getString("by"));
            m.put("p_day", d.getString("item") == null && d.getString("day") != null ? d.getString("day") : JSONObject.NULL);
            HttpURLConnection c3 = post(base + "/rest/v1/rpc/add_media", key, owner, m.toString());
            int s3 = c3.getResponseCode();
            String b3 = read(s3 < 400 ? c3.getInputStream() : c3.getErrorStream());
            if (s3 >= 300) throw new IOException("앨범 등록 " + s3 + " " + b3);
            return Result.success();
        } catch (Exception e) {
            // 끊김 등 → 처음부터 다시 (안드로이드가 잠시 뒤 다시 실행)
            if (getRunAttemptCount() + 1 >= MAX_TRIES) return fail(d, String.valueOf(e.getMessage()));
            return Result.retry();
        }
    }

    /** 마지막 실패 → 실패 목록에 저장 (앱의 '다시 올리기'로 다시 넣을 수 있게) */
    private Result fail(Data d, String why) {
        try {
            SharedPreferences p = getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(p.getString("failed", "[]"));
            JSONObject o = new JSONObject();
            for (String k : new String[]{"uri", "name", "mime", "trip", "title", "item", "day", "by"}) o.put(k, d.getString(k));
            o.put("size", d.getLong("size", 0));
            o.put("error", why);
            arr.put(o);
            p.edit().putString("failed", arr.toString()).apply();
        } catch (Exception ignored) {
        }
        return Result.failure();
    }

    private static HttpURLConnection post(String url, String apikey, String ownerHeader, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(30000);
        c.setReadTimeout(60000);
        c.setRequestProperty("apikey", apikey);
        c.setRequestProperty("Content-Type", "application/json");
        if (ownerHeader != null) c.setRequestProperty("x-owner-key", ownerHeader); // DB 잠금 통과 (서버 함수에는 보내지 않음)
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        c.setFixedLengthStreamingMode(b.length);
        try (OutputStream o = c.getOutputStream()) {
            o.write(b);
        }
        return c;
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream i = in) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = i.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toString("UTF-8");
        }
    }

    private ForegroundInfo foreground(String title, String text) {
        Context ctx = getApplicationContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "사진·영상 올리기", NotificationManager.IMPORTANCE_LOW));
        }
        Notification n = new NotificationCompat.Builder(ctx, CHANNEL)
                .setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setOngoing(true)
                .setProgress(0, 0, true)
                .build();
        int id = 4100;
        if (Build.VERSION.SDK_INT >= 29) return new ForegroundInfo(id, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        return new ForegroundInfo(id, n);
    }
}
