import { colors as C } from '../theme';
import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatDuration } from '../utils/time';

/**
 * Formats a millisecond delta as +M:SS (behind ghost) or -M:SS (ahead of ghost).
 */
function formatDelta(ms) {
  if (ms == null) return '--:--';
  if (ms === 0) return '0:00';
  if (Math.abs(ms) < 1000) return (ms < 0 ? '−' : '+') + Math.abs(ms) + ' ms';
  const sign = ms >= 0 ? '+' : '-';
  const totalSeconds = Math.floor(Math.abs(ms) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${sign}${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** "Tu as battu ami_test !", "ami_test a été plus rapide", "Perdu contre ami_test"... */
function opponentTitle(opponent, lost, beatGhost) {
  if (opponent.self) {
    if (lost) return 'Perdu contre ton propre fantôme';
    return beatGhost ? 'Tu as battu ton propre fantôme !' : 'Ton fantôme a été plus rapide';
  }
  if (lost) return `Perdu contre ${opponent.username}`;
  return beatGhost ? `🏆 Tu as battu ${opponent.username} !` : `${opponent.username} a été plus rapide`;
}

/**
 * Full-screen modal shown when all race checkpoints have been crossed.
 *
 * Props:
 *   visible   – boolean
 *   results   – {
 *                 totalTimeMs, totalGhostTimeMs, totalDeltaMs,
 *                 totalDistanceM, avgPace,
 *                 checkpoints: [{ index, playerTimeMs, ghostTimeMs, deltaMs }],
 *                 opponent?: { username, courseName, self } (course creator raced)
 *               }
 *   onDismiss – () => void
 */
export default function ResultsModal({ visible, results, onDismiss }) {
  if (!results) return null;

  const {
    totalTimeMs,
    totalGhostTimeMs,
    totalDeltaMs,
    totalDistanceM,
    avgPace,
    checkpoints,
  } = results;

  const beatGhost = totalDeltaMs < 0;
  // Race lost: the runner stayed too far from the path (see services/offRoute)
  const lost = !!results.lost;
  // Course creator whose ghost was raced (courses only)
  const opponent = results.opponent;
  const ghostName = opponent && !opponent.self ? opponent.username : null;

  const invalid = results.offRoute?.valid === false;
  const verdict = lost ? 'Hors parcours' : invalid ? 'Course non validée'
    : totalDeltaMs === 0 ? 'Égalité' : beatGhost ? 'Victoire !' : 'Défaite';
  const deltaStyle = totalDeltaMs === 0 ? styles.tie : beatGhost ? styles.ahead : styles.behind;

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onDismiss}>
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {/* Header */}
          <Text style={styles.header}>{verdict}</Text>

          {opponent && (lost || (totalDeltaMs !== 0 && results.offRoute?.valid !== false)) ? (
            <View style={styles.opponent}>
              <Text style={[styles.opponentTitle, !lost && (beatGhost ? styles.ahead : styles.behind)]}>
                {opponentTitle(opponent, lost, beatGhost)}
              </Text>
              <Text style={styles.opponentText}>
                Parcours « {opponent.courseName} » créé par {opponent.self ? 'toi' : opponent.username}
              </Text>
            </View>
          ) : null}

          {lost ? (
            <View style={styles.invalid}>
              <Text style={styles.invalidTitle}>Tu t'es perdu en route</Text>
              <Text style={styles.invalidText}>
                Tu es resté à plus de 30 m du parcours pendant plus de 5 secondes. Checkpoints atteints :{' '}
                {results.checkpointsReached}/{results.checkpointsTotal}.
              </Text>
            </View>
          ) : null}

          {!lost && results.offRoute && !results.offRoute.valid ? (
            <View style={styles.invalid}>
              <Text style={styles.invalidTitle}>⚠️ Course non validée</Text>
              <Text style={styles.invalidText}>
                Trop de distance hors du tracé : {results.offRoute.totalM} m au total, plus longue sortie{' '}
                {results.offRoute.maxStretchM} m (max 100 m d'affilée et 15 % du parcours, à plus de 20 m du tracé).
              </Text>
            </View>
          ) : null}

          {/* Summary cards */}
          <View style={styles.cardRow}>
            <View style={styles.card}>
              <Text style={styles.cardLabel}>Ton temps</Text>
              <Text style={styles.cardValue}>{formatDuration(totalTimeMs)}</Text>
            </View>
            {!lost ? (
              <View style={styles.card}>
                <Text style={styles.cardLabel}>{ghostName ? `Temps de ${ghostName}` : 'Temps du ghost'}</Text>
                <Text style={styles.cardValue}>{formatDuration(totalGhostTimeMs)}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.cardRow}>
            {!lost ? (
              <View style={styles.card}>
                <Text style={styles.cardLabel}>{ghostName ? `vs ${ghostName}` : 'vs Ghost'}</Text>
                <Text style={[styles.cardValue, deltaStyle]}>
                  {formatDelta(totalDeltaMs)}
                </Text>
                <Text style={[styles.cardCaption, deltaStyle]}>
                  {totalDeltaMs === 0 ? 'Égalité' : beatGhost ? 'En avance' : 'En retard'}
                </Text>
              </View>
            ) : null}
            <View style={styles.card}>
              <Text style={styles.cardLabel}>Allure moyenne</Text>
              <Text style={styles.cardValue}>{avgPace} /km</Text>
            </View>
          </View>

          <View style={styles.cardRow}>
            <View style={[styles.card, styles.cardFull]}>
              <Text style={styles.cardLabel}>Distance</Text>
              <Text style={styles.cardValue}>{(totalDistanceM / 1000).toFixed(2)} km</Text>
            </View>
          </View>

          {/* Per-checkpoint table */}
          {checkpoints && checkpoints.length > 0 ? (
            <View style={styles.table}>
              <Text style={styles.tableTitle}>Temps de passage</Text>
              {/* Header row */}
              <View style={[styles.tableRow, styles.tableHeader]}>
                <Text style={[styles.tableCell, styles.tableHeaderText]}>#</Text>
                <Text style={[styles.tableCell, styles.tableHeaderText]}>Toi</Text>
                <Text style={[styles.tableCell, styles.tableHeaderText]} numberOfLines={1}>
                  {ghostName || 'Ghost'}
                </Text>
                <Text style={[styles.tableCell, styles.tableHeaderText]}>Écart</Text>
              </View>
              {checkpoints.map((cp) => {
                const cpAhead = cp.deltaMs < 0;
                return (
                  <View key={cp.index} style={styles.tableRow}>
                    <Text style={styles.tableCell}>{cp.index}</Text>
                    <Text style={styles.tableCell}>{formatDuration(cp.playerTimeMs)}</Text>
                    <Text style={styles.tableCell}>{formatDuration(cp.ghostTimeMs)}</Text>
                    <Text style={[styles.tableCell, cpAhead ? styles.ahead : styles.behind]}>
                      {formatDelta(cp.deltaMs)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Close button */}
          <TouchableOpacity style={styles.closeBtn} onPress={onDismiss}>
            <Text style={styles.closeBtnText}>Fermer</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  opponent: {
    alignItems: 'center',
    marginBottom: 16,
  },
  opponentTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: C.text,
    textAlign: 'center',
  },
  opponentText: {
    fontSize: 14,
    color: C.secondary,
    marginTop: 4,
    textAlign: 'center',
  },
  invalid: {
    backgroundColor: C.dangerSurface,
    borderRadius: 16,
    padding: 12,
    marginBottom: 16,
  },
  invalidTitle: {
    color: C.dangerText,
    fontWeight: '700',
    marginBottom: 4,
  },
  invalidText: {
    color: C.secondary,
    fontSize: 13,
  },
  root: {
    flex: 1,
    backgroundColor: C.background,
  },
  scroll: {
    padding: 20,
    paddingTop: 48,
    paddingBottom: 40,
  },
  header: {
    letterSpacing: -1,
    fontSize: 32,
    fontWeight: '800',
    color: C.accent,
    textAlign: 'center',
    marginBottom: 24,
  },
  cardRow: {
    flexDirection: 'row',
    marginBottom: 12,
    gap: 12,
  },
  card: {
    flex: 1,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  cardFull: {
    flex: 1,
  },
  cardLabel: {
    fontSize: 12,
    color: C.secondary,
    marginBottom: 4,
  },
  cardValue: {
    fontSize: 22,
    fontWeight: '700',
    color: C.text,
  },
  cardCaption: {
    fontSize: 11,
    marginTop: 2,
  },
  tie: { color: C.text },
  ahead: {
    color: C.success,
  },
  behind: {
    color: C.dangerText,
  },
  table: {
    marginTop: 16,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 24,
  },
  tableTitle: {
    color: C.accent,
    fontSize: 14,
    fontWeight: '700',
    padding: 10,
    backgroundColor: C.surface,
  },
  tableRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  tableHeader: {
    backgroundColor: C.selected,
  },
  tableHeaderText: {
    color: C.accent,
    fontWeight: '700',
  },
  tableCell: {
    flex: 1,
    padding: 8,
    fontSize: 13,
    color: C.text,
    textAlign: 'center',
  },
  closeBtn: {
    backgroundColor: C.accent,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  closeBtnText: {
    color: C.background,
    fontSize: 16,
    fontWeight: '800',
  },
});
