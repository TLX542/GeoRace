import { colors as C, mapStyle } from '../theme';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { useRunStore } from '../stores/runStore';
import { useCourseStore } from '../stores/courseStore';
import { buildCourseDraft, MIN_COURSE_DISTANCE_M } from '../services/course';
import { formatDuration } from '../utils/time';

const KIND_COLORS = {
  start: C.success,
  manual: C.accent,
  auto: C.warning,
  finish: C.text,
};

function defaultName(run) {
  const date = new Date(run?.startedAt || Date.now());
  return `Parcours du ${date.toLocaleDateString()}`;
}

/**
 * "Create a course" screen, opened when a course recording ends or from a run
 * in the History. Cleans + snaps the track, places the checkpoints, then saves
 * the course on the backend. Mounted once at the app level (see App.js).
 */
export default function CourseDraftModal() {
  const source = useRunStore((s) => s.courseDraftSource);
  const closeCourseDraft = useRunStore((s) => s.closeCourseDraft);
  const setGhostMode = useRunStore((s) => s.setGhostMode);
  const setRefreshPreview = useRunStore((s) => s.setRefreshPreview);
  const createCourse = useCourseStore((s) => s.createCourse);

  const [draft, setDraft] = useState(null);
  const [building, setBuilding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const mapRef = useRef(null);

  useEffect(() => {
    if (!source) {
      setDraft(null);
      return undefined;
    }
    let cancelled = false;
    setName(defaultName(source.run));
    setBuilding(true);
    setDraft(null);
    buildCourseDraft(source.run, source.manualCheckpoints)
      .then((result) => {
        if (!cancelled) setDraft(result);
      })
      .catch(() => {
        if (!cancelled) setDraft({ error: 'build_failed' });
      })
      .finally(() => {
        if (!cancelled) setBuilding(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  const fitMap = () => {
    if (!mapRef.current || !draft?.points?.length) return;
    mapRef.current.fitToCoordinates(
      draft.points.map((p) => ({ latitude: p.lat, longitude: p.lng })),
      { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false }
    );
  };

  useEffect(fitMap, [draft]);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('Parcours', 'Donne un nom au parcours.');
      return;
    }
    setSaving(true);
    try {
      const course = await createCourse(trimmed.slice(0, 60), draft);
      // Select it right away so it can be raced
      setGhostMode(`course:${course.id}`);
      setRefreshPreview(true);
      closeCourseDraft();
      Alert.alert('Parcours créé', `« ${course.name} » est sélectionné. Va au départ et appuie sur « Lancer la course » pour le courir.`);
    } catch (error) {
      Alert.alert(
        'Parcours',
        "Impossible d'enregistrer le parcours (backend injoignable ?). Ton run est sauvegardé : tu pourras recréer le parcours depuis l'historique, dans Profil."
      );
    } finally {
      setSaving(false);
    }
  };

  const tooShort = draft?.error === 'too_short';
  const failed = draft?.error && !tooShort;
  const ready = draft && !draft.error;
  const rawPoints = source?.run?.points || [];

  return (
    <Modal visible={!!source} animationType="slide" onRequestClose={closeCourseDraft}>
      <View style={styles.container}>
        <Text style={styles.title}>Nouveau parcours</Text>

        <View style={styles.mapWrapper}>
          <MapView userInterfaceStyle="dark" customMapStyle={mapStyle} ref={mapRef} style={styles.map} onMapReady={fitMap} onLayout={fitMap}>
            {rawPoints.length > 1 ? (
              <Polyline
                coordinates={rawPoints.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
                strokeColor="rgba(0,0,0,0.25)"
                strokeWidth={3}
              />
            ) : null}
            {ready ? (
              <Polyline
                coordinates={draft.points.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
                strokeColor={C.accent}
                strokeWidth={4}
              />
            ) : null}
            {ready
              ? draft.checkpoints.map((cp, idx) => (
                  <Marker
                    key={`${idx}-${cp.kind}`}
                    coordinate={{ latitude: cp.lat, longitude: cp.lng }}
                    pinColor={KIND_COLORS[cp.kind]}
                    title={
                      cp.kind === 'start' ? 'Départ' : cp.kind === 'finish' ? 'Arrivée' : `Checkpoint ${idx}`
                    }
                    description={cp.kind === 'manual' ? 'Posé à la main' : cp.kind === 'auto' ? 'Automatique' : undefined}
                  />
                ))
              : null}
          </MapView>
          {building ? (
            <View style={styles.overlay}>
              <ActivityIndicator color={C.accent} />
              <Text style={styles.overlayText}>Recalage du tracé sur les chemins…</Text>
            </View>
          ) : null}
        </View>

        {ready ? (
          <>
            <Text style={styles.info}>
              {(draft.distanceM / 1000).toFixed(2)} km · {formatDuration(draft.durationMs)} ·{' '}
              {draft.checkpoints.length} checkpoints (départ et arrivée compris)
            </Text>
            <Text style={styles.hint}>
              {draft.snapped
                ? 'Tracé recalé sur les chemins piétons (en bleu ; en gris : le GPS brut).'
                : 'Tracé non recalé (pas de réseau ou hors des chemins connus) : GPS nettoyé uniquement.'}
            </Text>
            <View style={styles.legend}>
              <Text style={[styles.legendItem, { color: KIND_COLORS.start }]}>● Départ</Text>
              <Text style={[styles.legendItem, { color: KIND_COLORS.manual }]}>● Posé à la main</Text>
              <Text style={[styles.legendItem, { color: KIND_COLORS.auto }]}>● Auto</Text>
              <Text style={[styles.legendItem, { color: KIND_COLORS.finish }]}>● Arrivée</Text>
            </View>
            <TextInput selectionColor={C.accent} placeholderTextColor={C.muted}
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Nom du parcours"
              maxLength={60}
            />
          </>
        ) : null}

        {tooShort ? (
          <Text style={styles.error}>
            Tracé trop court pour créer un parcours (minimum {MIN_COURSE_DISTANCE_M} m). Ton run est quand même
            enregistré.
          </Text>
        ) : null}
        {failed ? <Text style={styles.error}>Impossible de préparer le parcours.</Text> : null}

        <View style={styles.row}>
          <TouchableOpacity style={[styles.button, styles.cancel]} onPress={closeCourseDraft} disabled={saving}>
            <Text style={styles.cancelText}>{ready ? 'Annuler' : 'Fermer'}</Text>
          </TouchableOpacity>
          {ready ? (
            <TouchableOpacity style={[styles.button, styles.save]} onPress={handleSave} disabled={saving}>
              {saving ? <ActivityIndicator color={C.background} /> : <Text style={styles.saveText}>Créer le parcours</Text>}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 32,
  },
  title: {
    color: C.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 12,
  },
  mapWrapper: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 12,
  },
  map: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10,10,10,0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  overlayText: {
    color: C.text,
  },
  info: {
    color: C.text,
    fontWeight: '600',
    marginBottom: 4,
  },
  hint: {
    color: C.secondary,
    fontSize: 12,
    marginBottom: 8,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  legendItem: {
    color: C.text,
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    color: C.text,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    marginBottom: 12,
  },
  error: {
    color: C.dangerText,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  cancel: {
    backgroundColor: C.surface,
  },
  cancelText: {
    color: C.text,
    fontWeight: '700',
    fontSize: 16,
  },
  save: {
    backgroundColor: C.accent,
  },
  saveText: {
    color: C.background,
    fontWeight: '700',
    fontSize: 16,
  },
});
