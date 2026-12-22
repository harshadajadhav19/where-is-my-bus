import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { COLORS } from '../theme/colors';
import { RouteStop, ActiveTrip } from '../types';

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
};

const MapWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

export interface GpsPoint {
  latitude: number;
  longitude: number;
}

export interface DeviceGpsReading {
  latitude: number;
  longitude: number;
  speedKmh: number;
  accuracy: number;
}

interface LiveMapProps {
  busNumber?: string;
  routeName?: string;
  stops?: RouteStop[];
  activeTrip?: ActiveTrip | null;
  userPickupPoint?: string;
  userDropPoint?: string;
  etaMinutes?: number | null;
  distanceKm?: number | null;
  traveledKm?: number;
  trailPoints?: GpsPoint[];
  enableDeviceGps?: boolean;
  showMapWhenInactive?: boolean;
  onDeviceGps?: (reading: DeviceGpsReading) => void;
  onDeviceGpsError?: (message: string) => void;
  onRefresh?: () => void;
}

const DEFAULT_STOPS: RouteStop[] = [
  {
    id: 1,
    route_id: 1,
    stop_name: 'Kolhapur CBS',
    stop_order: 1,
    latitude: 16.7032,
    longitude: 74.2435,
    eta_from_start_mins: 0
  },
  {
    id: 2,
    route_id: 1,
    stop_name: 'Kawala Naka Chowk',
    stop_order: 2,
    latitude: 16.7088,
    longitude: 74.2541,
    eta_from_start_mins: 10
  },
  {
    id: 3,
    route_id: 1,
    stop_name: 'Shiroli Naka / MIDC',
    stop_order: 3,
    latitude: 16.7320,
    longitude: 74.2890,
    eta_from_start_mins: 25
  },
  {
    id: 4,
    route_id: 1,
    stop_name: 'SGI Campus Gate (Atigre)',
    stop_order: 4,
    latitude: 16.7431,
    longitude: 74.3704,
    eta_from_start_mins: 45
  }
];

function buildMapHtml(
  initialLat: number,
  initialLng: number,
  busNumber: string,
  stops: RouteStop[]
): string {
  const stopsJson = JSON.stringify(
    stops.map(s => ({
      order: s.stop_order,
      name: s.stop_name,
      lat: s.latitude,
      lng: s.longitude,
      eta: s.eta_from_start_mins
    }))
  );
  const safeBus = JSON.stringify(busNumber);

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map, #fallback { margin: 0; padding: 0; width: 100%; height: 100%; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #EEF2F6; overflow: hidden; }
    .bus-pin {
      width: 34px; height: 34px; border-radius: 17px; background: #C62828; border: 3px solid #FFFFFF;
      box-shadow: 0 2px 8px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center;
      color: #fff; font-size: 16px; position: relative;
    }
    .bus-pulse {
      position: absolute; width: 46px; height: 46px; border-radius: 23px;
      border: 2px solid rgba(198, 40, 40, 0.45); top: -9px; left: -9px;
      animation: pulse 1.6s infinite ease-out;
    }
    @keyframes pulse {
      0% { transform: scale(0.85); opacity: 0.9; }
      100% { transform: scale(1.35); opacity: 0; }
    }
    .stop-pin {
      width: 22px; height: 22px; border-radius: 11px; background: #212121; color: #FFFFFF;
      border: 2px solid #FFFFFF; font-size: 11px; font-weight: 800;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 1px 4px rgba(0,0,0,0.3);
    }
    .leaflet-control-attribution { font-size: 9px !important; }
    #fallback { display: none; flex-direction: column; align-items: center; justify-content: center; }
    #fallbackCanvas { width: 100%; height: 100%; display: block; }
  </style>
</head>
<body>
  <div id="map"></div>
  <div id="fallback"><canvas id="fallbackCanvas"></canvas></div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    var stops = ${stopsJson};
    var busLabel = ${safeBus};
    var currentState = {
      lat: ${initialLat},
      lng: ${initialLng},
      speed: 0,
      isActive: false,
      traveledKm: 0,
      trail: []
    };

    var map = null;
    var busMarker = null;
    var trailPolyline = null;
    var followBus = true;
    var useFallback = (typeof L === 'undefined');

    function drawFallback() {
      var fb = document.getElementById('fallback');
      var mapEl = document.getElementById('map');
      mapEl.style.display = 'none';
      fb.style.display = 'flex';
      var canvas = document.getElementById('fallbackCanvas');
      var w = fb.clientWidth || 340;
      var h = fb.clientHeight || 260;
      canvas.width = w * (window.devicePixelRatio || 1);
      canvas.height = h * (window.devicePixelRatio || 1);
      var ctx = canvas.getContext('2d');
      ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);

      ctx.fillStyle = '#F0F4F8';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#DCE3EC';
      ctx.lineWidth = 1;
      for (var gx = 20; gx < w; gx += 32) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (var gy = 20; gy < h; gy += 32) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }

      var pts = stops.map(function(s) { return [s.lat, s.lng]; });
      pts.push([currentState.lat, currentState.lng]);
      var lats = pts.map(function(p) { return p[0]; });
      var lngs = pts.map(function(p) { return p[1]; });
      var minLat = Math.min.apply(null, lats) - 0.008;
      var maxLat = Math.max.apply(null, lats) + 0.008;
      var minLng = Math.min.apply(null, lngs) - 0.008;
      var maxLng = Math.max.apply(null, lngs) + 0.008;

      function proj(lat, lng) {
        var pad = 28;
        var x = pad + ((lng - minLng) / Math.max(0.0001, maxLng - minLng)) * (w - pad * 2);
        var y = h - pad - ((lat - minLat) / Math.max(0.0001, maxLat - minLat)) * (h - pad * 2);
        return [x, y];
      }

      if (stops.length > 1) {
        ctx.strokeStyle = '#90A4AE';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        stops.forEach(function(s, i) {
          var p = proj(s.lat, s.lng);
          if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (currentState.trail && currentState.trail.length > 1) {
        ctx.strokeStyle = '#C62828';
        ctx.lineWidth = 4;
        ctx.beginPath();
        currentState.trail.forEach(function(t, i) {
          var p = proj(t.latitude, t.longitude);
          if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
      }

      stops.forEach(function(s) {
        var p = proj(s.lat, s.lng);
        ctx.fillStyle = '#263238';
        ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(s.order), p[0], p[1]);
      });

      var bp = proj(currentState.lat, currentState.lng);
      ctx.fillStyle = 'rgba(198,40,40,0.22)';
      ctx.beginPath(); ctx.arc(bp[0], bp[1], 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#C62828';
      ctx.beginPath(); ctx.arc(bp[0], bp[1], 11, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#212121';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Offline Route Map • ' + currentState.lat.toFixed(4) + ', ' + currentState.lng.toFixed(4), 10, 16);
    }

    if (!useFallback) {
      try {
        map = L.map('map', { zoomControl: true }).setView([currentState.lat, currentState.lng], 13);
        var tileErrCount = 0;
        var osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxNativeZoom: 18,
          maxZoom: 19,
          detectRetina: false,
          attribution: '© OpenStreetMap'
        });
        osmLayer.on('tileerror', function() {
          tileErrCount += 1;
          if (tileErrCount >= 12 && !useFallback) {
            useFallback = true;
            drawFallback();
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'MAP_TILE_ERROR',
                message: 'Map tiles unavailable — switched to offline route view.'
              }));
            }
          }
        });
        osmLayer.addTo(map);

        map.on('dragstart', function() { followBus = false; });

        var routeLatLngs = stops.map(function(s) { return [s.lat, s.lng]; });
        if (routeLatLngs.length > 1) {
          var routeLine = L.polyline(routeLatLngs, {
            color: '#1E88E5',
            weight: 4,
            opacity: 0.65,
            dashArray: '8, 6'
          }).addTo(map);
          map.fitBounds(routeLine.getBounds(), { padding: [28, 28] });
        }

        stops.forEach(function(s) {
          var stopIcon = L.divIcon({
            className: '',
            html: '<div class="stop-pin">' + s.order + '</div>',
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          L.marker([s.lat, s.lng], { icon: stopIcon })
            .addTo(map)
            .bindPopup('<b>' + s.name + '</b><br/>Stop #' + s.order);
        });

        trailPolyline = L.polyline([], {
          color: '#C62828',
          weight: 5,
          opacity: 0.9
        }).addTo(map);

        var busIcon = L.divIcon({
          className: '',
          html: '<div class="bus-pin"><div class="bus-pulse"></div>🚌</div>',
          iconSize: [34, 34],
          iconAnchor: [17, 17]
        });
        busMarker = L.marker([currentState.lat, currentState.lng], {
          icon: busIcon,
          zIndexOffset: 1000,
          opacity: currentState.isActive ? 1 : 0
        })
          .addTo(map)
          .bindPopup('<b>' + busLabel + '</b>');
      } catch (e) {
        useFallback = true;
        drawFallback();
      }
    } else {
      drawFallback();
    }

    var animFrameId = null;
    function animateMarkerTo(targetLat, targetLng, durationMs) {
      if (!busMarker) return;
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      var start = busMarker.getLatLng();
      var startLat = start.lat;
      var startLng = start.lng;
      var dLat = targetLat - startLat;
      var dLng = targetLng - startLng;
      // Snap immediately if stationary (< ~1m) or large jump (> ~2km)
      if ((Math.abs(dLat) < 0.00001 && Math.abs(dLng) < 0.00001) || Math.abs(dLat) > 0.02 || Math.abs(dLng) > 0.02) {
        busMarker.setLatLng([targetLat, targetLng]);
        return;
      }
      var startTs = performance.now();
      function step(now) {
        var t = Math.min(1, (now - startTs) / durationMs);
        var eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        busMarker.setLatLng([startLat + dLat * eased, startLng + dLng * eased]);
        if (t < 1) {
          animFrameId = requestAnimationFrame(step);
        } else {
          animFrameId = null;
        }
      }
      animFrameId = requestAnimationFrame(step);
    }

    window.updateBusPosition = function(payload) {
      if (!payload) return;
      currentState = Object.assign({}, currentState, payload);
      if (useFallback) {
        drawFallback();
        return;
      }
      if (busMarker && typeof payload.lat === 'number' && typeof payload.lng === 'number') {
        busMarker.setOpacity(payload.isActive ? 1 : 0);
        if (payload.isActive) {
          animateMarkerTo(payload.lat, payload.lng, 350);
          busMarker.setPopupContent(
            '<b>' + busLabel + '</b><br/>Speed: ' + Math.round(payload.speed || 0) + ' km/h' +
            (typeof payload.traveledKm === 'number' ? '<br/>Covered: ' + payload.traveledKm.toFixed(2) + ' km' : '')
          );
          if (followBus && map) {
            map.panTo([payload.lat, payload.lng], { animate: true });
          }
        }
      }
      if (trailPolyline && Array.isArray(payload.trail)) {
        trailPolyline.setLatLngs(payload.trail.map(function(p) { return [p.latitude, p.longitude]; }));
      }
    };

    window.centerOnBus = function() {
      followBus = true;
      if (map && currentState) {
        map.setView([currentState.lat, currentState.lng], 16, { animate: true });
      }
    };

    var geoWatchId = null;
    var coarseWatchId = null;
    function emitGpsPos(pos) {
      if (!window.ReactNativeWebView) return;
      var speedMs = pos.coords.speed;
      var speedKmh = (typeof speedMs === 'number' && speedMs >= 0) ? Math.round(speedMs * 3.6) : 0;
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'GPS_UPDATE',
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        speedKmh: speedKmh,
        accuracy: Math.round((pos.coords.accuracy || 5) * 10) / 10
      }));
    }
    window.setDeviceGpsWatch = function(enabled) {
      if (!navigator.geolocation) {
        if (enabled && window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'GPS_ERROR',
            message: 'Device geolocation API unavailable.'
          }));
        }
        return;
      }
      if (enabled) {
        if (geoWatchId !== null || coarseWatchId !== null) return;
        navigator.geolocation.getCurrentPosition(
          emitGpsPos,
          function() {},
          { enableHighAccuracy: false, maximumAge: 0, timeout: 10000 }
        );
        coarseWatchId = navigator.geolocation.watchPosition(
          emitGpsPos,
          function() {},
          { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 }
        );
        geoWatchId = navigator.geolocation.watchPosition(
          emitGpsPos,
          function(err) {
            if (coarseWatchId === null && window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'GPS_ERROR',
                message: err.message || 'Unable to read GPS signal.'
              }));
            }
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );
      } else {
        if (geoWatchId !== null) {
          navigator.geolocation.clearWatch(geoWatchId);
          geoWatchId = null;
        }
        if (coarseWatchId !== null) {
          navigator.geolocation.clearWatch(coarseWatchId);
          coarseWatchId = null;
        }
      }
    };
  </script>
</body>
</html>`;
}

export const LiveMap: React.FC<LiveMapProps> = ({
  busNumber = 'MH-09-CV-1001',
  routeName = 'Route 1: Kolhapur CBS to SGI Campus',
  stops = [],
  activeTrip,
  userPickupPoint,
  userDropPoint,
  etaMinutes,
  distanceKm,
  traveledKm,
  trailPoints = [],
  enableDeviceGps = false,
  showMapWhenInactive = false,
  onDeviceGps,
  onDeviceGpsError,
  onRefresh
}) => {
  const [mapMode, setMapMode] = useState<'MAP' | 'ROUTE'>('MAP');
  const [webViewLoaded, setWebViewLoaded] = useState(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const webViewRef = useRef<WebViewHandle | null>(null);

  const isTripActive = Boolean(activeTrip && activeTrip.status === 'ACTIVE');
  const hasValidLiveCoords = Boolean(
    isTripActive &&
      typeof activeTrip?.current_lat === 'number' &&
      typeof activeTrip?.current_lng === 'number' &&
      (activeTrip.current_lat !== 0 || activeTrip.current_lng !== 0)
  );
  const displayStops = useMemo(
    () => (stops.length > 0 ? stops : DEFAULT_STOPS),
    [stops]
  );

  const initialLat = hasValidLiveCoords
    ? (activeTrip!.current_lat as number)
    : displayStops[0]?.latitude ?? 16.7032;
  const initialLng = hasValidLiveCoords
    ? (activeTrip!.current_lng as number)
    : displayStops[0]?.longitude ?? 74.2435;
  const currentLat = hasValidLiveCoords ? (activeTrip!.current_lat as number) : initialLat;
  const currentLng = hasValidLiveCoords ? (activeTrip!.current_lng as number) : initialLng;

  const stopsSignature = useMemo(
    () => displayStops.map(s => `${s.id}:${s.latitude}:${s.longitude}`).join('|'),
    [displayStops]
  );

  // Keep HTML stable during live GPS updates so the WebView never reloads on coordinate ticks
  const mapHtml = useMemo(
    () => buildMapHtml(initialLat, initialLng, busNumber, displayStops),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busNumber, stopsSignature]
  );

  useEffect(() => {
    if (!webViewLoaded || !webViewRef.current) return;
    const payload = JSON.stringify({
      lat: hasValidLiveCoords ? activeTrip!.current_lat : initialLat,
      lng: hasValidLiveCoords ? activeTrip!.current_lng : initialLng,
      speed: hasValidLiveCoords ? activeTrip?.current_speed ?? 0 : 0,
      isActive: hasValidLiveCoords,
      traveledKm: traveledKm ?? 0,
      trail: hasValidLiveCoords ? trailPoints : []
    });
    webViewRef.current.injectJavaScript(`window.updateBusPosition && window.updateBusPosition(${payload}); true;`);
  }, [
    webViewLoaded,
    activeTrip?.current_lat,
    activeTrip?.current_lng,
    activeTrip?.current_speed,
    hasValidLiveCoords,
    initialLat,
    initialLng,
    traveledKm,
    trailPoints
  ]);

  useEffect(() => {
    if (!webViewLoaded || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(
      `window.setDeviceGpsWatch && window.setDeviceGpsWatch(${Boolean(enableDeviceGps)}); true;`
    );
  }, [webViewLoaded, enableDeviceGps]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'GPS_UPDATE' && onDeviceGps) {
        onDeviceGps({
          latitude: Number(msg.latitude),
          longitude: Number(msg.longitude),
          speedKmh: Number(msg.speedKmh || 0),
          accuracy: Number(msg.accuracy || 5)
        });
      } else if (msg.type === 'GPS_ERROR' && onDeviceGpsError) {
        onDeviceGpsError(msg.message || 'GPS unavailable');
      } else if (msg.type === 'MAP_TILE_ERROR') {
        setMapNotice(msg.message || 'Map tiles unavailable — offline route view');
      }
    } catch {
      // Ignore malformed messages
    }
  };

  const handleCenterBus = () => {
    webViewRef.current?.injectJavaScript('window.centerOnBus && window.centerOnBus(); true;');
  };

  const showLiveMap = isTripActive || showMapWhenInactive;

  return (
    <View style={styles.container}>
      {/* Top Map Card Header */}
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <View style={styles.busBadgeRow}>
            <Text style={styles.busIcon}>🚌</Text>
            <Text style={styles.busNumber}>{busNumber}</Text>
            <View style={[styles.statusDot, { backgroundColor: isTripActive ? '#00C853' : '#9E9E9E' }]} />
            <Text style={styles.statusLabel}>
              {isTripActive ? 'LIVE GPS' : showMapWhenInactive ? 'STANDBY' : 'TRIP INACTIVE'}
            </Text>
          </View>
          <Text style={styles.routeName} numberOfLines={1}>{routeName}</Text>
        </View>

        <TouchableOpacity onPress={onRefresh} style={styles.refreshBtn}>
          <Text style={styles.refreshText}>🔄</Text>
        </TouchableOpacity>
      </View>

      {/* ETA & KM Distance Banner */}
      {(isTripActive || traveledKm !== undefined) && (
        <View style={styles.etaBar}>
          {traveledKm !== undefined ? (
            <>
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>COVERED (KM)</Text>
                <Text style={styles.etaValue}>{traveledKm.toFixed(2)} km</Text>
              </View>
              <View style={styles.etaDivider} />
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>TO CAMPUS</Text>
                <Text style={styles.etaValue}>
                  {distanceKm !== null && distanceKm !== undefined ? `${distanceKm} km` : '--'}
                </Text>
              </View>
              <View style={styles.etaDivider} />
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>SPEED</Text>
                <Text style={styles.etaValue}>{isTripActive ? activeTrip?.current_speed || 0 : 0} km/h</Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>ESTIMATED ARRIVAL</Text>
                <Text style={styles.etaValue}>
                  {etaMinutes !== null && etaMinutes !== undefined ? `~${etaMinutes} mins` : 'Calculating...'}
                </Text>
              </View>
              <View style={styles.etaDivider} />
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>DISTANCE TO STOP</Text>
                <Text style={styles.etaValue}>
                  {distanceKm !== null && distanceKm !== undefined ? `${distanceKm} km` : 'Near'}
                </Text>
              </View>
              <View style={styles.etaDivider} />
              <View style={styles.etaItem}>
                <Text style={styles.etaLabel}>SPEED</Text>
                <Text style={styles.etaValue}>{activeTrip?.current_speed ?? 0} km/h</Text>
              </View>
            </>
          )}
        </View>
      )}

      {/* Mode Switcher */}
      {showLiveMap && (
        <View style={styles.modeBar}>
          <TouchableOpacity
            style={[styles.modeBtn, mapMode === 'MAP' && styles.modeBtnActive]}
            onPress={() => setMapMode('MAP')}
          >
            <Text style={[styles.modeBtnText, mapMode === 'MAP' && styles.modeBtnTextActive]}>
              🗺️ Live GPS Map
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeBtn, mapMode === 'ROUTE' && styles.modeBtnActive]}
            onPress={() => setMapMode('ROUTE')}
          >
            <Text style={[styles.modeBtnText, mapMode === 'ROUTE' && styles.modeBtnTextActive]}>
              📍 Route Stops ({displayStops.length})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Map / Route Body */}
      <View style={styles.mapCanvas}>
        {showLiveMap ? (
          <>
            {/* Keep WebView mounted even when Route tab is selected so device GPS watch continues */}
            <View style={[styles.webMapWrapper, mapMode !== 'MAP' && styles.hiddenWebView]}>
              <MapWebView
                ref={webViewRef}
                originWhitelist={['*']}
                source={{ html: mapHtml, baseUrl: 'https://where-is-my-bus-hdk2.onrender.com' }}
                userAgent="WhereIsMyBus-SGI/1.0 (Android; ReactNativeWebView)"
                mixedContentMode="compatibility"
                javaScriptEnabled
                domStorageEnabled
                geolocationEnabled
                nestedScrollEnabled
                onLoadStart={() => {
                  setWebViewLoaded(false);
                  setMapNotice(null);
                }}
                onLoadEnd={() => setWebViewLoaded(true)}
                onError={() => setMapNotice('Unable to load map view. Check internet connection.')}
                onHttpError={e => {
                  if (e?.nativeEvent?.statusCode >= 400) {
                    setMapNotice('Map server returned an error. Showing offline route view.');
                  }
                }}
                onMessage={handleWebViewMessage}
                style={styles.webView}
              />
              {!webViewLoaded && (
                <View style={styles.mapLoadingOverlay}>
                  <Text style={styles.mapLoadingText}>Loading OpenStreetMap...</Text>
                </View>
              )}
              {mapNotice ? (
                <View style={styles.mapNoticeBar}>
                  <Text style={styles.mapNoticeText}>{mapNotice}</Text>
                </View>
              ) : null}
              <TouchableOpacity style={styles.centerBtn} onPress={handleCenterBus} activeOpacity={0.85}>
                <Text style={styles.centerBtnText}>🎯 Center Bus</Text>
              </TouchableOpacity>
            </View>

            {mapMode === 'ROUTE' && (
              <View style={styles.routeTimeline}>
                {displayStops.map((stop, idx) => {
                  const isUserPickup =
                    userPickupPoint &&
                    stop.stop_name.toLowerCase().includes(userPickupPoint.toLowerCase());
                  const isUserDrop =
                    userDropPoint &&
                    stop.stop_name.toLowerCase().includes(userDropPoint.toLowerCase());

                  return (
                    <View key={stop.id} style={styles.stopRow}>
                      <View style={styles.stopIndicatorCol}>
                        <View
                          style={[
                            styles.stopPin,
                            isUserPickup && styles.pickupPin,
                            isUserDrop && styles.dropPin
                          ]}
                        >
                          <Text style={styles.pinNumber}>{stop.stop_order}</Text>
                        </View>
                        {idx < displayStops.length - 1 && <View style={styles.stopConnectorLine} />}
                      </View>

                      <View style={styles.stopDetails}>
                        <View style={styles.stopNameRow}>
                          <Text style={[styles.stopName, isUserPickup && styles.highlightStop]}>
                            {stop.stop_name}
                          </Text>
                          {isUserPickup && <Text style={styles.pickupTag}>Your Pickup</Text>}
                          {isUserDrop && <Text style={styles.dropTag}>Your Drop</Text>}
                        </View>
                        <Text style={styles.stopCoords}>
                          GPS: {stop.latitude.toFixed(4)}°N, {stop.longitude.toFixed(4)}°E
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : (
          <View style={styles.unavailableBox}>
            <Text style={{ fontSize: 40, marginBottom: 8 }}>⏸️</Text>
            <Text style={styles.unavailableTitle}>No Active Bus Trip</Text>
            <Text style={styles.unavailableSubtitle}>
              The assigned driver has not started this trip yet. Real-time GPS location will appear here once the trip begins.
            </Text>
          </View>
        )}
      </View>

      {/* GPS Coordinate Telemetry Footer */}
      {showLiveMap && (
        <View style={styles.telemetryBar}>
          <Text style={styles.telemetryText}>
            {hasValidLiveCoords
              ? `GPS: ${currentLat.toFixed(5)}°N, ${currentLng.toFixed(5)}°E`
              : isTripActive
              ? 'GPS: Acquiring live fix...'
              : 'GPS: Waiting for active trip'}
          </Text>
          <Text style={styles.telemetrySub}>
            {isTripActive
              ? `${activeTrip?.controller_role || 'DRIVER'}${
                  activeTrip?.last_updated
                    ? (() => {
                        const d = new Date(activeTrip.last_updated);
                        if (isNaN(d.getTime())) return ` • ${activeTrip.last_updated}`;
                        const stale = Date.now() - d.getTime() > 30000;
                        return ` • ${d.toLocaleTimeString()}${stale ? ' (Reconnecting...)' : ''}`;
                      })()
                    : ''
                }`
              : 'Ready to start'}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    marginVertical: 10,
    elevation: 2
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    backgroundColor: '#FAFAFA'
  },
  busBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  busIcon: {
    fontSize: 16,
    marginRight: 6
  },
  busNumber: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
    marginRight: 8
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 4
  },
  statusLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  routeName: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2
  },
  refreshBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: COLORS.borderLight
  },
  refreshText: {
    fontSize: 14
  },
  etaBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'space-around',
    alignItems: 'center'
  },
  etaItem: {
    alignItems: 'center'
  },
  etaLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5
  },
  etaValue: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2
  },
  etaDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(255,255,255,0.25)'
  },
  modeBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F3F5',
    padding: 4,
    gap: 4
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center'
  },
  modeBtnActive: {
    backgroundColor: COLORS.white,
    elevation: 1
  },
  modeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  modeBtnTextActive: {
    color: COLORS.primary
  },
  mapCanvas: {
    backgroundColor: '#F5F7FB',
    minHeight: 260,
    position: 'relative'
  },
  webMapWrapper: {
    height: 280,
    width: '100%',
    position: 'relative'
  },
  hiddenWebView: {
    height: 0,
    opacity: 0,
    overflow: 'hidden'
  },
  webView: {
    flex: 1,
    backgroundColor: '#EEF2F6'
  },
  mapLoadingOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  mapLoadingText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  mapNoticeBar: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(198,40,40,0.9)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6
  },
  mapNoticeText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.white
  },
  centerBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: COLORS.white,
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 3
  },
  centerBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary
  },
  routeTimeline: {
    padding: 14
  },
  stopRow: {
    flexDirection: 'row',
    marginBottom: 8
  },
  stopIndicatorCol: {
    alignItems: 'center',
    marginRight: 10,
    width: 24
  },
  stopPin: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#9E9E9E',
    justifyContent: 'center',
    alignItems: 'center'
  },
  pickupPin: {
    backgroundColor: '#00C853',
    transform: [{ scale: 1.1 }]
  },
  dropPin: {
    backgroundColor: COLORS.primary
  },
  pinNumber: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800'
  },
  stopConnectorLine: {
    width: 2,
    flex: 1,
    minHeight: 20,
    backgroundColor: COLORS.border
  },
  stopDetails: {
    flex: 1,
    paddingBottom: 6
  },
  stopNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6
  },
  stopName: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text
  },
  highlightStop: {
    fontWeight: '800',
    color: '#00C853'
  },
  pickupTag: {
    backgroundColor: '#E8F5E9',
    color: '#2E7D32',
    fontSize: 9,
    fontWeight: '800',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4
  },
  dropTag: {
    backgroundColor: COLORS.dangerLight,
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: '800',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4
  },
  stopCoords: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2
  },
  unavailableBox: {
    paddingVertical: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20
  },
  unavailableTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text
  },
  unavailableSubtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18
  },
  telemetryBar: {
    backgroundColor: '#263238',
    paddingVertical: 6,
    paddingHorizontal: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  telemetryText: {
    color: '#ECEFF1',
    fontSize: 10,
    fontWeight: '600'
  },
  telemetrySub: {
    color: '#B0BEC5',
    fontSize: 10
  }
});
