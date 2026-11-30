package com.deadtimer.securitytesting;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.*;
import android.text.InputType;

public class RemoteAccessActivity extends Activity {
  private static final int CAPTURE_REQUEST=9401;
  private EditText tokenInput;
  private TextView status;
  @Override public void onCreate(Bundle b){
    super.onCreate(b);
    LinearLayout root=new LinearLayout(this); root.setOrientation(1); root.setPadding(28,36,28,28); root.setGravity(Gravity.CENTER);
    root.setBackgroundColor(0xFF101522);
    TextView title=new TextView(this); title.setText("DEADTIMER REMOTE ACCESS"); title.setTextColor(0xFFFFFFFF); title.setTextSize(22); title.setGravity(Gravity.CENTER);
    TextView explain=new TextView(this); explain.setText("Pairing token paste करें। स्क्रीन तभी साझा होगी जब आप Android के system prompt में Start now दबाएँ। Remote touch के लिए Accessibility service अलग से manually enable करनी होगी."); explain.setTextColor(0xFFE0E6F0); explain.setPadding(0,24,0,20);
    tokenInput=new EditText(this); tokenInput.setSingleLine(true); tokenInput.setHint("One-time pairing token"); tokenInput.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
    if(getIntent()!=null&&getIntent().getData()!=null){String incoming=getIntent().getData().getQueryParameter("token");if(incoming!=null)tokenInput.setText(incoming);}
    Button start=new Button(this); start.setText("APPROVE & SHARE SCREEN"); start.setOnClickListener(v->requestCapture());
    Button accessibility=new Button(this); accessibility.setText("ENABLE OPTIONAL TOUCH CONTROL"); accessibility.setOnClickListener(v->startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
    status=new TextView(this); status.setTextColor(0xFF8FE3B0); status.setPadding(0,18,0,18);
    Button stop=new Button(this); stop.setText("STOP REMOTE ACCESS"); stop.setOnClickListener(v->{stopService(new Intent(this,RemoteAccessService.class));status.setText("Remote access stopped.");});
    root.addView(title);root.addView(explain);root.addView(tokenInput);root.addView(start);root.addView(accessibility);root.addView(status);root.addView(stop);setContentView(root);
  }
  private void requestCapture(){
    String token=tokenInput.getText().toString().trim();
    if(!token.matches("[a-f0-9]{48}")){status.setText("Invalid token. Paste the complete one-time token.");return;}
    getPreferences(MODE_PRIVATE).edit().putString("remote_token",token).apply();
    MediaProjectionManager manager=(MediaProjectionManager)getSystemService(MEDIA_PROJECTION_SERVICE);
    startActivityForResult(manager.createScreenCaptureIntent(),CAPTURE_REQUEST);
  }
  @Override protected void onActivityResult(int request,int result,Intent data){
    super.onActivityResult(request,result,data);
    if(request!=CAPTURE_REQUEST)return;
    if(result!=RESULT_OK||data==null){status.setText("Permission denied. Screen sharing is OFF.");return;}
    String token=getPreferences(MODE_PRIVATE).getString("remote_token","");
    Intent service=new Intent(this,RemoteAccessService.class);
    service.putExtra("token",token);service.putExtra("resultCode",result);service.putExtra("projectionData",data);
    if(android.os.Build.VERSION.SDK_INT>=26)startForegroundService(service);else startService(service);
    status.setText("Remote access active. A persistent notification is shown; use it or Stop button to end.");
  }
}