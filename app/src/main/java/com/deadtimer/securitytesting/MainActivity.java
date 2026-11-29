package com.deadtimer.securitytesting;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int REQUEST_CAPTURE = 701;
    private String sessionId;
    private TextView status;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sessionId = readSession(getIntent());
        showScreen();
        if (sessionId != null) findViewById(android.R.id.content).post(this::requestCapture);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        sessionId = readSession(intent);
        showScreen();
    }

    private String readSession(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        String value = intent.getData().getLastPathSegment();
        if (value == null || !value.matches("[a-fA-F0-9]{20,80}")) return null;
        return value;
    }

    private void showScreen() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(32, 32, 32, 32);
        TextView title = new TextView(this);
        title.setText("SECURITY TESTING");
        title.setTextSize(26);
        title.setGravity(Gravity.CENTER);
        TextView detail = new TextView(this);
        detail.setText("Screen sharing will start only after you approve Android's screen-capture prompt. Your screen will be visible to the session administrator while sharing is active.");
        detail.setTextSize(16);
        detail.setPadding(0, 24, 0, 24);
        status = new TextView(this);
        status.setText(sessionId == null ? "Open the personal sharing link again to connect." : "Ready to request screen-sharing permission.");
        Button start = new Button(this);
        start.setText("ALLOW SCREEN SHARING");
        start.setEnabled(sessionId != null);
        start.setOnClickListener(v -> requestCapture());
        Button stop = new Button(this);
        stop.setText("STOP SHARING");
        stop.setOnClickListener(v -> { stopService(new Intent(this, ScreenShareService.class).setAction(ScreenShareService.ACTION_STOP)); status.setText("Sharing stopped."); });
        root.addView(title);
        root.addView(detail);
        root.addView(status);
        root.addView(start);
        root.addView(stop);
        setContentView(root);
    }

    private void requestCapture() {
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        status.setText("Waiting for your Android permission...");
        startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CAPTURE);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_CAPTURE) return;
        if (resultCode != RESULT_OK || data == null) {
            status.setText("Permission not granted. Screen sharing is OFF.");
            return;
        }
        Intent service = new Intent(this, ScreenShareService.class);
        service.putExtra("resultCode", resultCode);
        service.putExtra("projectionData", data);
        service.putExtra("sessionId", sessionId);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(service); else startService(service);
        status.setText("Sharing is active. Android shows an ongoing sharing notification; use Stop Sharing anytime.");
    }
}
