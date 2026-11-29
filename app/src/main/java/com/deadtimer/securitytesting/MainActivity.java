package com.deadtimer.securitytesting;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int REQUEST_CAPTURE = 701;
    private String sessionId;
    private TextView status;
    private Button startButton;
    private boolean permissionRequestOpen = false;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sessionId = readSession(getIntent());
        showScreen();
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
        root.setPadding(36, 36, 36, 36);
        root.setBackgroundColor(0xFF101522);

        TextView title = new TextView(this);
        title.setText("SECURITY TESTING");
        title.setTextSize(25);
        title.setTextColor(0xFFFFFFFF);
        title.setGravity(Gravity.CENTER);

        TextView detail = new TextView(this);
        detail.setText("Screen sharing starts only after you approve Android's system screen-capture prompt. The administrator can view your screen while sharing is active. You can stop at any time.");
        detail.setTextSize(16);
        detail.setTextColor(0xFFE0E6F0);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 24, 0, 24);

        status = new TextView(this);
        status.setTextColor(0xFF8FE3B0);
        status.setGravity(Gravity.CENTER);
        status.setText(sessionId == null
                ? "Open your personal sharing link to connect."
                : "Ready to request screen-sharing permission.");

        startButton = new Button(this);
        startButton.setText("ALLOW SCREEN SHARING");
        startButton.setEnabled(true);
        startButton.setOnClickListener(v -> requestCapture());

        Button stop = new Button(this);
        stop.setText("STOP SHARING");
        stop.setOnClickListener(v -> {
            stopService(new Intent(this, ScreenShareService.class).setAction(ScreenShareService.ACTION_STOP));
            status.setText("Sharing stopped.");
            startButton.setEnabled(sessionId != null);
        });

        root.addView(title);
        root.addView(detail);
        root.addView(status);
        root.addView(startButton);
        root.addView(stop);
        setContentView(root);
    }

    private void requestCapture() {
        if (sessionId == null) {
            status.setText("No active session link. Open the sharing link sent by the Admin first.");
            startButton.setEnabled(true);
            return;
        }
        if (permissionRequestOpen) {
            status.setText("Android's permission window is already open. Approve it there, or press Back and try again.");
            return;
        }
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            if (manager == null) {
                status.setText("Screen sharing is not available on this device.");
                return;
            }
            permissionRequestOpen = true;
            startButton.setEnabled(false);
            status.setText("Android permission window opened. Tap Start now / Start sharing in that system window.");
            startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CAPTURE);
        } catch (Exception e) {
            permissionRequestOpen = false;
            startButton.setEnabled(true);
            status.setText("Could not open Android permission. Please try again.");
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_CAPTURE) return;
        permissionRequestOpen = false;

        if (resultCode != RESULT_OK || data == null) {
            status.setText("Permission was not approved. Sharing is OFF. Tap ALLOW SCREEN SHARING to try again.");
            startButton.setEnabled(true);
            return;
        }

        try {
            Intent service = new Intent(this, ScreenShareService.class);
            service.putExtra("resultCode", resultCode);
            service.putExtra("projectionData", data);
            service.putExtra("sessionId", sessionId);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(service);
            } else {
                startService(service);
            }
            status.setText("Sharing request sent. Keep this app open briefly; the persistent notification will confirm when active.");
            startButton.setEnabled(false);
        } catch (Exception e) {
            status.setText("Could not start sharing. Please reopen the link and try again.");
            startButton.setEnabled(true);
        }
    }
}
