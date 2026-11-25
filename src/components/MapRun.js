import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MapView, { Polyline, Marker } from 'react-native-maps';

// Zoom used when following the runner (~200 m across)
const FOLLOW_DELTA = 0.002;

export default function MapRun({
  startCoord,
  ghostPoints,
  ghostPosition,
  checkpoints,
  lastLocation,
  onRecenter,
  simulatedPosition,
  trailPoints,
  follow = false,
  children,
}) {
  const mapRef = useRef(null);
  // While `follow` is on (run in progress), the camera tracks lastLocation.
  // Dragging the map pauses it so the user can look around; ⊙ resumes it.
  const [following, setFollowing] = useState(true);
  // The next camera move must also zoom (run start, ⊙). A single animation is
  // used: two animations in the same render cancel each other.
  const zoomNext = useRef(false);

  const zoomOn = (location) => {
    if (!location || !mapRef.current) return;
    mapRef.current.animateToRegion(
      {
        latitude: location.lat,
        longitude: location.lng,
        latitudeDelta: FOLLOW_DELTA,
        longitudeDelta: FOLLOW_DELTA,
      },
      400
    );
  };

  // Run starts: (re)enable following, the next camera move zooms on the runner
  useEffect(() => {
    if (!follow) return;
    setFollowing(true);
    zoomNext.current = true;
  }, [follow]);

  // Each new position: move the camera without changing the zoom the user picked
  useEffect(() => {
    if (!follow || !following || !lastLocation || !mapRef.current) return;
    if (zoomNext.current) {
      zoomNext.current = false;
      zoomOn(lastLocation);
      return;
    }
    mapRef.current.animateCamera(
      { center: { latitude: lastLocation.lat, longitude: lastLocation.lng } },
      { duration: 400 }
    );
  }, [follow, following, lastLocation?.lat, lastLocation?.lng]);

  useEffect(() => {
    if (!mapRef.current || follow) return;
    const base =
      startCoord ||
      (ghostPoints && ghostPoints.length > 0 ? ghostPoints[0] : null);
    if (!base) return;
    mapRef.current.animateToRegion(
      {
        latitude: base.lat,
        longitude: base.lng,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      },
      400
    );
  }, [startCoord, ghostPoints]);

  const handleRecenter = () => {
    if (onRecenter) {
      onRecenter();
      return;
    }
    if (follow) {
      if (following) {
        zoomOn(lastLocation);
      } else {
        zoomNext.current = true;
        setFollowing(true);
      }
      return;
    }
    if (lastLocation && mapRef.current) {
      mapRef.current.animateToRegion(
        {
          latitude: lastLocation.lat,
          longitude: lastLocation.lng,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        },
        400
      );
    }
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        showsUserLocation={!simulatedPosition}
        showsMyLocationButton={false}
        onPanDrag={() => {
          if (follow && following) setFollowing(false);
        }}
        initialRegion={
          startCoord
            ? {
                latitude: startCoord.lat,
                longitude: startCoord.lng,
                latitudeDelta: 0.01,
                longitudeDelta: 0.01,
              }
            : ghostPoints && ghostPoints.length > 0
              ? {
                  latitude: ghostPoints[0].lat,
                  longitude: ghostPoints[0].lng,
                  latitudeDelta: 0.01,
                  longitudeDelta: 0.01,
                }
              : undefined
        }
      >
        {ghostPoints?.length ? (
          <Polyline
            key={`ghost-path-${ghostPoints.length}-${ghostPoints[0]?.lat},${ghostPoints[0]?.lng}`}
            coordinates={ghostPoints.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor="#4A90E2"
            strokeWidth={4}
            lineDashPattern={[8, 6]}
          />
        ) : null}
        {ghostPosition ? (
          <Marker
            coordinate={{ latitude: ghostPosition.lat, longitude: ghostPosition.lng }}
            title="Ghost"
            pinColor="#4A90E2"
          />
        ) : null}
        {trailPoints?.length > 1 ? (
          <Polyline
            coordinates={trailPoints.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor="#E74C3C"
            strokeWidth={4}
          />
        ) : null}
        {checkpoints?.map((cp, idx) => (
          <Marker
            key={`${idx}-${cp.reached ? 'reached' : 'pending'}`}
            coordinate={{ latitude: cp.lat, longitude: cp.lng }}
            pinColor={cp.reached ? '#1DB954' : '#E74C3C'}
            title={`Checkpoint ${idx + 1}`}
          />
        ))}
        {simulatedPosition ? (
          <Marker
            coordinate={{ latitude: simulatedPosition.lat, longitude: simulatedPosition.lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            title="Position simulée"
          >
            <View style={styles.simulatedDot} />
          </Marker>
        ) : null}
      </MapView>
      <TouchableOpacity
        style={[styles.recenterButton, follow && !following && styles.recenterPaused]}
        onPress={handleRecenter}
      >
        <Text style={[styles.recenterIcon, follow && !following && styles.recenterIconPaused]}>⊙</Text>
      </TouchableOpacity>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  recenterButton: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 4,
  },
  recenterIcon: {
    fontSize: 18,
    color: '#333',
  },
  // Following paused during a run: highlight the button to resume it
  recenterPaused: {
    backgroundColor: '#4A90E2',
  },
  recenterIconPaused: {
    color: '#FFFFFF',
  },
  simulatedDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#8E44AD',
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
});
