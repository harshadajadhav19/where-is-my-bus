package com.where_is_my_bus_mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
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
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource

class GpsLocationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var fusedClient: FusedLocationProviderClient? = null
  private var fusedCallback: LocationCallback? = null
  private var cancellationTokenSource: CancellationTokenSource? = null

  private var locationManager: LocationManager? = null
  private var activeListener: LocationListener? = null

  override fun getName(): String = "GpsLocationModule"

  private fun emitLocation(location: Location, providerOverride: String? = null) {
    if (!reactContext.hasActiveReactInstance()) return
    val map = Arguments.createMap().apply {
      putDouble("latitude", location.latitude)
      putDouble("longitude", location.longitude)
      putDouble("accuracy", if (location.hasAccuracy()) location.accuracy.toDouble() else 15.0)
      putDouble("speedKmh", if (location.hasSpeed()) location.speed * 3.6 else 0.0)
      putDouble("heading", if (location.hasBearing()) location.bearing.toDouble() else 0.0)
      putDouble("timestamp", location.time.toDouble())
      putString("provider", providerOverride ?: location.provider ?: "fused")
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
  private fun startLegacyLocationManagerFallback(lm: LocationManager) {
    activeListener?.let { prev -> runCatching { lm.removeUpdates(prev) } }
    val listener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        val ageMs = System.currentTimeMillis() - location.time
        if (ageMs <= 60_000L) {
          emitLocation(location)
        }
      }
      @Deprecated("Deprecated in Java")
      override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
      override fun onProviderEnabled(provider: String) {}
      override fun onProviderDisabled(provider: String) {}
    }
    activeListener = listener
    if (runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)) {
      lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, listener, Looper.getMainLooper())
    }
    if (runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)) {
      lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000L, 0f, listener, Looper.getMainLooper())
    }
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
        val fusedEnabled = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
          runCatching { lm.isProviderEnabled(LocationManager.FUSED_PROVIDER) }.getOrDefault(false)

        if (!gpsEnabled && !netEnabled && !fusedEnabled) {
          emitError("Phone Location/GPS is turned off. Please enable Location in Quick Settings.")
          promise.reject("GPS_DISABLED", "Location services are disabled.")
          return@runOnUiThread
        }

        // Clean up any previous callbacks
        fusedCallback?.let { cb -> fusedClient?.removeLocationUpdates(cb) }
        cancellationTokenSource?.cancel()
        activeListener?.let { prev -> runCatching { lm.removeUpdates(prev) } }

        val client = LocationServices.getFusedLocationProviderClient(reactContext)
        fusedClient = client

        // Request an immediate fresh fix using Google Play Services Fused Location (same engine as Google Maps)
        val cts = CancellationTokenSource()
        cancellationTokenSource = cts
        client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
          .addOnSuccessListener { loc ->
            if (loc != null) {
              emitLocation(loc, "gms-fused-current")
            }
          }
          .addOnFailureListener {
            startLegacyLocationManagerFallback(lm)
          }

        // Start continuous high-accuracy updates
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 2500L)
          .setMinUpdateIntervalMillis(1500L)
          .setMaxUpdateDelayMillis(4000L)
          .build()

        val callback = object : LocationCallback() {
          override fun onLocationResult(result: LocationResult) {
            val loc = result.lastLocation ?: return
            emitLocation(loc, "gms-fused")
          }
        }
        fusedCallback = callback

        client.requestLocationUpdates(request, callback, Looper.getMainLooper())
          .addOnFailureListener {
            startLegacyLocationManagerFallback(lm)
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
      fusedCallback?.let { cb -> fusedClient?.removeLocationUpdates(cb) }
      fusedCallback = null
      cancellationTokenSource?.cancel()
      cancellationTokenSource = null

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
