package com.kararboazar313.hawza.jafarsadiq;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Locale;

@CapacitorPlugin(name = "UpdateInstaller")
public class UpdateInstallerPlugin extends Plugin {
    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            android.content.pm.PackageInfo info = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            JSObject result = new JSObject();
            result.put("versionName", info.versionName == null ? "" : info.versionName);
            result.put("versionCode", code);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("تعذر قراءة إصدار التطبيق", e);
        }
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String url = call.getString("url", "");
        String version = call.getString("version", "latest");
        if (url == null || !url.startsWith("https://github.com/")) {
            call.reject("مصدر ملف التحديث غير موثوق");
            return;
        }
        try {
            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                call.reject("خدمة تنزيل أندرويد غير متاحة");
                return;
            }
            String safeVersion = version.replaceAll("[^A-Za-z0-9._-]", "_");
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle("تحديث حوزة الإمام جعفر الصادق");
            request.setDescription("جارٍ تنزيل الإصدار " + safeVersion);
            request.setMimeType("application/vnd.android.package-archive");
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(
                getContext(),
                Environment.DIRECTORY_DOWNLOADS,
                "hawza-update-" + safeVersion + ".apk"
            );
            long id = manager.enqueue(request);
            JSObject result = new JSObject();
            result.put("downloadId", id);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("تعذر بدء تنزيل التحديث", e);
        }
    }

    @PluginMethod
    public void getDownloadProgress(PluginCall call) {
        long id = call.getLong("downloadId", -1L);
        if (id < 0) {
            call.reject("معرّف التنزيل غير صالح");
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            call.reject("خدمة التنزيل غير متاحة");
            return;
        }
        Cursor cursor = null;
        try {
            DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
            cursor = manager.query(query);
            if (cursor == null || !cursor.moveToFirst()) {
                call.reject("لم يتم العثور على عملية التنزيل");
                return;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            JSObject result = new JSObject();
            result.put("downloadedBytes", downloaded);
            result.put("totalBytes", total);
            result.put("percent", total > 0 ? Math.min(100, Math.round(downloaded * 100.0 / total)) : 0);
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                result.put("status", "complete");
                result.put("percent", 100);
            } else if (status == DownloadManager.STATUS_FAILED) {
                int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                result.put("status", "failed");
                result.put("error", "فشل تنزيل ملف التحديث (رمز " + reason + ")");
            } else {
                result.put("status", "downloading");
            }
            call.resolve(result);
        } catch (Exception e) {
            call.reject("تعذر قراءة حالة التنزيل", e);
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        long id = call.getLong("downloadId", -1L);
        String expectedHash = call.getString("sha256", "");
        if (id < 0 || expectedHash == null || !expectedHash.matches("(?i)[a-f0-9]{64}")) {
            call.reject("بيانات التحقق من ملف التحديث غير صالحة");
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            call.reject("خدمة التنزيل غير متاحة");
            return;
        }
        try {
            DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
            Cursor cursor = manager.query(query);
            boolean complete = false;
            if (cursor != null) {
                if (cursor.moveToFirst()) {
                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    complete = status == DownloadManager.STATUS_SUCCESSFUL;
                }
                cursor.close();
            }
            if (!complete) {
                call.reject("لم يكتمل تنزيل ملف التحديث بعد");
                return;
            }
            Uri apkUri = manager.getUriForDownloadedFile(id);
            if (apkUri == null) {
                call.reject("تعذر الوصول إلى ملف التحديث المنزّل");
                return;
            }
            String actualHash = sha256(apkUri);
            if (!expectedHash.equalsIgnoreCase(actualHash)) {
                call.reject("فشل التحقق من سلامة ملف التحديث؛ أوقفنا التثبيت");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("needsPermission", true);
                call.resolve(result);
                return;
            }

            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(install);
            JSObject result = new JSObject();
            result.put("needsPermission", false);
            result.put("installerOpened", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("تعذر فتح مثبت تحديث الحوزة", e);
        }
    }

    private String sha256(Uri uri) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IllegalStateException("File stream is unavailable");
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        byte[] bytes = digest.digest();
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format(Locale.US, "%02x", b & 0xff));
        return out.toString();
    }
}
