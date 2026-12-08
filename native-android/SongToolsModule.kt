package com.mymusic.player

import android.animation.ValueAnimator
import android.app.Activity
import android.content.ClipData
import android.content.ContentUris
import android.content.Intent
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.provider.MediaStore
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

// Two small helpers for the song menu on the home screen:
//  - shareSong: opens the phone's share sheet with the real audio file
//  - blurTo: smoothly blurs (or un-blurs) everything behind the menu (Android 12 and newer; older phones just get a dim)
class SongToolsModule(private val rc: ReactApplicationContext) : ReactContextBaseJavaModule(rc) {
  private var current = 0f
  private var animator: ValueAnimator? = null

  override fun getName(): String = "SongTools"

  @ReactMethod
  fun shareSong(assetId: String, title: String, promise: Promise) {
    try {
      val id = assetId.toLong()
      val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
      val send = Intent(Intent.ACTION_SEND)
      send.type = "audio/*"
      send.putExtra(Intent.EXTRA_STREAM, uri)
      send.putExtra(Intent.EXTRA_SUBJECT, title)
      send.clipData = ClipData.newRawUri(title, uri)
      send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      val chooser = Intent.createChooser(send, title)
      chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      val act = rc.currentActivity
      if (act != null) {
        act.startActivity(chooser)
      } else {
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        rc.applicationContext.startActivity(chooser)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_SHARE", e.message ?: "Could not share", e)
    }
  }

  @ReactMethod
  fun blurTo(radius: Double, durationMs: Double) {
    val act = rc.currentActivity ?: return
    val target = radius.toFloat()
    val time = durationMs.toLong()
    act.runOnUiThread {
      try {
        if (Build.VERSION.SDK_INT >= 31) {
          animator?.cancel()
          if (time <= 0L) {
            current = target
            applyBlur(act, target)
          } else {
            val a = ValueAnimator.ofFloat(current, target)
            a.duration = time
            a.addUpdateListener { v ->
              val r = v.animatedValue as Float
              current = r
              applyBlur(act, r)
            }
            a.start()
            animator = a
          }
        }
      } catch (e: Throwable) {
      }
    }
  }

  private fun applyBlur(act: Activity, r: Float) {
    if (Build.VERSION.SDK_INT >= 31) {
      val decor = act.window.decorView
      if (r < 0.5f) {
        decor.setRenderEffect(null)
      } else {
        decor.setRenderEffect(RenderEffect.createBlurEffect(r, r, Shader.TileMode.CLAMP))
      }
    }
  }
}
