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
    private Button toggleButton;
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

    @Override protected void onResume() {
        super.onResume();
        syncButton();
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
        detail.setText("Tap the button to start screen sharing. Android will ask you to approve screen capture. Tap the same button again to stop sharing. A permanent notification also provides a Stop control.");
        detail.setTextSize(16);
        detail.setTextColor(0xFFE0E6F0);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 24, 0, 24);

        status = new TextView(this);
        status.setTextColor(0xFF8FE3B0);
        status.setGravity(Gravity.CENTER);

        toggleButton = new Button(this);
        toggleButton.setOnClickListener(v -> toggleSharing());

        root.addView(title);
        root.addView(detail);
        root.addView(status);
        root.addView(toggleButton);
        setContentView(root);
        syncButton();
    }

    private void syncButton() {
        if (toggleButton == null || status == null) return;
        if (ScreenShareService.isRunning) {
            toggleButton.setText("STOP SCREEN SHARING");
            status.setText("Sharing service is running. Tap to stop.");
        } else {
            toggleButton.setText("START SCREEN SHARING");
            status.setText(sessionId == null
                    ? "Open your personal sharing link sent by Admin first."
                    : "Ready. Tap START SCREEN SHARING and approve Android's prompt.");
        }
        toggleButton.setEnabled(!permissionRequestOpen);
    }

    private void toggleSharing() {
        if (ScreenShareService.isRunning) {
            stopService(new Intent(this, ScreenShareService.class));
            ScreenShareService.isRunning = false;
            status.setText("Screen sharing stopped.");
            syncButton();
            return;
        }
        requestCapture();
    }

    private void requestCapture() {
        if (sessionId == null) {
            status.setText("No active session link. Open the sharing link sent by the Admin first.");
            return;
        }
        if (permissionRequestOpen) return;
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            if (manager == null) {
                status.setText("Screen sharing is not available on this device.");
                return;
            }
            permissionRequestOpen = true;
            toggleButton.setEnabled(false);
            status.setText("Android permission window opened. Select the screen/app and tap Start now.");
            startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CAPTURE);
        } catch (Exception e) {
            permissionRequestOpen = false;
            syncButton();
            status.setText("Could not open Android permission. Please try again.");
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_CAPTURE) return;
        permissionRequestOpen = false;

        if (resultCode != RESULT_OK || data == null) {
            status.setText("Permission not approved. Sharing is OFF.");
            syncButton();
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
            status.setText("Starting screen sharing. Wait for the persistent notification.");
            toggleButton.setText("STOP SCREEN SHARING");
            toggleButton.setEnabled(true);
        } catch (Exception e) {
            status.setText("Could not start sharing. Please open the link and try again.");
            syncButton();
        }
    }
}
