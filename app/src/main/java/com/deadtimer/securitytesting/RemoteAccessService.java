package com.deadtimer.securitytesting;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.*;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.os.*;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.*;
import io.socket.client.IO;
import io.socket.client.Socket;
import java.io.ByteArrayOutputStream;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;

public class RemoteAccessService extends Service {
  static final String ACTION_INPUT="com.deadtimer.securitytesting.REMOTE_INPUT";
  private MediaProjection projection; private VirtualDisplay display; private ImageReader reader; private HandlerThread worker; private Handler handler; private Socket socket;
  private String token; private boolean stopping=false; private long lastFrame=0;
  @Override public int onStartCommand(Intent intent,int flags,int id){
    if(intent!=null && "STOP".equals(intent.getAction())){stopRemote();return START_NOT_STICKY;}
    if(intent==null)return START_NOT_STICKY;
    token=intent.getStringExtra("token");
    if(token==null||!token.matches("[a-f0-9]{48}")||!intent.hasExtra("projectionData")){stopSelf();return START_NOT_STICKY;}
    createNotification();
    try{
      Intent data;
      if(Build.VERSION.SDK_INT>=33)data=intent.getParcelableExtra("projectionData",Intent.class);else data=(Intent)intent.getParcelableExtra("projectionData");
      MediaProjectionManager manager=(MediaProjectionManager)getSystemService(MEDIA_PROJECTION_SERVICE);
      projection=manager.getMediaProjection(intent.getIntExtra("resultCode",-1),data);
      if(projection==null)throw new IllegalStateException("Screen capture permission unavailable");
      projection.registerCallback(new MediaProjection.Callback(){@Override public void onStop(){stopRemote();}},new Handler(getMainLooper()));
      connectSocket(); startCapture();
    }catch(Exception e){stopRemote();}
    return START_NOT_STICKY;
  }
  private void createNotification(){
    String channel="deadtimer_remote";
    if(Build.VERSION.SDK_INT>=26){NotificationChannel c=new NotificationChannel(channel,"DeadTimer Remote Access",NotificationManager.IMPORTANCE_LOW);getSystemService(NotificationManager.class).createNotificationChannel(c);}
    Intent stop=new Intent(this,RemoteAccessService.class).setAction("STOP");
    PendingIntent pi=PendingIntent.getService(this,9402,stop,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,channel):new Notification.Builder(this);
    Notification n=b.setSmallIcon(android.R.drawable.ic_menu_view).setContentTitle("DeadTimer Remote Access ACTIVE").setContentText("Your screen is shared. Tap Stop to end immediately.").setOngoing(true).addAction(android.R.drawable.ic_media_pause,"Stop",pi).build();
    if(Build.VERSION.SDK_INT>=29)startForeground(9402,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);else startForeground(9402,n);
  }
  private void connectSocket()throws URISyntaxException{
    socket=IO.socket("https://deadtimer.onrender.com");
    socket.on(Socket.EVENT_CONNECT,args->{try{org.json.JSONObject join=new org.json.JSONObject();join.put("token",token);socket.emit("remote:device:join",join);}catch(org.json.JSONException ignored){}});
    socket.on("remote:input",args->{if(args.length>0&&args[0] instanceof org.json.JSONObject){Intent i=new Intent(ACTION_INPUT);i.setPackage(getPackageName());i.putExtra("payload",args[0].toString());sendBroadcast(i);}});
    socket.on("remote:status",args->{if(args.length>0&&args[0] instanceof org.json.JSONObject){String s=((org.json.JSONObject)args[0]).optString("status");if("stopped".equals(s)||"revoked".equals(s))stopRemote();}});
    socket.connect();
  }
  private void startCapture(){
    DisplayMetrics dm=getResources().getDisplayMetrics();int w=dm.widthPixels,h=dm.heightPixels;
    float scale=Math.min(1f,900f/Math.max(w,h));w=Math.max(2,((int)(w*scale))&~1);h=Math.max(2,((int)(h*scale))&~1);
    worker=new HandlerThread("DeadTimerRemoteCapture");worker.start();handler=new Handler(worker.getLooper());
    reader=ImageReader.newInstance(w,h,PixelFormat.RGBA_8888,2);
    final int frameWidth=w, frameHeight=h;
    reader.setOnImageAvailableListener(r->captureFrame(r,frameWidth,frameHeight),handler);
    display=projection.createVirtualDisplay("DeadTimer Remote Access",w,h,dm.densityDpi,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,reader.getSurface(),null,handler);
  }
  private void captureFrame(ImageReader r,int w,int h){
    Image image=null;Bitmap padded=null,frame=null;
    try{
      image=r.acquireLatestImage();if(image==null||socket==null||!socket.connected())return;
      long now=System.currentTimeMillis();if(now-lastFrame<400)return;lastFrame=now;
      Image.Plane p=image.getPlanes()[0];ByteBuffer buffer=p.getBuffer();int stride=p.getRowStride(),pixel=p.getPixelStride();
      padded=Bitmap.createBitmap(w+(stride-pixel*w)/pixel,h,Bitmap.Config.ARGB_8888);buffer.rewind();padded.copyPixelsFromBuffer(buffer);
      frame=Bitmap.createBitmap(padded,0,0,w,h);ByteArrayOutputStream out=new ByteArrayOutputStream();frame.compress(Bitmap.CompressFormat.JPEG,48,out);
      socket.emit("remote:frame","data:image/jpeg;base64,"+Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP));
    }catch(Exception ignored){}finally{if(frame!=null)frame.recycle();if(padded!=null)padded.recycle();if(image!=null)image.close();}
  }
  private void stopRemote(){
    if(stopping)return;stopping=true;
    try{if(socket!=null){socket.emit("remote:device:stop");socket.disconnect();socket.close();}}catch(Exception ignored){}
    if(display!=null)display.release();if(reader!=null)reader.close();if(projection!=null)projection.stop();
    if(worker!=null)worker.quitSafely();stopForeground(true);stopSelf();
  }
  @Override public void onDestroy(){stopRemote();super.onDestroy();}
  @Override public IBinder onBind(Intent i){return null;}
}