package com.deadtimer.wingoreader

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Spinner
import android.widget.ArrayAdapter
import android.view.ViewGroup
import android.graphics.Color

class MainActivity : Activity() {
    private lateinit var keyInput: EditText
    private val requestCapture = 501
    private lateinit var timerChoice: Spinner
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("reader", Context.MODE_PRIVATE)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 36, 28, 24)
            setBackgroundColor(Color.rgb(8, 13, 24))
        }
        fun label(text: String, size: Float = 16f) = TextView(this).apply {
            this.text = text; textSize = size; setTextColor(Color.WHITE)
            setPadding(0, 12, 0, 12)
        }
        layout.addView(label("DEADTIMER · WINGO AUTO READER", 21f))
        layout.addView(label("1) Panel se Pairing Key copy karein.\n2) Key yahan paste karein.\n3) Start dabakar screen-share permission allow karein.\n4) DhaniWin WinGo 30S screen khuli rakhein aur countdown clearly visible rakhein.", 15f))
        timerChoice = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, listOf("30S", "1M", "3M", "5M"))
            val savedTimer = prefs.getString("timer_interval", "30S") ?: "30S"
            setSelection(listOf("30S", "1M", "3M", "5M").indexOf(savedTimer).coerceAtLeast(0))
        }
        layout.addView(label("WinGo timer interval"))
        layout.addView(timerChoice)
        keyInput = EditText(this).apply {
            hint = "32-character pairing key"
            setSingleLine(true)
            setTextColor(Color.WHITE)
            setHintTextColor(Color.LTGRAY)
            setText(prefs.getString("pair_key", ""))
        }
        layout.addView(keyInput, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val start = Button(this).apply {
            text = "START SCREEN READER"
            setOnClickListener {
                val key = keyInput.text.toString().trim()
                if (!key.matches(Regex("[a-fA-F0-9]{32}"))) {
                    keyInput.error = "Panel ka 32-character key paste karein"
                    return@setOnClickListener
                }
                val selectedTimer = timerChoice.selectedItem?.toString() ?: "30S"
                prefs.edit().putString("pair_key", key.lowercase()).putString("timer_interval", selectedTimer).apply()
                val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                startActivityForResult(manager.createScreenCaptureIntent(), requestCapture)
            }
        }
        layout.addView(start)
        layout.addView(Button(this).apply {
            text = "STOP READER"
            setOnClickListener { stopService(Intent(this@MainActivity, ScreenReaderService::class.java)) }
        })
        layout.addView(label("Privacy: aapki screen-capture permission ke baad low-resolution live preview aur parsed values pairing key se temporary server memory mein bheje jaate hain. Preview 8 seconds mein expire hota hai; private notifications hide karke share karein. Reader notification se chalta hai.\n\nNote: OCR sirf clearly readable result rows ko accept karega. Galat/adhura text ko ignore karega.", 13f))
        setContentView(layout)
    }

    @Deprecated("Deprecated in Android API; retained for broad Android compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == requestCapture && resultCode == Activity.RESULT_OK && data != null) {
            val key = getSharedPreferences("reader", Context.MODE_PRIVATE).getString("pair_key", "") ?: return
            val service = Intent(this, ScreenReaderService::class.java).apply {
                putExtra("resultCode", resultCode)
                putExtra("projectionData", data)
                putExtra("pairKey", key)
                putExtra("timerInterval", prefs.getString("timer_interval", "30S") ?: "30S")
            }
            startForegroundService(service)
        }
    }
}
