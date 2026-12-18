import { colors as C, mapStyle } from '../theme';
import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MapView, { Polyline, Marker } from 'react-native-maps';

// Zoom used when following the user: close during a race, wider otherwise
const FOLLOW_DELTA_RACING = 0.002; // ~200 m across
const FOLLOW_DELTA_IDLE = 0.008; // ~800 m across

export default function MapRun({
  startCoord,
  ghostPoints,
  ghostPosition,
  checkpoints,
  lastLocation,
  simulatedPosition,
  trailPoints,
  racing = false,
  following = false,
  onFollowingChange,
  children,
}) {
  const mapRef = useRef(null);
  // While `following`, the camera tracks lastLocation. It's controlled by the
  // parent (survives map remounts): ⊙ toggles it, dragging the map turns it
  // off, a race start turns it on.
  // The next camera move must also zoom (follow turned on, race start/end).
  // A single animation is used: two animations in the same render cancel each other.
  const zoomNext = useRef(true);

  const zoomOn = (location) => {
    if (!location || !mapRef.current) return;
    const delta = racing ? FOLLOW_DELTA_RACING : FOLLOW_DELTA_IDLE;
    mapRef.current.animateToRegion(
      {
        latitude: location.lat,
        longitude: location.lng,
        latitudeDelta: delta,
        longitudeDelta: delta,
      },
      400
    );
  };

  // Race starts / ends: follow the runner, adapting the zoom
  useEffect(() => {
    zoomNext.current = true;
    if (racing && !following) onFollowingChange?.(true);
  }, [racing]);

  // Each new position: move the camera without changing the zoom the user picked
  useEffect(() => {
    if (!following || !lastLocation || !mapRef.current) return;
    if (zoomNext.current) {
      zoomNext.current = false;
      zoomOn(lastLocation);
      return;
    }
    mapRef.current.animateCamera(
      { center: { latitude: lastLocation.lat, longitude: lastLocation.lng } },
      { duration: 400 }
    );
  }, [following, racing, lastLocation?.lat, lastLocation?.lng]);

  // Not following: show the selected race
  useEffect(() => {
    if (!mapRef.current || following || racing) return;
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

  const toggleFollowing = () => {
    if (following) {
      onFollowingChange?.(false);
      return;
    }
    zoomNext.current = true;
    onFollowingChange?.(true);
  };

  return (
    <View style={styles.container}>
      <MapView userInterfaceStyle="dark" customMapStyle={mapStyle}
        ref={mapRef}
        style={styles.map}
        showsUserLocation={!simulatedPosition}
        showsMyLocationButton={false}
        onPanDrag={() => {
          if (following) onFollowingChange?.(false);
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
            strokeColor={C.accent}
            strokeWidth={4}
            lineDashPattern={[8, 6]}
          />
        ) : null}
        {ghostPosition ? (
          <Marker
            coordinate={{ latitude: ghostPosition.lat, longitude: ghostPosition.lng }}
            title="Ghost"
            pinColor={C.accent}
          />
        ) : null}
        {trailPoints?.length > 1 ? (
          <Polyline
            coordinates={trailPoints.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor={C.text}
            strokeWidth={4}
          />
        ) : null}
        {checkpoints?.map((cp, idx) => (
          <Marker
            key={`${idx}-${cp.reached ? 'reached' : 'pending'}`}
            coordinate={{ latitude: cp.lat, longitude: cp.lng }}
            pinColor={cp.reached ? C.success : C.warning}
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
        style={[styles.recenterButton, following && styles.recenterActive]}
        accessibilityLabel={following ? 'Désactiver le suivi' : 'Recentrer la carte'}
        onPress={toggleFollowing}
      >
        <Text style={[styles.recenterIcon, following && styles.recenterIconActive]}>⊙</Text>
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
    backgroundColor: C.surface,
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
    color: C.text,
  },
  // Following on
  recenterActive: {
    backgroundColor: C.accent,
  },
  recenterIconActive: {
    color: C.background,
  },
  simulatedDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.accent,
    borderWidth: 3,
    borderColor: C.text,
  },
});
