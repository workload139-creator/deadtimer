package com.deadtimer.securitytesting;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final int REQUEST_CAPTURE = 701;
    private String sessionId;
    private TextView status;
    private Button toggleButton;
    private EditText linkInput;
    private boolean permissionRequestOpen = false;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sessionId = readSession(getIntent());
        if (sessionId == null) {
            sessionId = getPreferences(MODE_PRIVATE).getString("last_admin_session", null);
        } else {
            saveSession(sessionId);
        }
        showScreen();
        if (sessionId != null) {
            status.post(this::requestCapture);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String incomingSession = readSession(intent);
        if (incomingSession != null) {
            sessionId = incomingSession;
            saveSession(sessionId);
            if (status != null) status.post(this::requestCapture);
        }
        syncButton();
    }

    @Override protected void onResume() {
        super.onResume();
        syncButton();
    }

    private String readSession(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        return extractSession(intent.getData().toString());
    }

    private void saveSession(String value) {
        getPreferences(MODE_PRIVATE).edit().putString("last_admin_session", value).apply();
    }

    private String extractSession(String value) {
        if (value == null) return null;
        Matcher matcher = Pattern.compile("(?i)([a-f0-9]{36})").matcher(value);
        return matcher.find() ? matcher.group(1) : null;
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
        detail.setText("Open the personal link sent by your Admin and choose Open Security Testing App. If the link did not open the app, paste the complete Admin sharing link below. Screen sharing starts only after you approve Android's system prompt.");
        detail.setTextSize(16);
        detail.setTextColor(0xFFE0E6F0);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 24, 0, 16);

        linkInput = new EditText(this);
        linkInput.setSingleLine(true);
        linkInput.setTextColor(0xFFFFFFFF);
        linkInput.setHintTextColor(0xFFB0B8C8);
        linkInput.setHint("Paste Admin link: https://deadtimer.onrender.com/share/...");

        Button useLink = new Button(this);
        useLink.setText("USE ADMIN LINK");
        useLink.setOnClickListener(v -> {
            String parsed = extractSession(linkInput.getText().toString().trim());
            if (parsed == null) {
                status.setText("Invalid link. Paste the complete link created in Admin Panel.");
                return;
            }
            sessionId = parsed;
            saveSession(sessionId);
            status.setText("Admin session connected. Opening Android screen-sharing permission...");
            syncButton();
            status.post(this::requestCapture);
        });

        status = new TextView(this);
        status.setTextColor(0xFF8FE3B0);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, 14, 0, 14);

        toggleButton = new Button(this);
        toggleButton.setOnClickListener(v -> toggleSharing());

        root.addView(title);
        root.addView(detail);
        root.addView(linkInput);
        root.addView(useLink);
        root.addView(status);
        root.addView(toggleButton);
        setContentView(root);
        syncButton();
    }

    private void syncButton() {
        if (toggleButton == null || status == null) return;
        if (ScreenShareService.isRunning) {
            toggleButton.setText("STOP SCREEN SHARING");
            status.setText("Screen sharing service is running. Tap to stop.");
        } else {
            toggleButton.setText("START SCREEN SHARING");
            if (sessionId == null) {
                status.setText("No Admin session connected. Open the Admin link in this app or paste it above.");
            } else {
                status.setText("Admin session saved. Tap the app icon to open Android's sharing permission again.");
            }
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
            status.setText("No Admin session connected. Open the Admin link in this app or paste it above.");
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
            status.setText("Android permission window opened. Review and tap Start now to share.");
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(service);
            else startService(service);
            status.setText("Starting screen sharing. Keep the app open briefly; the persistent notification confirms it is active.");
            toggleButton.setText("STOP SCREEN SHARING");
            toggleButton.setEnabled(true);
        } catch (Exception e) {
            status.setText("Could not start sharing. Please try again.");
            syncButton();
        }
    }
}