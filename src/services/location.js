import * as Location from 'expo-location';
import { getMockLocation, isMockLocationEnabled, subscribeMockLocation } from './mockLocation';

// Every function returns the simulated position instead when the dev
// joystick (DevJoystick / mockLocation) is enabled.

export async function ensureLocationPermissions() {
  if (isMockLocationEnabled()) return true;
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return false;
  const enabled = await Location.hasServicesEnabledAsync();
  return enabled;
}

export async function startLocationWatch(onLocation) {
  if (isMockLocationEnabled()) {
    return subscribeMockLocation((location) => {
      if (location) onLocation(location);
    });
  }
  return Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 500,
      distanceInterval: 0,
    },
    onLocation
  );
}

export async function getCurrentLocation() {
  if (isMockLocationEnabled()) return getMockLocation();
  return Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.BestForNavigation,
  });
}

export async function getLastKnownLocation() {
  if (isMockLocationEnabled()) return getMockLocation();
  return Location.getLastKnownPositionAsync();
}
