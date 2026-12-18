import { colors as C } from '../theme';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { selectCourseToRace } from '../services/raceCourse';
import { useAuthStore } from '../stores/authStore';
import { useCourseStore } from '../stores/courseStore';
import { useFriendStore } from '../stores/friendStore';
import FriendProfileModal from '../components/FriendProfileModal';
import { formatFriendCode } from '../utils/friendCode';
import { formatDuration } from '../utils/time';

// Latest notifications shown in "Activité"
const MAX_ACTIVITY = 5;

const ERRORS = {
  'User not found': 'Joueur introuvable.',
  'Already friends': 'Vous êtes déjà amis.',
  'Friend request already sent': 'Demande déjà envoyée.',
  'Friend request not found': "Cette demande n'existe plus.",
  'Friend not found': "Ce joueur n'est plus dans ta liste.",
};

function showError(error) {
  const message = error.status ? ERRORS[error.message] || error.message : 'Serveur injoignable, réessaie plus tard.';
  Alert.alert('Amis', message);
}

/**
 * Friends page: activity (friends who beat your ghost, with a revenge button),
 * share your friend code, search players by username or friend code, answer
 * received requests, cancel sent ones and manage the friends list.
 */
export default function FriendsScreen() {
  const navigation = useNavigation();
  const friendCode = useAuthStore((s) => s.user?.friendCode);
  const { friends, incoming, outgoing, results, loading, searching, notifications } = useFriendStore();
  const loadFriends = useFriendStore((s) => s.loadFriends);
  const loadNotifications = useFriendStore((s) => s.loadNotifications);
  const markNotificationsSeen = useFriendStore((s) => s.markNotificationsSeen);
  const search = useFriendStore((s) => s.search);
  const sendRequest = useFriendStore((s) => s.sendRequest);
  const accept = useFriendStore((s) => s.accept);
  const remove = useFriendStore((s) => s.remove);
  const [query, setQuery] = useState('');
  const [openFriend, setOpenFriend] = useState(null);

  // Opening the tab shows the notifications, so they are read
  useFocusEffect(
    useCallback(() => {
      loadFriends();
      loadNotifications().then(markNotificationsSeen);
    }, [loadFriends, loadNotifications, markNotificationsSeen])
  );

  // Search as you type, 300 ms after the last key
  useEffect(() => {
    const timer = setTimeout(() => search(query), 300);
    return () => clearTimeout(timer);
  }, [query, search]);

  const run = (action) => action().catch(showError);

  const handleRemoveFriend = (friend) => {
    Alert.alert('Retirer cet ami ?', friend.username, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: () => run(() => remove(friend.id)) },
    ]);
  };

  const renderResultAction = (user) => {
    switch (user.relation) {
      case 'friend':
        return (
          <SmallButton
            label="Voir"
            secondary
            onPress={() => setOpenFriend(friends.find((f) => f.id === user.id) || user)}
          />
        );
      case 'outgoing':
        return <Text style={styles.tag}>Envoyée</Text>;
      case 'incoming':
        return <SmallButton label="Accepter" onPress={() => run(() => accept(user.id))} />;
      default:
        return <SmallButton label="Ajouter" onPress={() => run(() => sendRequest(user.username))} />;
    }
  };

  // Race your own course again: it is in "Mes parcours", or fetched if not loaded
  const revenge = async (course) => {
    try {
      const full = useCourseStore.getState().getCourse(course.id) || (await api.getCourse(course.id)).course;
      if (selectCourseToRace(full)) navigation.navigate('Run');
    } catch (error) {
      Alert.alert('Revanche', error.status ? "Ce parcours n'existe plus." : 'Serveur injoignable, réessaie plus tard.');
    }
  };

  const shareCode = () => {
    Share.share({ message: `Ajoute-moi sur GeoRace ! Mon code ami : ${formatFriendCode(friendCode)}` });
  };

  // The friend page Modal stays outside the ScrollView: a Modal nested in a
  // ScrollView may not show on some platforms.
  return (
    <View style={styles.container}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {notifications.length > 0 ? (
          <>
            <Text style={[styles.section, styles.firstSection]}>Activité</Text>
            {notifications.slice(0, MAX_ACTIVITY).map((n) => (
              <View key={n.id} style={[styles.row, n.unread && styles.rowUnread]}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{n.user.username.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.name} numberOfLines={2}>{n.user.username} a battu ton fantôme</Text>
                  <Text style={styles.subtitle} numberOfLines={2}>
                    « {n.course.name} » · {formatDuration(n.durationMs)} contre {formatDuration(n.ghostMs)} ·{' '}
                    {new Date(n.createdAt).toLocaleDateString()}
                  </Text>
                </View>
                <SmallButton label="Revanche" onPress={() => revenge(n.course)} />
              </View>
            ))}
          </>
        ) : null}

        {friendCode ? (
          <View style={styles.codeCard}>
            <View style={styles.rowText}>
              <Text style={styles.codeLabel}>Mon code ami</Text>
              <Text style={styles.code} selectable>{formatFriendCode(friendCode)}</Text>
            </View>
            <SmallButton label="Partager" onPress={shareCode} />
          </View>
        ) : null}

        <TextInput
          style={styles.input}
          placeholder="Pseudo ou code ami"
          placeholderTextColor="#999"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searching ? <ActivityIndicator style={styles.spinner} color={C.accent} /> : null}
        {!searching && query.trim().length >= 2 && results.length === 0 ? (
          <Text style={styles.empty}>Aucun joueur trouvé.</Text>
        ) : null}
        {results.map((user) => (
          <Row key={user.id} name={user.username}>
            {renderResultAction(user)}
          </Row>
        ))}

        {incoming.length > 0 ? (
          <>
            <Text style={styles.section}>Demandes reçues ({incoming.length})</Text>
            {incoming.map((user) => (
              <Row key={user.id} name={user.username}>
                <SmallButton label="Accepter" onPress={() => run(() => accept(user.id))} />
                <SmallButton label="Refuser" secondary onPress={() => run(() => remove(user.id))} />
              </Row>
            ))}
          </>
        ) : null}

        {outgoing.length > 0 ? (
          <>
            <Text style={styles.section}>Demandes envoyées</Text>
            {outgoing.map((user) => (
              <Row key={user.id} name={user.username}>
                <SmallButton label="Annuler" secondary onPress={() => run(() => remove(user.id))} />
              </Row>
            ))}
          </>
        ) : null}

        <Text style={styles.section}>Mes amis ({friends.length})</Text>
        {loading && friends.length === 0 ? <ActivityIndicator style={styles.spinner} color={C.accent} /> : null}
        {!loading && friends.length === 0 ? (
          <Text style={styles.empty}>Pas encore d'amis. Cherche un joueur par son pseudo ou son code ami pour l'ajouter.</Text>
        ) : null}
        {friends.map((friend) => (
          <TouchableOpacity
            key={friend.id}
            onPress={() => setOpenFriend(friend)}
            onLongPress={() => handleRemoveFriend(friend)}
          >
            <Row name={friend.username} subtitle={`Amis depuis le ${new Date(friend.since).toLocaleDateString()}`}>
              <Ionicons name="chevron-forward" size={20} color={C.secondary} />
            </Row>
          </TouchableOpacity>
        ))}
        {friends.length > 0 ? (
          <Text style={styles.empty}>Appuie sur un ami pour voir ses parcours, appui long pour le retirer.</Text>
        ) : null}
      </ScrollView>

      <FriendProfileModal friend={openFriend} onClose={() => setOpenFriend(null)} />
    </View>
  );
}

function Row({ name, subtitle, children }) {
  return (
    <View style={styles.row}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function SmallButton({ label, onPress, secondary }) {
  return (
    <TouchableOpacity style={[styles.button, secondary && styles.buttonSecondary]} onPress={onPress}>
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 10,
  },
  codeCard: {
    backgroundColor: C.selected,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: C.accent,
    borderRadius: 16,
    padding: 14,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: C.secondary,
  },
  code: {
    fontSize: 22,
    fontWeight: '800',
    color: C.text,
    letterSpacing: 2,
    marginTop: 2,
  },
  input: {
    backgroundColor: C.surface,
    height: 48,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    fontSize: 15,
    color: C.text,
  },
  spinner: {
    marginVertical: 8,
  },
  section: {
    marginTop: 16,
    fontWeight: '600',
    color: C.text,
  },
  firstSection: {
    marginTop: 0,
  },
  rowUnread: {
    borderWidth: 1,
    borderColor: C.accent,
  },

  empty: {
    color: C.muted,
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: C.background,
    fontWeight: '800',
    fontSize: 16,
  },
  rowText: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: C.text,
  },
  subtitle: {
    fontSize: 12,
    color: C.secondary,
    marginTop: 2,
  },
  tag: {
    fontSize: 13,
    color: C.secondary,
  },
  button: {
    backgroundColor: C.accent,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonSecondary: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  buttonText: {
    color: C.background,
    fontWeight: '700',
    fontSize: 13,
  },
  buttonTextSecondary: {
    color: C.text,
  },
});
