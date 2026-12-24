package com.bentavoice.app

import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import app.tauri.TauriActivity

class MainActivity : TauriActivity() {

    private lateinit var audioManager: AudioManager
    private val audioGuardHandler = Handler(Looper.getMainLooper())
    private var isVoiceCallActive = false
    private var modeChangedListener: AudioManager.OnModeChangedListener? = null
    private var bridgeAttached = false

    private val enforceA2dpRunnable = object : Runnable {
        override fun run() {
            if (isVoiceCallActive) {
                enforceGamingBluetoothAudio()
                audioGuardHandler.postDelayed(this, 2000L)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        volumeControlStream = AudioManager.STREAM_MUSIC

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            modeChangedListener = AudioManager.OnModeChangedListener { mode ->
                if (isVoiceCallActive && mode != AudioManager.MODE_NORMAL) {
                    enforceGamingBluetoothAudio()
                }
            }
            audioManager.addOnModeChangedListener(mainExecutor, modeChangedListener!!)
        }
    }

    override fun onStart() {
        super.onStart()
        tryAttachBridge()
    }

    override fun onResume() {
        super.onResume()
        tryAttachBridge()
        if (isVoiceCallActive) {
            enforceGamingBluetoothAudio()
        }
    }

    private fun tryAttachBridge() {
        if (bridgeAttached) return
        val webView = findWebView(window.decorView) ?: return
        webView.settings.javaScriptEnabled = true
        webView.addJavascriptInterface(PartyVoiceAudioInterface(), "PartyVoiceAudio")
        bridgeAttached = true
    }

    private fun findWebView(view: android.view.View): WebView? {
        if (view is WebView) return view
        if (view is android.view.ViewGroup) {
            for (i in 0 until view.childCount) {
                val found = findWebView(view.getChildAt(i))
                if (found != null) return found
            }
        }
        return null
    }

    inner class PartyVoiceAudioInterface {
        @JavascriptInterface
        fun startGamingVoiceMode() {
            runOnUiThread { this@MainActivity.startGamingVoiceMode() }
        }

        @JavascriptInterface
        fun stopGamingVoiceMode() {
            runOnUiThread { this@MainActivity.stopGamingVoiceMode() }
        }
    }

    fun startGamingVoiceMode() {
        isVoiceCallActive = true
        enforceGamingBluetoothAudio()
        audioGuardHandler.removeCallbacks(enforceA2dpRunnable)
        audioGuardHandler.post(enforceA2dpRunnable)
    }

    fun stopGamingVoiceMode() {
        isVoiceCallActive = false
        audioGuardHandler.removeCallbacks(enforceA2dpRunnable)
    }

    private fun enforceGamingBluetoothAudio() {
        try {
            if (audioManager.mode != AudioManager.MODE_NORMAL) {
                audioManager.mode = AudioManager.MODE_NORMAL
            }
            audioManager.isSpeakerphoneOn = false
            audioManager.isBluetoothScoOn = false
            audioManager.stopBluetoothSco()

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    override fun onDestroy() {
        stopGamingVoiceMode()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            modeChangedListener?.let { audioManager.removeOnModeChangedListener(it) }
        }
        bridgeAttached = false
        super.onDestroy()
    }
}