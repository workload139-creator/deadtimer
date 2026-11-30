package com.deadtimer.wingoreader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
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
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.regex.Pattern

class ScreenReaderService : Service() {
    private var projection: MediaProjection? = null
    private var reader: ImageReader? = null
    private var display: VirtualDisplay? = null
    private var busy = false
    private var lastPeriod = ""
    private var lastScanAt = 0L
    private lateinit var handler: Handler
    private lateinit var thread: HandlerThread
    private val worker = Executors.newSingleThreadExecutor()
    private val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private var key = ""

    override fun onCreate() {
        super.onCreate()
        thread = HandlerThread("wingo-screen-ocr").also { it.start() }
        handler = Handler(thread.looper)
        val channel = NotificationChannel("wingo_reader", "WinGo screen reader", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val notification: Notification = NotificationCompat.Builder(this, "wingo_reader")
            .setContentTitle("WinGo Reader is running")
            .setContentText("Screen capture active · Stop from the app")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true).build()
        startForeground(44, notification)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        key = intent?.getStringExtra("pairKey") ?: return START_NOT_STICKY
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
        display = projection?.createVirtualDisplay("WinGoOCR", width, height, metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader?.surface, null, handler)
        reader?.setOnImageAvailableListener({ source ->
            val image = source.acquireLatestImage() ?: return@setOnImageAvailableListener
            if (busy || System.currentTimeMillis() - lastScanAt < 1800) { image.close(); return@setOnImageAvailableListener }
            lastScanAt = System.currentTimeMillis()
            if (busy) { image.close(); return@setOnImageAvailableListener }
            busy = true
            val bitmap = imageToBitmap(image)
            image.close()
            if (bitmap == null) { busy = false; return@setOnImageAvailableListener }
            recognizer.process(InputImage.fromBitmap(bitmap, 0))
                .addOnSuccessListener { result ->
                    parseResult(result.text)?.let { sendResult(it) }
                }
                .addOnCompleteListener { bitmap.recycle(); busy = false }
        }, handler)
        return START_NOT_STICKY
    }

    private fun imageToBitmap(image: Image): Bitmap? {
        return try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * image.width
            val full = Bitmap.createBitmap(image.width + rowPadding / pixelStride, image.height, Bitmap.Config.ARGB_8888)
            full.copyPixelsFromBuffer(buffer)
            val cropped = Bitmap.createBitmap(full, 0, 0, image.width, image.height)
            full.recycle()
            cropped
        } catch (_: Exception) { null }
    }

    /* Expected visible history row: period id followed by one result digit.
       We infer standard WinGo colour/size mapping only after finding a clear row. */
    private fun parseResult(text: String): JSONObject? {
        val lines = text.lines()
        val pattern = Pattern.compile("(\\d{8,20})\\D{0,10}([0-9])")
        for (line in lines) {
            val m = pattern.matcher(line)
            if (!m.find()) continue
            val period = m.group(1) ?: continue
            val number = m.group(2)?.toIntOrNull() ?: continue
            if (period == lastPeriod) continue
            val color = when (number) { 0, 5 -> "VIOLET"; 1, 3, 7, 9 -> "GREEN"; else -> "RED" }
            val size = if (number >= 5) "BIG" else "SMALL"
            lastPeriod = period
            return JSONObject().put("period", period).put("number", number)
                .put("color", color).put("size", size).put("capturedAt", System.currentTimeMillis())
        }
        return null
    }

    private fun sendResult(result: JSONObject) {
        worker.execute {
            try {
                val conn = (URL("https://deadtimer.onrender.com/api/wingo/result").openConnection() as HttpURLConnection)
                conn.requestMethod = "POST"
                conn.connectTimeout = 8000; conn.readTimeout = 8000
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("x-wingo-key", key)
                conn.outputStream.use { it.write(result.toString().toByteArray(Charsets.UTF_8)) }
                conn.inputStream.close(); conn.disconnect()
            } catch (_: Exception) { /* Retry when a later screen frame contains the next round. */ }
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
