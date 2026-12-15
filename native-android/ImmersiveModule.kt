package com.mymusic.player

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.lang.reflect.Proxy

// Hides / shows the phone's status bar and navigation bar (full screen, like Magic Tiles) for the window that a view lives in.
// The player is a pop-up window (a React Native Modal), which has its own system bars, so the normal StatusBar component and
// Activity-level calls can not reach it. This module takes any view inside that window (by its React tag), goes to the window's
// root and changes the bars there. Swiping in from the edge shows the bars for a moment (they hide again by themselves).
// Everything that touches React Native internals is done by name at run time, so a change in those internals can not break the
// build: if the view can not be found, the call just answers false and nothing changes.
class ImmersiveModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName(): String = "ImmersiveMode"

  private var savedUi: Int? = null
  private var savedCutout: Int? = null
  private var immOn = false // full screen is on (the Piano Tiles game)
  private var landOn = false // the player is sideways (it may use the camera-hole area too)

  @ReactMethod
  fun setImmersive(tag: Int, enabled: Boolean, promise: Promise) {
    Handler(Looper.getMainLooper()).post {
      try {
        findView(tag) { view ->
          try {
            promise.resolve(if (view == null) false else change(view, enabled))
          } catch (e: Throwable) {
            promise.resolve(false)
          }
        }
      } catch (e: Throwable) {
        promise.resolve(false)
      }
    }
  }

  // The app stays upright everywhere, except in the player. unlocked = true lets the phone rotate the screen (still obeying the
  // phone's own auto-rotate switch), false puts it back to upright. 13 = FULL_USER, 1 = PORTRAIT.
  @ReactMethod
  fun setRotation(unlocked: Boolean, promise: Promise) {
    try {
      val act = ctx.currentActivity
      if (act == null) {
        promise.resolve(false)
        return
      }
      act.runOnUiThread {
        try {
          act.requestedOrientation = if (unlocked) 13 else 1
          promise.resolve(true)
        } catch (e: Throwable) {
          promise.resolve(false)
        }
      }
    } catch (e: Throwable) {
      promise.resolve(false)
    }
  }

  @SuppressLint("NewApi")
  @Suppress("DEPRECATION")
  private fun change(view: View, on: Boolean): Boolean {
    val root = view.rootView ?: return false
    immOn = on
    if (Build.VERSION.SDK_INT >= 28) cutout(root)
    if (Build.VERSION.SDK_INT >= 30) {
      val c = root.windowInsetsController ?: return false
      if (on) {
        c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsets.Type.systemBars())
      } else {
        c.show(WindowInsets.Type.systemBars())
      }
    } else {
      if (on) {
        if (savedUi == null) savedUi = root.systemUiVisibility
        root.systemUiVisibility =
          View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_FULLSCREEN or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
      } else {
        val prev = savedUi
        if (prev != null) root.systemUiVisibility = prev
        savedUi = null
      }
    }
    return true
  }

  // With a camera hole / notch, a window that hides the status bar (or that is turned sideways) is kept out of the notch area
  // (a black band) unless it says that it may use it.
  @SuppressLint("NewApi")
  private fun cutout(root: View) {
    try {
      val lp = root.layoutParams as? WindowManager.LayoutParams ?: return
      val current = lp.layoutInDisplayCutoutMode
      val want: Int
      if (immOn || landOn) {
        if (savedCutout == null) savedCutout = current
        want = if (Build.VERSION.SDK_INT >= 30) 3 else 1 // ALWAYS on Android 11+, SHORT_EDGES before
      } else {
        want = savedCutout ?: current
        savedCutout = null
      }
      if (want != current) {
        lp.layoutInDisplayCutoutMode = want
        val wm = root.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        wm.updateViewLayout(root, lp)
      }
    } catch (e: Throwable) {
      // the bars still hide, only the notch area may stay black
    }
  }

  // Sideways player: let the window use the camera-hole area, so the big cover goes edge to edge.
  @ReactMethod
  fun setCutout(tag: Int, enabled: Boolean, promise: Promise) {
    Handler(Looper.getMainLooper()).post {
      try {
        findView(tag) { view ->
          try {
            val root = view?.rootView
            if (root == null) {
              promise.resolve(false)
            } else {
              landOn = enabled
              if (Build.VERSION.SDK_INT >= 28) cutout(root)
              promise.resolve(true)
            }
          } catch (e: Throwable) {
            promise.resolve(false)
          }
        }
      } catch (e: Throwable) {
        promise.resolve(false)
      }
    }
  }

  private fun callMethod(target: Any, name: String, vararg args: Any?): Any? {
    val m = target.javaClass.methods.firstOrNull { it.name == name && it.parameterTypes.size == args.size } ?: return null
    return m.invoke(target, *args)
  }

  // Finds the Android view of a React tag. Three ways, the first one that works wins.
  private fun findView(tag: Int, done: (View?) -> Unit) {
    val uiModule: Any? = try {
      val cls = Class.forName("com.facebook.react.uimanager.UIManagerModule")
      ctx.getNativeModule(cls as Class<NativeModule>)
    } catch (e: Throwable) {
      null
    }

    // 1. the UI manager can hand the view over directly
    if (uiModule != null) {
      try {
        val v = callMethod(uiModule, "resolveView", tag) as? View
        if (v != null) {
          done(v)
          return
        }
      } catch (e: Throwable) {
        // try the next way
      }
    }

    // 2. the same thing from inside a UI block (the classic way)
    if (uiModule != null) {
      try {
        val blockCls = Class.forName("com.facebook.react.uimanager.UIBlock")
        val block = Proxy.newProxyInstance(blockCls.classLoader, arrayOf(blockCls)) { proxy, method, args ->
          when (method.name) {
            "execute" -> {
              var v: View? = null
              try {
                v = callMethod(args[0], "resolveView", tag) as? View
              } catch (e: Throwable) {
                v = null
              }
              done(v)
              null
            }
            "hashCode" -> System.identityHashCode(proxy)
            "equals" -> proxy === args[0]
            "toString" -> "ImmersiveUIBlock"
            else -> null
          }
        }
        callMethod(uiModule, "addUIBlock", block)
        return
      } catch (e: Throwable) {
        // try the next way
      }
    }

    // 3. the helper used by the new architecture
    try {
      val helper = Class.forName("com.facebook.react.uimanager.UIManagerHelper")
      val inst = try {
        helper.getField("INSTANCE").get(null)
      } catch (e: Throwable) {
        null
      }
      val getter = helper.methods.firstOrNull { it.name == "getUIManagerForReactTag" && it.parameterTypes.size == 2 }
      val ui = getter?.invoke(inst, ctx, tag)
      val v = if (ui != null) callMethod(ui, "resolveView", tag) as? View else null
      done(v)
    } catch (e: Throwable) {
      done(null)
    }
  }
}
