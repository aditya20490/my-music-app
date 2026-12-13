package com.mymusic.player

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.nio.ByteOrder
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

// Listens to a song file once and finds WHERE the beats / notes are (used by the Piano Tiles mini game, so every song
// gets its own level). It never plays anything and never changes the file.
//
// analyze(uri) resolves { bpm, durationMs, stride: 5, onsets: [timeMs, strength 0..1, band 0|1|2, pitch, sustainMs, timeMs, ...] }
//   band: 0 = bass / drums, 1 = middle (voice, guitar, piano), 2 = high (hi-hats, bells, s sounds)
//   pitch: the note that is heard right after the hit, as a MIDI number (69 = A4), 0 when no clear note was found
//   sustainMs: how long the sound keeps ringing before it fades to half (used for the long "hold" tiles)
class BeatMapModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  @Volatile
  private var gen = 0

  override fun getName(): String = "BeatMap"

  @ReactMethod
  fun analyze(uri: String, promise: Promise) {
    gen += 1
    val mine = gen
    val worker = Thread(
      Runnable {
        try {
          val r = BeatMapAnalyzer.run(ctx, uri) { mine != gen }
          if (r == null) {
            promise.reject("cancelled", "cancelled")
          } else {
            val map = Arguments.createMap()
            map.putDouble("bpm", r.bpm)
            map.putDouble("durationMs", r.durationMs)
            map.putInt("stride", 5)
            val arr = Arguments.createArray()
            for (v in r.onsets) arr.pushDouble(v)
            map.putArray("onsets", arr)
            promise.resolve(map)
          }
        } catch (t: Throwable) {
          promise.reject("failed", t.message ?: "failed")
        }
      }
    )
    worker.priority = Thread.MIN_PRIORITY + 1
    worker.start()
  }

  @ReactMethod
  fun cancel() {
    gen += 1
  }
}

class BeatResult(val bpm: Double, val durationMs: Double, val onsets: DoubleArray)

object BeatMapAnalyzer {
  // Finds the pitch (MIDI number) of the sound in x[s until s + w], 0.0 when it is noise / many notes at once.
  // Method: "how well does the sound repeat itself after `lag` samples" (YIN), lags for 90 Hz .. 1000 Hz.
  private fun estimatePitch(x: FloatArray, s: Int, w: Int, lagMin: Int, lagMax: Int, sr: Double): Double {
    val d = DoubleArray(lagMax + 1)
    for (lag in 1..lagMax) {
      var sum = 0.0
      for (i in 0 until w) {
        val diff = (x[s + i] - x[s + i + lag]).toDouble()
        sum += diff * diff
      }
      d[lag] = sum
    }
    val dn = DoubleArray(lagMax + 1)
    dn[0] = 1.0
    var run = 0.0
    for (lag in 1..lagMax) {
      run += d[lag]
      dn[lag] = if (run > 0.0) d[lag] * lag / run else 1.0
    }
    var best = -1
    var lag = lagMin
    while (lag <= lagMax) {
      if (dn[lag] < 0.2) {
        while (lag + 1 <= lagMax && dn[lag + 1] < dn[lag]) lag += 1
        best = lag
        break
      }
      lag += 1
    }
    if (best < 0) {
      var mn = 1.0e9
      var mi = -1
      for (l in lagMin..lagMax) {
        if (dn[l] < mn) {
          mn = dn[l]
          mi = l
        }
      }
      if (mi > 0 && mn < 0.35) best = mi
    }
    if (best < 0) return 0.0
    val f = sr / best
    return 69.0 + 12.0 * ln(f / 440.0) / ln(2.0)
  }

  // returns null when cancelled
  fun run(ctx: ReactApplicationContext, uri: String, cancelled: () -> Boolean): BeatResult? {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      extractor.setDataSource(ctx, Uri.parse(uri), null)
      var idx = -1
      var fmt: MediaFormat? = null
      for (i in 0 until extractor.trackCount) {
        val f = extractor.getTrackFormat(i)
        if ((f.getString(MediaFormat.KEY_MIME) ?: "").startsWith("audio/")) {
          idx = i
          fmt = f
          break
        }
      }
      if (idx < 0 || fmt == null) throw RuntimeException("no audio track")
      extractor.selectTrack(idx)
      val c = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
      codec = c
      c.configure(fmt, null, null, 0)
      c.start()

      var sr = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
      var ch = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
      if (ch < 1) ch = 1

      // one "frame" of the analysis = about 12.5 ms
      val hop = max(64, sr / 80)
      val hopMs = hop * 1000.0 / sr
      var a1 = 1.0f - exp(-2.0 * Math.PI * 180.0 / sr).toFloat() // low-pass at ~180 Hz
      var a2 = 1.0f - exp(-2.0 * Math.PI * 2500.0 / sr).toFloat() // low-pass at ~2.5 kHz
      var lp1 = 0f
      var lp2 = 0f
      var eL = 0.0
      var eM = 0.0
      var eH = 0.0
      var cnt = 0
      val lowE = ArrayList<Float>()
      val midE = ArrayList<Float>()
      val highE = ArrayList<Float>()
      var totalSamples = 0L
      // a copy of the song at a quarter of the sample rate, used to find the pitch of each hit
      var dec = FloatArray(1 shl 20)
      var decN = 0
      var dSum = 0f
      var dCnt = 0

      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false
      while (!outputDone) {
        if (cancelled()) return null
        if (!inputDone) {
          val ib = c.dequeueInputBuffer(5000)
          if (ib >= 0) {
            val buf = c.getInputBuffer(ib)!!
            val n = extractor.readSampleData(buf, 0)
            if (n < 0) {
              c.queueInputBuffer(ib, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              c.queueInputBuffer(ib, 0, n, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val ob = c.dequeueOutputBuffer(info, 5000)
        if (ob == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          val nf = c.outputFormat
          if (nf.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) ch = max(1, nf.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
          if (nf.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
            val nsr = nf.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            if (nsr > 0 && nsr != sr) {
              sr = nsr
              a1 = 1.0f - exp(-2.0 * Math.PI * 180.0 / sr).toFloat()
              a2 = 1.0f - exp(-2.0 * Math.PI * 2500.0 / sr).toFloat()
            }
          }
        } else if (ob >= 0) {
          if (info.size > 0) {
            val bb = c.getOutputBuffer(ob)!!
            bb.position(info.offset)
            bb.limit(info.offset + info.size)
            val sb = bb.order(ByteOrder.nativeOrder()).asShortBuffer()
            val total = sb.remaining()
            val frames = total / ch
            var p = 0
            for (f in 0 until frames) {
              var m = 0f
              for (k in 0 until ch) {
                m += sb.get(p + k) / 32768f
              }
              p += ch
              m /= ch
              dSum += m
              dCnt += 1
              if (dCnt == 4) {
                if (decN < 8000000) {
                  if (decN == dec.size) dec = dec.copyOf(dec.size * 2)
                  dec[decN] = dSum / 4f
                  decN += 1
                }
                dSum = 0f
                dCnt = 0
              }
              lp1 += a1 * (m - lp1)
              lp2 += a2 * (m - lp2)
              val low = lp1
              val mid = lp2 - lp1
              val high = m - lp2
              eL += (low * low).toDouble()
              eM += (mid * mid).toDouble()
              eH += (high * high).toDouble()
              cnt += 1
              if (cnt >= hop) {
                lowE.add(sqrt(eL / cnt).toFloat())
                midE.add(sqrt(eM / cnt).toFloat())
                highE.add(sqrt(eH / cnt).toFloat())
                eL = 0.0
                eM = 0.0
                eH = 0.0
                cnt = 0
              }
            }
            totalSamples += frames
          }
          c.releaseOutputBuffer(ob, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
        }
      }

      val n = lowE.size
      if (n < 40) throw RuntimeException("song too short")
      val durMs = totalSamples * 1000.0 / sr

      // loudness in a log scale (the ear hears it that way), then "how much louder than a moment ago" in each band
      val lg = Array(3) { FloatArray(n) }
      for (i in 0 until n) {
        lg[0][i] = ln(1.0 + 120.0 * lowE[i]).toFloat()
        lg[1][i] = ln(1.0 + 160.0 * midE[i]).toFloat()
        lg[2][i] = ln(1.0 + 220.0 * highE[i]).toFloat()
      }
      val weight = floatArrayOf(1.25f, 1.0f, 0.8f)
      val flux = Array(3) { FloatArray(n) }
      val raw = FloatArray(n)
      for (i in 1 until n) {
        var sum = 0f
        for (b in 0 until 3) {
          val prev = if (i >= 2) max(lg[b][i - 1], lg[b][i - 2]) else lg[b][i - 1]
          val d = max(0f, lg[b][i] - prev) * weight[b]
          flux[b][i] = d
          sum += d
        }
        raw[i] = sum
      }
      // a little smoothing
      val fl = FloatArray(n)
      for (i in 0 until n) {
        val l = if (i > 0) raw[i - 1] else raw[i]
        val r = if (i < n - 1) raw[i + 1] else raw[i]
        fl[i] = 0.25f * l + 0.5f * raw[i] + 0.25f * r
      }

      // 95th percentile of the movement: used as "a strong hit"
      val sorted = fl.copyOf()
      java.util.Arrays.sort(sorted)
      val p95 = max(0.0001f, sorted[min(n - 1, (n * 0.95f).toInt())])

      // pick peaks: bigger than all neighbours (+/- 6 frames) and clearly above the average of the last second
      val peaks = ArrayList<Double>()
      val strengths = ArrayList<Double>()
      val bands = ArrayList<Double>()
      val peakFrames = ArrayList<Int>()
      val win = 6
      val avgWin = 40
      var i = 2
      while (i < n - 2) {
        val v = fl[i]
        if (v > 0.06f * p95) {
          var isMax = true
          val lo = max(0, i - win)
          val hi = min(n - 1, i + win)
          for (j in lo..hi) {
            if (fl[j] > v || (fl[j] == v && j < i)) {
              isMax = false
              break
            }
          }
          if (isMax) {
            val a = max(0, i - avgWin)
            val z = min(n - 1, i + avgWin)
            var s = 0.0
            for (j in a..z) s += fl[j]
            val mean = s / (z - a + 1)
            if (v > mean * 1.35 + 0.05 * p95) {
              // which band moved the most here
              var best = 0
              var bestV = -1f
              for (b in 0 until 3) {
                val x = flux[b][i] + 0.5f * (if (i > 0) flux[b][i - 1] else 0f) + 0.5f * (if (i < n - 1) flux[b][i + 1] else 0f)
                if (x > bestV) {
                  bestV = x
                  best = b
                }
              }
              peaks.add(i * hopMs)
              strengths.add(min(1.0, (v / p95).toDouble()))
              bands.add(best.toDouble())
              peakFrames.add(i)
            }
          }
        }
        i += 1
      }

      // tempo: which spacing (50 - 200 beats per minute) repeats the most in the movement curve
      var bpm = 0.0
      val minLag = max(2, (60000.0 / 200.0 / hopMs).toInt())
      val maxLag = min(n / 3, (60000.0 / 50.0 / hopMs).toInt())
      if (maxLag > minLag + 2) {
        var bestScore = 0.0
        var bestLag = 0
        for (lag in minLag..maxLag) {
          var s = 0.0
          var k = lag
          while (k < n) {
            s += (fl[k] * fl[k - lag]).toDouble()
            k += 1
          }
          s /= (n - lag).toDouble()
          // slightly prefer the usual 80 - 160 range
          val bpmHere = 60000.0 / (lag * hopMs)
          if (bpmHere < 75.0 || bpmHere > 165.0) s *= 0.85
          if (s > bestScore) {
            bestScore = s
            bestLag = lag
          }
        }
        if (bestLag > 0) bpm = 60000.0 / (bestLag * hopMs)
      }

      // pitch of every hit (the note that follows it) and how long it keeps ringing
      val srD = sr / 4.0
      val w = 1024
      val lagMin = max(2, (srD / 1000.0).toInt())
      val lagMax = min(w / 2 - 1, (srD / 90.0).toInt())
      val maxHoldFrames = (4000.0 / hopMs).toInt()
      val rms = FloatArray(n)
      for (k in 0 until n) rms[k] = sqrt(lowE[k] * lowE[k] + midE[k] * midE[k] + highE[k] * highE[k])

      val out = DoubleArray(peaks.size * 5)
      for (q in 0 until peaks.size) {
        if (cancelled()) return null
        val fi = peakFrames[q]
        var pitch = 0.0
        val startS = ((peaks[q] + 20.0) * srD / 1000.0).toInt()
        if (startS >= 0 && lagMax > lagMin + 2 && startS + w + lagMax + 1 < decN) {
          pitch = estimatePitch(dec, startS, w, lagMin, lagMax, srD)
        }
        // sustain: until the sound falls to half of its level, or the next hit of the same band
        var ref = 0f
        for (j in fi..min(n - 1, fi + 4)) ref = max(ref, rms[j])
        var stop = min(n - 1, fi + maxHoldFrames)
        for (q2 in q + 1 until peaks.size) {
          if (bands[q2] == bands[q]) {
            stop = min(stop, peakFrames[q2] - 1)
            break
          }
          if (peakFrames[q2] > fi + maxHoldFrames) break
        }
        var end = min(stop, fi + 4)
        while (end < stop && rms[end] > 0.5f * ref) end += 1
        out[q * 5] = peaks[q]
        out[q * 5 + 1] = strengths[q]
        out[q * 5 + 2] = bands[q]
        out[q * 5 + 3] = pitch
        out[q * 5 + 4] = max(0.0, (end - fi) * hopMs)
      }
      return BeatResult(bpm, durMs, out)
    } finally {
      try {
        codec?.stop()
      } catch (e: Throwable) {
      }
      try {
        codec?.release()
      } catch (e: Throwable) {
      }
      try {
        extractor.release()
      } catch (e: Throwable) {
      }
    }
  }
}
