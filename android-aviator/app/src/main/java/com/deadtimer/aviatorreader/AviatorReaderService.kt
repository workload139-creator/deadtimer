package com.deadtimer.aviatorreader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class AviatorReaderService : Service() {
    private var projection: MediaProjection? = null
    private var reader: ImageReader? = null
    private var display: VirtualDisplay? = null
    private var busy = false
    private var lastScanAt = 0L
    private var candidateValue: Double? = null
    private var candidateHits = 0
    private var lastSentValue: Double? = null
    private var lastSentAt = 0L
    private lateinit var handler: Handler
    private lateinit var thread: HandlerThread
    private val worker = Executors.newSingleThreadExecutor()
    private val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private var pairKey = ""

    override fun onCreate() {
        super.onCreate()
        thread = HandlerThread("aviator-screen-ocr").also { it.start() }
        handler = Handler(thread.looper)
        val channel = NotificationChannel("aviator_reader", "Aviator screen reader", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val notification: Notification = NotificationCompat.Builder(this, "aviator_reader")
            .setContentTitle("DeadTimer Aviator Reader is running")
            .setContentText("Screen capture active · Stop from the app")
            .setSmallIcon(android.R.drawable.ic_menu_view).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(71, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        else startForeground(71, notification)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        pairKey = intent?.getStringExtra("pairKey") ?: run { stopSelf(); return START_NOT_STICKY }
        val resultCode = intent.getIntExtra("resultCode", 0)
        @Suppress("DEPRECATION")
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra("projectionData", Intent::class.java)
                            else intent.getParcelableExtra("projectionData")
        if (data == null) { stopSelf(); return START_NOT_STICKY }
        val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        projection = manager.getMediaProjection(resultCode, data)
        projection?.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() { stopSelf() }
        }, handler)
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        (getSystemService(WINDOW_SERVICE) as WindowManager).defaultDisplay.getRealMetrics(metrics)
        val width = metrics.widthPixels
        val height = metrics.heightPixels
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        display = projection?.createVirtualDisplay("DeadTimerAviatorOCR", width, height, metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader?.surface, null, handler)
        reader?.setOnImageAvailableListener({ source ->
            val image = source.acquireLatestImage() ?: return@setOnImageAvailableListener
            if (busy || System.currentTimeMillis() - lastScanAt < 1900) { image.close(); return@setOnImageAvailableListener }
            lastScanAt = System.currentTimeMillis()
            busy = true
            val bitmap = imageToBitmap(image)
            image.close()
            if (bitmap == null) { busy = false; return@setOnImageAvailableListener }
            recognizer.process(InputImage.fromBitmap(bitmap, 0))
                .addOnSuccessListener { result -> inspectText(result.text) }
                .addOnFailureListener { error -> Log.w("AviatorReader", "OCR scan failed: ${error.message}") }
                .addOnCompleteListener { bitmap.recycle(); busy = false }
        }, handler)
        return START_NOT_STICKY
    }

    private fun imageToBitmap(image: Image): Bitmap? {
        return try {
            val plane = image.planes[0]
            val rowPadding = plane.rowStride - plane.pixelStride * image.width
            val full = Bitmap.createBitmap(image.width + rowPadding / plane.pixelStride, image.height, Bitmap.Config.ARGB_8888)
            full.copyPixelsFromBuffer(plane.buffer)
            val cropped = Bitmap.createBitmap(full, 0, 0, image.width, image.height)
            full.recycle()
            cropped
        } catch (e: Exception) { Log.e("AviatorReader", "Frame conversion failed", e); null }
    }

    @Synchronized private fun inspectText(text: String) {
        val normalized = text.replace(',', '.').replace('×', 'x')
        val matches = Regex("""(?i)(?<![a-z0-9])([0-9]{1,5}(?:\.[0-9]{1,2})?)\s*x\b""").findAll(normalized).toList()
        val value = matches.lastOrNull()?.groupValues?.getOrNull(1)?.toDoubleOrNull()
        if (value == null || !value.isFinite() || value < 1.0 || value > 100000.0) {
            candidateValue = null; candidateHits = 0
            return
        }
        if (candidateValue == value) candidateHits++ else { candidateValue = value; candidateHits = 1 }
        if (candidateHits < 2) return
        val now = System.currentTimeMillis()
        if (lastSentValue == value && now - lastSentAt < 15000) return
        lastSentValue = value; lastSentAt = now
        postMultiplier(value, now)
    }

    private fun postMultiplier(value: Double, capturedAt: Long) {
        worker.execute {
            var connection: HttpURLConnection? = null
            try {
                connection = (URL("https://deadtimer.onrender.com/api/aviator/reader/result").openConnection() as HttpURLConnection)
                connection.requestMethod = "POST"
                connection.connectTimeout = 7000; connection.readTimeout = 7000
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("x-aviator-key", pairKey)
                val payload = JSONObject().put("value", value).put("capturedAt", capturedAt).toString()
                connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
                val code = connection.responseCode
                if (code in 200..299) Log.i("AviatorReader", "Multiplier sent: ${value}x")
                else Log.w("AviatorReader", "Server rejected OCR result: HTTP ${code}")
            } catch (e: Exception) {
                Log.w("AviatorReader", "Multiplier sync failed: ${e.message}")
            } finally { connection?.disconnect() }
        }
    }

    override fun onDestroy() {
        reader?.setOnImageAvailableListener(null, null)
        display?.release()
        reader?.close()
        projection?.stop()
        recognizer.close()
        worker.shutdown()
        thread.quitSafely()
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
