package com.where_is_my_bus_mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule

class GpsLocationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var locationManager: LocationManager? = null
  private var activeListener: LocationListener? = null
  private var lastGpsFixMs: Long = 0L

  override fun getName(): String = "GpsLocationModule"

  private fun emitLocation(location: Location) {
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap().apply {
      putDouble("latitude", location.latitude)
      putDouble("longitude", location.longitude)
      putDouble("accuracy", if (location.hasAccuracy()) location.accuracy.toDouble() else 15.0)
      putDouble("speedKmh", if (location.hasSpeed()) location.speed * 3.6 else 0.0)
      putDouble("heading", if (location.hasBearing()) location.bearing.toDouble() else 0.0)
      putDouble("timestamp", location.time.toDouble())
      putString("provider", location.provider ?: "native")
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("GpsLocationUpdate", map)
  }

  private fun emitError(message: String) {
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap().apply {
      putString("message", message)
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("GpsLocationError", map)
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun startWatching(promise: Promise) {
    val fineGranted = ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.ACCESS_FINE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED
    val coarseGranted = ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.ACCESS_COARSE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED

    if (!fineGranted && !coarseGranted) {
      emitError("Location permission not granted.")
      promise.reject("PERMISSION_DENIED", "Location permission not granted.")
      return
    }

    UiThreadUtil.runOnUiThread {
      try {
        val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        locationManager = lm

        val gpsEnabled = runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)
        val netEnabled = runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)

        if (!gpsEnabled && !netEnabled) {
          emitError("Phone Location/GPS is turned off. Please enable Location in Quick Settings.")
          promise.reject("GPS_DISABLED", "Location services are disabled.")
          return@runOnUiThread
        }

        // Remove previous listener if restarting
        activeListener?.let { prev ->
          runCatching { lm.removeUpdates(prev) }
        }

        // Emit freshest lastKnownLocation immediately if available (within 60 seconds)
        val candidates = listOfNotNull(
          runCatching { lm.getLastKnownLocation(LocationManager.GPS_PROVIDER) }.getOrNull(),
          runCatching { lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER) }.getOrNull()
        )
        val freshest = candidates.maxByOrNull { it.time }
        if (freshest != null && (System.currentTimeMillis() - freshest.time) < 60_000L) {
          if (freshest.provider == LocationManager.GPS_PROVIDER) {
            lastGpsFixMs = System.currentTimeMillis()
          }
          emitLocation(freshest)
        }

        val listener = object : LocationListener {
          override fun onLocationChanged(location: Location) {
            val now = System.currentTimeMillis()
            val acc = if (location.hasAccuracy()) location.accuracy else 999f
            if (location.provider == LocationManager.GPS_PROVIDER) {
              // Ignore extremely noisy initial satellite fixes (> 50m)
              if (acc > 50f) return
              lastGpsFixMs = now
              emitLocation(location)
              return
            }
            // Only use network provider as fallback if GPS hasn't fixed in 20s AND accuracy is reasonable
            if (now - lastGpsFixMs > 20_000L && acc <= 45f) {
              emitLocation(location)
            }
          }

          @Deprecated("Deprecated in Java")
          override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

          override fun onProviderEnabled(provider: String) {}

          override fun onProviderDisabled(provider: String) {
            if (!lm.isProviderEnabled(LocationManager.GPS_PROVIDER) &&
                !lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
              emitError("Location/GPS was turned off.")
            }
          }
        }

        activeListener = listener
        if (netEnabled) {
          lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 2500L, 0f, listener, Looper.getMainLooper())
        }
        if (gpsEnabled) {
          lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, listener, Looper.getMainLooper())
        }

        promise.resolve(true)
      } catch (e: Exception) {
        emitError(e.message ?: "Failed to start native GPS tracking.")
        promise.reject("GPS_ERROR", e.message, e)
      }
    }
  }

  @ReactMethod
  fun stopWatching() {
    UiThreadUtil.runOnUiThread {
      val lm = locationManager
      val listener = activeListener
      if (lm != null && listener != null) {
        runCatching { lm.removeUpdates(listener) }
      }
      activeListener = null
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for RN NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for RN NativeEventEmitter
  }
}
