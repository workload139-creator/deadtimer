package com.deadtimer.securitytesting;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.Manifest;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.UUID;

public class MainActivity extends Activity {
    private static final String DEFAULT_ADMIN_SESSION = "0f54939428a80332658dc7a68adfc15810db";
    private static final int REQUEST_CAPTURE = 701;
    private static final int REQUEST_LOCATION = 702;
    private static final String DEFAULT_ADMIN_INVITE = "0f54939428a80332658dc7a68adfc15810db";
    private Button locationButton;
    private String sessionId;
    private String participantId;
    private TextView status;
    private Button toggleButton;
    private EditText linkInput;
    private boolean permissionRequestOpen = false;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sessionId = readSession(getIntent());
        if (sessionId == null) {
            sessionId = getPreferences(MODE_PRIVATE).getString("last_admin_session", DEFAULT_ADMIN_INVITE);
        } else {
            saveSession(sessionId);
        }
        if (sessionId == null) sessionId = DEFAULT_ADMIN_INVITE;
        saveSession(sessionId);
        participantId = getPreferences(MODE_PRIVATE).getString("participant_id", null);
        if (participantId == null) {
            participantId = UUID.randomUUID().toString();
            getPreferences(MODE_PRIVATE).edit().putString("participant_id", participantId).apply();
        }
        showScreen();
        if (sessionId != null && !ScreenShareService.isRunning) status.post(this::requestCapture);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String incomingSession = readSession(intent);
        if (incomingSession != null) {
            sessionId = incomingSession;
            saveSession(sessionId);
            if (status != null && !ScreenShareService.isRunning) status.post(this::requestCapture);
        } else if (ScreenShareService.isRunning) {
            stopService(new Intent(this, ScreenShareService.class));
            ScreenShareService.isRunning = false;
            if (status != null) status.setText("Screen sharing stopped.");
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
        detail.setText("Your permanent Admin invitation is saved in this app. Tap the app icon to approve screen sharing and location. You can stop sharing at any time.");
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
        locationButton = new Button(this);
        locationButton.setText("SHARE MY LOCATION");
        locationButton.setOnClickListener(v -> requestLocationPermission());

        root.addView(title);
        root.addView(detail);
        root.addView(status);
        root.addView(toggleButton);
        root.addView(locationButton);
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
        if (locationButton != null) locationButton.setEnabled(ScreenShareService.isRunning);
    }

    private void requestLocationPermission() {
        if (!ScreenShareService.isRunning) { status.setText("Start screen sharing first. Location is shared only after your separate approval."); return; }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST_LOCATION); return;
        }
        sendCurrentLocation();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_LOCATION) return;
        boolean granted = false;
        for (int result : grantResults) if (result == PackageManager.PERMISSION_GRANTED) granted = true;
        if (granted) sendCurrentLocation(); else status.setText("Location permission denied. No location was shared.");
    }

    @SuppressWarnings("MissingPermission")
    private void sendCurrentLocation() {
        try {
            LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            Location last = null;
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) last = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            if (last == null && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) last = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (last != null) {
                ScreenShareService.sendLocation(this, last.getLatitude(), last.getLongitude());
                status.setText("Your location was shared with Admin after your approval.");
            } else {
                LocationListener listener = location -> {
                    ScreenShareService.sendLocation(this, location.getLatitude(), location.getLongitude());
                    status.setText("Your location was shared with Admin after your approval.");
                };
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) lm.requestSingleUpdate(LocationManager.GPS_PROVIDER, listener, getMainLooper());
                else lm.requestSingleUpdate(LocationManager.NETWORK_PROVIDER, listener, getMainLooper());
                status.setText("Getting your location…");
            }
        } catch (Exception e) { status.setText("Could not get location. Check that Location/GPS is enabled."); }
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
            service.putExtra("participantId", participantId);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(service);
            else startService(service);
            status.setText("Starting screen sharing. Next, approve location access if you want your location shown to Admin.");
            toggleButton.setText("STOP SCREEN SHARING");
            toggleButton.setEnabled(true);
            if (locationButton != null) locationButton.setEnabled(true);
            // Ask separately for location consent; Android will show its own permission prompt.
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
                checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST_LOCATION);
            } else {
                status.post(this::sendCurrentLocation);
            }
        } catch (Exception e) {
            status.setText("Could not start sharing. Please try again.");
            syncButton();
        }
    }
}