package com.deadtimer.securitytesting;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.content.pm.ServiceInfo;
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
    public static volatile boolean isRunning = false;\n    public static volatile boolean isStarting = false;
    private static final String SERVER = "https://deadtimer.onrender.com";
    private static final String CHANNEL = "security_testing_share";
    private static volatile ScreenShareService instance;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread thread;
    private Handler handler;
    private Socket socket;
    private String sessionId;
    private String participantId;
    private long lastFrame;
    private int width, height, density;
    private boolean stopping = false;
    private boolean announcedToAdmin = false;
    private static volatile Double pendingLatitude = null;
    private static volatile Double pendingLongitude = null;

    @Override public void onCreate() { super.onCreate(); instance = this; }

    public static void sendLocation(Context context, double latitude, double longitude) {
        pendingLatitude = latitude;
        pendingLongitude = longitude;
        ScreenShareService current = instance;
        if (current == null || current.socket == null || !current.socket.connected()) return;
        try {
            org.json.JSONObject point = new org.json.JSONObject();
            point.put("latitude", latitude); point.put("longitude", longitude); point.put("at", System.currentTimeMillis());
            current.socket.emit("participant:location", point);
        } catch (org.json.JSONException ignored) { }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSharing();
            return START_NOT_STICKY;
        }
        if (isRunning || isStarting) return START_NOT_STICKY;\n        if (intent == null || !intent.hasExtra("projectionData")) {
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            sessionId = intent.getStringExtra("sessionId");
            participantId = intent.getStringExtra("participantId");
            if (sessionId == null || !sessionId.matches("[a-fA-F0-9]{36}") ||
                participantId == null || !participantId.matches("[a-fA-F0-9-]{36}")) {
                stopSelf();
                return START_NOT_STICKY;
            }

            isStarting = true;\n            createChannel();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(44, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else {
                startForeground(44, buildNotification());
            }

            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            Intent permissionData;
            if (Build.VERSION.SDK_INT >= 33) {
                permissionData = intent.getParcelableExtra("projectionData", Intent.class);
            } else {
                permissionData = (Intent) intent.getParcelableExtra("projectionData");
            }
            if (permissionData == null) throw new IllegalStateException("Missing screen-capture approval");

            projection = manager.getMediaProjection(intent.getIntExtra("resultCode", -1), permissionData);
            if (projection == null) throw new IllegalStateException("Android did not provide screen capture");

            projection.registerCallback(new MediaProjection.Callback() {
                @Override public void onStop() { stopSharing(); }
            }, new Handler(getMainLooper()));

            startSocket();
            if (projection != null) startCapture();
        } catch (Exception e) {
            stopSharing();
        }
        return START_NOT_STICKY;
    }

    private void startSocket() {
        try {
            socket = IO.socket(SERVER);
            socket.on(Socket.EVENT_CONNECT, args -> {
                if (socket != null && sessionId != null) {
                    try {
                        org.json.JSONObject join = new org.json.JSONObject();
                        join.put("inviteId", sessionId);
                        join.put("participantId", participantId);
                        socket.emit("participant:join", join);
                        socket.emit("participant:screen-status", true);
                    } catch (org.json.JSONException ignored) {
                        // Do not crash the sharing service if the join payload cannot be built.
                    }
                    Double lat = pendingLatitude, lon = pendingLongitude;
                    if (lat != null && lon != null) {
                        sendLocation(ScreenShareService.this, lat, lon);
                    }
                }
            });
            socket.connect();
        } catch (URISyntaxException e) {
            throw new IllegalStateException("Unable to connect to sharing server", e);
        }
    }

    private void startCapture() {
        WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowMetrics metrics = wm.getCurrentWindowMetrics();
            width = metrics.getBounds().width();
            height = metrics.getBounds().height();
        } else {
            DisplayMetrics metrics = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(metrics);
            width = metrics.widthPixels;
            height = metrics.heightPixels;
        }

        float scale = Math.min(1f, 720f / Math.max(width, height));
        width = Math.max(2, ((int) (width * scale)) & ~1);
        height = Math.max(2, ((int) (height * scale)) & ~1);
        density = getResources().getDisplayMetrics().densityDpi;

        thread = new HandlerThread("ScreenCaptureWorker");
        thread.start();
        handler = new Handler(thread.getLooper());
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        reader.setOnImageAvailableListener(this::onImage, handler);
        display = projection.createVirtualDisplay(
                "Security Testing Screen Share", width, height, density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.getSurface(), null, handler);
        if (display == null) throw new IllegalStateException("Could not create screen display");
        isRunning = true;\n        isStarting = false;
    }

    private void onImage(ImageReader source) {
        Image image = null;
        Bitmap padded = null;
        Bitmap frame = null;
        try {
            image = source.acquireLatestImage();
            if (image == null || socket == null || !socket.connected()) return;
            long now = System.currentTimeMillis();
            if (now - lastFrame < 500) return;
            lastFrame = now;

            Image.Plane plane = image.getPlanes()[0];
            ByteBuffer buffer = plane.getBuffer();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int rowPadding = rowStride - pixelStride * width;
            padded = Bitmap.createBitmap(width + rowPadding / pixelStride, height, Bitmap.Config.ARGB_8888);
            buffer.rewind();
            padded.copyPixelsFromBuffer(buffer);
            frame = Bitmap.createBitmap(padded, 0, 0, width, height);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            frame.compress(Bitmap.CompressFormat.JPEG, 45, out);
            String payload = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            socket.emit("participant:screen-frame", payload);
        } catch (Exception ignored) {
            // A transient frame error should not crash the foreground sharing service.
        } finally {
            if (frame != null) frame.recycle();
            if (padded != null) padded.recycle();
            if (image != null) image.close();
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL, "Screen sharing", NotificationManager.IMPORTANCE_LOW);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        Intent stop = new Intent(this, ScreenShareService.class).setAction(ACTION_STOP);
        PendingIntent pending = PendingIntent.getService(
                this, 45, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentTitle("Security Testing · Screen sharing active")
                .setContentText("Your screen is being shared. Tap Stop to end sharing.")
                .setOngoing(true)
                .addAction(android.R.drawable.ic_media_pause, "Stop sharing", pending)
                .build();
    }

    private void stopSharing() {
        if (stopping) return;
        stopping = true;
        isRunning = false;\n        isStarting = false;

        Socket activeSocket = socket;
        socket = null;
        try {
            if (activeSocket != null) {
                activeSocket.emit("participant:screen-status", false);
                activeSocket.emit("participant:stop");
                activeSocket.disconnect();
                activeSocket.close();
            }
        } catch (Exception ignored) { }

        if (display != null) {
            try { display.release(); } catch (Exception ignored) { }
            display = null;
        }
        if (reader != null) {
            try { reader.close(); } catch (Exception ignored) { }
            reader = null;
        }
        MediaProjection activeProjection = projection;
        projection = null;
        if (activeProjection != null) {
            try { activeProjection.stop(); } catch (Exception ignored) { }
        }
        if (thread != null) {
            thread.quitSafely();
            thread = null;
        }
        stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() {
        stopSharing();
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
