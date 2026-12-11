package com.mymusic.player

import android.animation.ValueAnimator
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ContentValues
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Telephony
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.io.File

// Small helpers for the song menu on the home screen:
//  - shareSong: opens the phone's share sheet with the real audio file (sent as a document)
//  - shareFiles: shares the audio file and / or pictures, as documents
//  - saveToDownloads: saves a picture straight into the Download folder
//  - openInChrome: opens a web page in Chrome (used by "Find pictures" for playlist covers)
//  - blurTo: smoothly blurs (or un-blurs) everything behind the menu (Android 12 and newer; older phones just get a dim)
class SongToolsModule(private val rc: ReactApplicationContext) : ReactContextBaseJavaModule(rc) {
  private var current = 0f
  private var animator: ValueAnimator? = null

  override fun getName(): String = "SongTools"

  // The type every shared file goes out with. It is NOT image/* or audio/* on purpose: WhatsApp (and others) treat those
  // as a "photo" or an "audio message" (pictures get shrunk, and anything over 16 MB is refused). A generic type makes
  // them send the file as a DOCUMENT, exactly as if you had attached it with the paper-clip > Document button.
  private val DOC_MIME = "application/octet-stream"

  // A clip that says "this is a plain file" for every address
  private fun docClip(title: String, uris: List<Uri>): ClipData {
    val clip = ClipData(ClipDescription(title, arrayOf(DOC_MIME)), ClipData.Item(uris[0]))
    for (i in 1 until uris.size) {
      clip.addItem(ClipData.Item(uris[i]))
    }
    return clip
  }

  @ReactMethod
  fun shareSong(assetId: String, title: String, promise: Promise) {
    try {
      val id = assetId.toLong()
      val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
      val send = Intent(Intent.ACTION_SEND)
      send.type = DOC_MIME
      send.putExtra(Intent.EXTRA_STREAM, uri)
      send.putExtra(Intent.EXTRA_SUBJECT, title)
      send.clipData = docClip(title, listOf(uri))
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

  // Shares the real audio file (when assetId is not empty) together with pictures (content addresses in extra).
  // pkg: the app to send to straight away; "sms" = the default messages app; empty = the phone's own share list.
  // asDocument: true = everything goes out as plain files (documents). false = pictures only, as pictures (Instagram Stories).
  @ReactMethod
  fun shareFiles(assetId: String, extra: ReadableArray, title: String, pkg: String, asDocument: Boolean, promise: Promise) {
    try {
      val uris = ArrayList<Uri>()
      var hasAudio = false
      var hasOther = false
      if (assetId.isNotEmpty()) {
        uris.add(ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, assetId.toLong()))
        hasAudio = true
      }
      for (i in 0 until extra.size()) {
        val text = extra.getString(i)
        if (text != null && text.isNotEmpty()) {
          uris.add(Uri.parse(text))
          hasOther = true
        }
      }
      if (uris.isEmpty()) {
        promise.reject("E_EMPTY", "Nothing to share")
        return
      }
      // the type used when the files are NOT sent as documents (or when an app refuses the document type)
      val plainMime = if (hasAudio && hasOther) "*/*" else if (hasAudio) "audio/*" else "image/*"

      var target = pkg
      if (target == "sms") {
        val sms: String? = Telephony.Sms.getDefaultSmsPackage(rc.applicationContext)
        target = sms ?: ""
      }
      val act = rc.currentActivity
      val ctx: Context = act ?: rc.applicationContext

      fun makeIntent(doc: Boolean): Intent {
        val send = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
        send.type = if (doc) DOC_MIME else plainMime
        if (uris.size == 1) {
          send.putExtra(Intent.EXTRA_STREAM, uris[0])
        } else {
          send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        }
        send.putExtra(Intent.EXTRA_SUBJECT, title)
        if (doc) {
          send.clipData = docClip(title, uris)
        } else {
          val clip = ClipData.newRawUri(title, uris[0])
          for (i in 1 until uris.size) {
            clip.addItem(ClipData.Item(uris[i]))
          }
          send.clipData = clip
        }
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return send
      }

      fun startShare(send: Intent) {
        val go: Intent
        if (target.isNotEmpty()) {
          send.setPackage(target)
          go = send
        } else {
          go = Intent.createChooser(send, title)
          go.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        if (act == null) {
          go.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(go)
      }

      try {
        startShare(makeIntent(asDocument))
      } catch (e: ActivityNotFoundException) {
        // The app is not installed, OR it does not list the document type. Try once more the old way
        // (as before: the files then go out as the app's normal pictures / audio). If that fails too, it is not installed.
        if (asDocument && target.isNotEmpty()) startShare(makeIntent(false)) else throw e
      }
      promise.resolve(true)
    } catch (e: ActivityNotFoundException) {
      promise.reject("E_NOT_FOUND", "That app is not installed", e)
    } catch (e: Exception) {
      promise.reject("E_SHARE", e.message ?: "Could not share", e)
    }
  }

  // Opens a web address in Chrome. If Chrome is not installed, the phone's normal browser opens it instead.
  @ReactMethod
  fun openInChrome(url: String, promise: Promise) {
    try {
      val page = Intent(Intent.ACTION_VIEW, Uri.parse(url))
      page.addCategory(Intent.CATEGORY_BROWSABLE)
      val act = rc.currentActivity
      val ctx: Context = act ?: rc.applicationContext
      if (act == null) {
        page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        val chrome = Intent(page)
        chrome.setPackage("com.android.chrome")
        ctx.startActivity(chrome)
      } catch (e: ActivityNotFoundException) {
        ctx.startActivity(page)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_OPEN", e.message ?: "Could not open the page", e)
    }
  }

  // Saves a picture (a file:// address inside the app) straight into the Download folder, and gives back an address other
  // apps can read. A file of the same name that this app saved earlier is replaced. Needs Android 10 or newer.
  @ReactMethod
  fun saveToDownloads(srcPath: String, displayName: String, mime: String, promise: Promise) {
    Thread {
      try {
        if (Build.VERSION.SDK_INT < 29) {
          promise.reject("E_OLD", "Saving needs Android 10 or newer.")
          return@Thread
        }
        val resolver = rc.contentResolver
        val src = File(srcPath.removePrefix("file://"))
        if (!src.exists()) {
          promise.reject("E_MISSING", "The file to save was not found")
          return@Thread
        }
        val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val folder = Environment.DIRECTORY_DOWNLOADS // "Download": the folder itself, no sub-folder

        // an earlier copy with the same name from this app? then write over it
        var uri: Uri? = null
        try {
          val oldId: Long = resolver.query(
            collection,
            arrayOf(MediaStore.MediaColumns._ID),
            MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?",
            arrayOf(displayName, "$folder/"),
            null
          )?.use { c -> if (c.moveToFirst()) c.getLong(0) else -1L } ?: -1L
          if (oldId >= 0L) uri = ContentUris.withAppendedId(collection, oldId)
        } catch (t: Throwable) {
          uri = null
        }

        var wrote = false
        val old = uri
        if (old != null) {
          try {
            val out = resolver.openOutputStream(old, "wt")
            if (out != null) {
              out.use { o -> src.inputStream().use { i -> i.copyTo(o) } }
              wrote = true
            }
          } catch (t: Throwable) {
            wrote = false // not ours to overwrite: save a new one below
          }
        }
        if (wrote && old != null) {
          promise.resolve(old.toString())
          return@Thread
        }

        val values = ContentValues()
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime)
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
        values.put(MediaStore.MediaColumns.IS_PENDING, 1)
        val created = resolver.insert(collection, values) ?: throw Exception("could not create the file")
        try {
          val out = resolver.openOutputStream(created) ?: throw Exception("could not open the file")
          out.use { o -> src.inputStream().use { i -> i.copyTo(o) } }
          val done = ContentValues()
          done.put(MediaStore.MediaColumns.IS_PENDING, 0)
          resolver.update(created, done, null, null)
        } catch (t: Throwable) {
          try {
            resolver.delete(created, null, null)
          } catch (t2: Throwable) {
          }
          throw t
        }
        promise.resolve(created.toString())
      } catch (t: Throwable) {
        promise.reject("E_SAVE", t.message ?: "could not save")
      }
    }.start()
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
