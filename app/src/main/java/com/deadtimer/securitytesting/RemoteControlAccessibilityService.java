package com.deadtimer.securitytesting;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.*;
import android.graphics.Path;
import android.os.*;
import android.view.accessibility.AccessibilityEvent;
import org.json.JSONObject;

public class RemoteControlAccessibilityService extends AccessibilityService {
  private BroadcastReceiver receiver;
  private float lastX=0.5f,lastY=0.5f;
  @Override protected void onServiceConnected(){
    super.onServiceConnected();
    receiver=new BroadcastReceiver(){@Override public void onReceive(Context c,Intent i){handle(i.getStringExtra("payload"));}};
    IntentFilter filter=new IntentFilter(RemoteAccessService.ACTION_INPUT);
    if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,filter,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(receiver,filter);
  }
  private void handle(String raw){
    try{
      JSONObject p=new JSONObject(raw);String type=p.optString("type");
      if("move".equals(type)){
        lastX=(float)Math.max(0,Math.min(1,p.optDouble("x",lastX)));
        lastY=(float)Math.max(0,Math.min(1,p.optDouble("y",lastY)));
      }else if("click".equals(type)){
        float x=lastX*getResources().getDisplayMetrics().widthPixels;
        float y=lastY*getResources().getDisplayMetrics().heightPixels;
        Path path=new Path();path.moveTo(x,y);
        GestureDescription.StrokeDescription stroke=new GestureDescription.StrokeDescription(path,0,90);
        dispatchGesture(new GestureDescription.Builder().addStroke(stroke).build(),null,null);
      }else if("key".equals(type)){
        String key=p.optString("key");
        if("back".equals(key)||"esc".equals(key))performGlobalAction(GLOBAL_ACTION_BACK);
        else if("home".equals(key))performGlobalAction(GLOBAL_ACTION_HOME);
        else if("notifications".equals(key))performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
      }
    }catch(Exception ignored){}
  }
  @Override public void onAccessibilityEvent(AccessibilityEvent event){}
  @Override public void onInterrupt(){}
  @Override public void onDestroy(){if(receiver!=null)unregisterReceiver(receiver);super.onDestroy();}
}