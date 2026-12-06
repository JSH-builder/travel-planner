package io.github.jshbuilder.travelnote;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.os.Environment;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Size;

import androidx.activity.result.ActivityResult;
import androidx.exifinterface.media.ExifInterface;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

/**
 * 화면(웹)에서 부르는 안드로이드 기능: 사진·영상 고르기(찍은 시각·작은 미리보기 포함), 백그라운드 업로드 맡기기, 진행 상황.
 * JS: Capacitor.Plugins.BgUpload.pick() / enqueue({items, auth}) / status() / retryFailed()
 */
@CapacitorPlugin(name = "BgUpload", permissions = {@Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})})
public class BgUploadPlugin extends Plugin {
    static final String TAG = "travel-upload";

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i;
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            // 안드로이드 사진 선택 창 (갤러리처럼 날짜별 사진·영상, 여러 장 고르기). '내 파일' 창 대신
            i = new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES);
            i.putExtra(android.provider.MediaStore.EXTRA_PICK_IMAGES_MAX, android.provider.MediaStore.getPickImagesMaxLimit());
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSArray files = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ContentResolver cr = getContext().getContentResolver();
            if (data.getClipData() != null) {
                for (int k = 0; k < data.getClipData().getItemCount(); k++) files.put(describe(cr, data.getClipData().getItemAt(k).getUri()));
            } else if (data.getData() != null) {
                files.put(describe(cr, data.getData()));
            }
        }
        JSObject ret = new JSObject();
        ret.put("files", files);
        call.resolve(ret);
    }

    /** 파일 정보 + 찍은 시각(현지 시각) + 작은 미리보기 */
    private JSObject describe(ContentResolver cr, Uri uri) {
        JSObject o = new JSObject();
        try {
            cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); // 앱을 닫아도 나중에 읽을 수 있게
        } catch (Exception ignored) {
        }
        String mime = cr.getType(uri);
        o.put("uri", uri.toString());
        o.put("mime", mime == null ? "application/octet-stream" : mime);
        long modified = 0;
        try (Cursor c = cr.query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int s = c.getColumnIndex(OpenableColumns.SIZE);
                int m = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                if (n >= 0) o.put("name", c.getString(n));
                if (s >= 0) o.put("size", c.getLong(s));
                if (m >= 0) modified = c.getLong(m);
                int dt = c.getColumnIndex("datetaken"); // 사진 선택 창에서 고른 것: 찍은 시각(ms)
                if (dt >= 0 && !c.isNull(dt)) modified = c.getLong(dt);
            }
        } catch (Exception ignored) {
        }
        String taken = null;
        boolean sure = false;
        try {
            if (mime != null && mime.startsWith("image/")) {
                try (InputStream in = cr.openInputStream(uri)) {
                    if (in != null) {
                        ExifInterface ex = new ExifInterface(in);
                        String dt = ex.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
                        if (dt == null) dt = ex.getAttribute(ExifInterface.TAG_DATETIME);
                        if (dt != null && dt.length() >= 16) {
                            taken = dt.substring(0, 4) + "-" + dt.substring(5, 7) + "-" + dt.substring(8, 10) + " " + dt.substring(11, 16);
                            sure = true;
                        }
                    }
                }
            } else if (mime != null && mime.startsWith("video/")) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                r.setDataSource(getContext(), uri);
                String v = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE); // 예: 20261127T081530.000Z (UTC)
                r.release();
                if (v != null && v.length() >= 15 && !v.startsWith("1904")) {
                    SimpleDateFormat in = new SimpleDateFormat("yyyyMMdd'T'HHmmss", Locale.US);
                    in.setTimeZone(TimeZone.getTimeZone("UTC"));
                    Date dd = in.parse(v.substring(0, 15));
                    if (dd != null) taken = local(dd.getTime()); // 휴대폰 시간대로 (추정)
                }
            }
        } catch (Exception ignored) {
        }
        if (taken == null && modified > 0) taken = local(modified);
        if (taken != null) {
            o.put("date", taken.substring(0, 10));
            o.put("min", Integer.parseInt(taken.substring(11, 13)) * 60 + Integer.parseInt(taken.substring(14, 16)));
        }
        o.put("sure", sure);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                Bitmap b = cr.loadThumbnail(uri, new Size(160, 160), null);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.JPEG, 70, bo);
                o.put("thumb", "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
            }
        } catch (Exception ignored) {
        }
        return o;
    }

    private static String local(long ms) {
        return new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(new Date(ms));
    }

    /** 업로드 맡기기: {items:[{uri,name,mime,size,trip,title,item,day,by}], auth:{url,key,owner}} */
    @PluginMethod
    public void enqueue(PluginCall call) {
        JSObject auth = call.getObject("auth");
        JSArray items = call.getArray("items");
        if (auth == null || items == null || auth.getString("owner") == null) {
            call.reject("앱에서는 소유자 키로 로그인해야 올릴 수 있어요");
            return;
        }
        getContext().getSharedPreferences(UploadWorker.PREFS, Context.MODE_PRIVATE).edit()
                .putString("url", auth.getString("url")).putString("key", auth.getString("key")).putString("owner", auth.getString("owner")).apply();
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "afterNotify"); // 알림창에 진행 상황 (거절해도 업로드는 됨)
            return;
        }
        afterNotify(call);
    }

    @PermissionCallback
    private void afterNotify(PluginCall call) {
        try {
            JSArray items = call.getArray("items");
            int n = 0;
            for (Object x : items.toList()) {
                JSONObject it = (JSONObject) x;
                schedule(it);
                n++;
            }
            JSObject ret = new JSObject();
            ret.put("queued", n);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    private void schedule(JSONObject it) {
        Data.Builder d = new Data.Builder();
        for (String k : new String[]{"uri", "name", "mime", "trip", "title", "item", "day", "by"}) {
            String v = it.optString(k, null);
            if (v != null && !v.equals("null") && !v.isEmpty()) d.putString(k, v);
        }
        d.putLong("size", it.optLong("size", -1));
        OneTimeWorkRequest w = new OneTimeWorkRequest.Builder(UploadWorker.class)
                .setInputData(d.build())
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .addTag(TAG)
                .build();
        WorkManager.getInstance(getContext()).enqueue(w);
    }

    /** 진행 상황: {pending, running, failed} */
    @PluginMethod
    public void status(PluginCall call) {
        try {
            List<WorkInfo> list = WorkManager.getInstance(getContext()).getWorkInfosByTag(TAG).get();
            int pending = 0, running = 0;
            for (WorkInfo w : list) {
                if (w.getState() == WorkInfo.State.RUNNING) running++;
                else if (w.getState() == WorkInfo.State.ENQUEUED || w.getState() == WorkInfo.State.BLOCKED) pending++;
            }
            SharedPreferences p = getContext().getSharedPreferences(UploadWorker.PREFS, Context.MODE_PRIVATE);
            JSObject ret = new JSObject();
            ret.put("pending", pending);
            ret.put("running", running);
            ret.put("failed", new JSONArray(p.getString("failed", "[]")).length());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    /** 실패한 것 다시 올리기 */
    @PluginMethod
    public void retryFailed(PluginCall call) {
        try {
            SharedPreferences p = getContext().getSharedPreferences(UploadWorker.PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(p.getString("failed", "[]"));
            p.edit().putString("failed", "[]").apply();
            for (int k = 0; k < arr.length(); k++) schedule(arr.getJSONObject(k));
            JSObject ret = new JSObject();
            ret.put("queued", arr.length());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    /** 사진·영상을 휴대폰 갤러리에 저장: {url, auth?, name, mime} → 사진/영상 앱의 '희희락락' 앨범 */
    @PluginMethod
    public void saveUrl(PluginCall call) {
        String url = call.getString("url");
        String auth = call.getString("auth");
        String mime = call.getString("mime", "image/jpeg");
        String name = call.getString("name", "heehee_" + System.currentTimeMillis());
        if (url == null || !(url.startsWith("https://"))) {
            call.reject("잘못된 주소");
            return;
        }
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("이 휴대폰(안드로이드 9 이하)에서는 앱에서 바로 저장할 수 없어요");
            return;
        }
        new Thread(() -> {
            Uri item = null;
            ContentResolver cr = getContext().getContentResolver();
            try {
                HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
                if (auth != null) con.setRequestProperty("Authorization", auth);
                con.setConnectTimeout(20000);
                con.setReadTimeout(60000);
                if (con.getResponseCode() >= 300) throw new Exception("받기 실패 (" + con.getResponseCode() + ")");
                String type = con.getContentType() != null && (con.getContentType().startsWith("image/") || con.getContentType().startsWith("video/")) ? con.getContentType().split(";")[0] : mime;
                boolean video = type.startsWith("video/");
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, type);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/희희락락");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri coll = video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                        : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                item = cr.insert(coll, v);
                if (item == null) throw new Exception("갤러리에 자리를 만들지 못했어요");
                long total = con.getContentLengthLong(), done = 0, shown = -1;
                try (InputStream in = con.getInputStream(); OutputStream out = cr.openOutputStream(item)) {
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        long pct = total > 0 ? done * 100 / total : -1;
                        if (pct != shown && (pct >= 0 || done - shown * 1048576L > 1048576L)) {
                            shown = pct >= 0 ? pct : done / 1048576L;
                            JSObject ev = new JSObject();
                            ev.put("done", done);
                            ev.put("total", total);
                            notifyListeners("saveProgress", ev);
                        }
                    }
                }
                ContentValues fin = new ContentValues();
                fin.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(item, fin, null, null);
                JSObject ret = new JSObject();
                ret.put("video", video);
                call.resolve(ret);
            } catch (Exception e) {
                if (item != null) try { cr.delete(item, null, null); } catch (Exception ignored) { }
                call.reject("저장하지 못했어요: " + e.getMessage());
            }
        }).start();
    }
}
