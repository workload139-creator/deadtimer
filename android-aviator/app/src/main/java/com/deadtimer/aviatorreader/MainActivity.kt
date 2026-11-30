package com.deadtimer.aviatorreader

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private val requestCapture = 701
    private lateinit var keyInput: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("aviator_reader", Context.MODE_PRIVATE)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 36, 28, 24)
            setBackgroundColor(Color.rgb(8, 13, 24))
        }
        fun label(value: String, size: Float = 16f) = TextView(this).apply {
            text = value; textSize = size; setTextColor(Color.WHITE); setPadding(0, 12, 0, 12)
        }
        layout.addView(label("DEADTIMER · AVIATOR READER", 22f))
        layout.addView(label("1) DeadTimer Aviator page kholo.\n2) Android Live Reader mein GENERATE PAIRING KEY dabao.\n3) Key yahan paste karo.\n4) START dabao aur Android ka screen-capture prompt allow karo.\n5) DhaniWin game screen par wapas jao. Reader visible screen ke multipliers ko locally scan karega.", 15f))
        keyInput = EditText(this).apply {
            hint = "32-character pairing key"
            setSingleLine(true); setTextColor(Color.WHITE); setHintTextColor(Color.LTGRAY)
            setText(prefs.getString("pair_key", ""))
        }
        layout.addView(keyInput, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        layout.addView(Button(this).apply {
            text = "START SCREEN READER"
            setOnClickListener {
                val key = keyInput.text.toString().trim().lowercase()
                if (!key.matches(Regex("[a-f0-9]{32}"))) {
                    keyInput.error = "Aviator page ka 32-character key paste karein"; return@setOnClickListener
                }
                prefs.edit().putString("pair_key", key).apply()
                val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                startActivityForResult(manager.createScreenCaptureIntent(), requestCapture)
            }
        })
        layout.addView(Button(this).apply {
            text = "STOP READER"
            setOnClickListener { stopService(Intent(this@MainActivity, AviatorReaderService::class.java)) }
        })
        layout.addView(label("Privacy: OCR phone par locally hota hai. App screenshots/video upload nahi karta; sirf detected multiplier aur timestamp DeadTimer ko bhejta hai. Android ka ongoing notification capture active hone par dikhega. Stop Reader dabakar capture band karein. OCR galat value read kar sakta hai; Aviator history mein verify karein.", 13f))
        setContentView(layout)
    }

    @Deprecated("Retained for broad Android compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == requestCapture && resultCode == Activity.RESULT_OK && data != null) {
            val key = getSharedPreferences("aviator_reader", Context.MODE_PRIVATE).getString("pair_key", "") ?: return
            val service = Intent(this, AviatorReaderService::class.java).apply {
                putExtra("resultCode", resultCode)
                putExtra("projectionData", data)
                putExtra("pairKey", key)
            }
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
        }
    }
}
