export const colors = {
  background: '#0A0A0A',
  surface: '#1A1A1A',
  accent: '#4DD9E8',
  pressed: '#3BCFD0',
  text: '#FFFFFF',
  secondary: '#B3B3B3',
  muted: '#999999',
  border: '#333333',
  success: '#22C55E',
  warning: '#F59E0B',
  error: '#EF4444',
  selected: '#10292B',
  dangerSurface: '#301719',
  dangerText: '#FF8787',
};

export const mapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#181B1E' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#A8B4BA' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#101114' }] },
  { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#19352C' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#393F45' }] },
  { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ color: '#50585F' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#635D53' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#102F43' }] },
];
