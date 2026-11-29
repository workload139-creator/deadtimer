package com.deadtimer.securitytesting;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.WindowMetrics;
import io.socket.client.IO;
import io.socket.client.Socket;
import java.io.ByteArrayOutputStream;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;

public class ScreenShareService extends Service {
    public static final String ACTION_STOP = "com.deadtimer.securitytesting.STOP";
    private static final String SERVER = "https://deadtimer.onrender.com";
    private static final String CHANNEL = "security_testing_share";
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread thread;
    private Handler handler;
    private Socket socket;
    private String sessionId;
    private long lastFrame;
    private int width, height, density;

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) { stopSharing(); return START_NOT_STICKY; }
        if (intent == null || !intent.hasExtra("projectionData")) { stopSelf(); return START_NOT_STICKY; }
        sessionId = intent.getStringExtra("sessionId");
        createChannel();
        startForeground(44, buildNotification());
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(intent.getIntExtra("resultCode", ActivityResult.RESULT_OK), (Intent) intent.getParcelableExtra("projectionData"));
        if (projection == null) { stopSharing(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() { @Override public void onStop() { stopSharing(); } }, new Handler(getMainLooper()));
        startSocket();
        startCapture();
        return START_NOT_STICKY;
    }

    private void startSocket() {
        try {
            socket = IO.socket(SERVER);
            socket.on(Socket.EVENT_CONNECT, args -> { socket.emit("participant:join", sessionId); socket.emit("participant:screen-status", true); });
            socket.connect();
        } catch (URISyntaxException e) { stopSharing(); }
    }

    private void startCapture() {
        WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowMetrics metrics = wm.getCurrentWindowMetrics();
            width = metrics.getBounds().width(); height = metrics.getBounds().height();
        } else {
            DisplayMetrics metrics = new DisplayMetrics(); wm.getDefaultDisplay().getRealMetrics(metrics);
            width = metrics.widthPixels; height = metrics.heightPixels;
        }
        float scale = Math.min(1f, 720f / Math.max(width, height));
        width = Math.max(2, ((int)(width * scale)) & ~1); height = Math.max(2, ((int)(height * scale)) & ~1);
        density = getResources().getDisplayMetrics().densityDpi;
        thread = new HandlerThread("ScreenCaptureWorker"); thread.start(); handler = new Handler(thread.getLooper());
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        reader.setOnImageAvailableListener(this::onImage, handler);
        display = projection.createVirtualDisplay("Security Testing Screen Share", width, height, density, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
    }

    private void onImage(ImageReader source) {
        Image image = null;
        try {
            image = source.acquireLatestImage();
            if (image == null || socket == null || !socket.connected()) return;
            long now = System.currentTimeMillis(); if (now - lastFrame < 500) return; lastFrame = now;
            Image.Plane plane = image.getPlanes()[0]; ByteBuffer buffer = plane.getBuffer();
            int pixelStride = plane.getPixelStride(), rowStride = plane.getRowStride();
            int rowPadding = rowStride - pixelStride * width;
            Bitmap padded = Bitmap.createBitmap(width + rowPadding / pixelStride, height, Bitmap.Config.ARGB_8888);
            buffer.rewind(); padded.copyPixelsFromBuffer(buffer);
            Bitmap frame = Bitmap.createBitmap(padded, 0, 0, width, height);
            ByteArrayOutputStream out = new ByteArrayOutputStream(); frame.compress(Bitmap.CompressFormat.JPEG, 45, out);
            String payload = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            socket.emit("participant:screen-frame", payload);
            padded.recycle(); frame.recycle();
        } catch (Exception ignored) { } finally { if (image != null) image.close(); }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Screen sharing", NotificationManager.IMPORTANCE_LOW);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        Intent stop = new Intent(this, ScreenShareService.class).setAction(ACTION_STOP);
        PendingIntent pending = PendingIntent.getService(this, 45, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return b.setSmallIcon(android.R.drawable.ic_menu_view).setContentTitle("Security Testing · Screen sharing active").setContentText("Your screen is being shared. Tap Stop to end sharing.").setOngoing(true).addAction(android.R.drawable.ic_media_pause, "Stop sharing", pending).build();
    }

    private void stopSharing() {
        try { if (socket != null) { socket.emit("participant:screen-status", false); socket.emit("participant:stop"); socket.disconnect(); socket.close(); socket = null; } } catch (Exception ignored) { }
        try { if (display != null) { display.release(); display = null; } } catch (Exception ignored) { }
        try { if (reader != null) { reader.close(); reader = null; } } catch (Exception ignored) { }
        try { if (projection != null) { projection.stop(); projection = null; } } catch (Exception ignored) { }
        if (thread != null) { thread.quitSafely(); thread = null; }
        stopForeground(true); stopSelf();
    }

    @Override public void onDestroy() { stopSharing(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }

    private static final class ActivityResult { static final int RESULT_OK = -1; }
}
