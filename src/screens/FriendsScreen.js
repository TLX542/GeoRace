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
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../stores/authStore';
import { useFriendStore } from '../stores/friendStore';
import FriendProfileModal from '../components/FriendProfileModal';
import { formatFriendCode } from '../utils/friendCode';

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
 * Friends page: share your friend code, search players by username or friend
 * code, answer received requests, cancel sent ones and manage the friends list.
 */
export default function FriendsScreen() {
  const friendCode = useAuthStore((s) => s.user?.friendCode);
  const { friends, incoming, outgoing, results, loading, searching } = useFriendStore();
  const loadFriends = useFriendStore((s) => s.loadFriends);
  const search = useFriendStore((s) => s.search);
  const sendRequest = useFriendStore((s) => s.sendRequest);
  const accept = useFriendStore((s) => s.accept);
  const remove = useFriendStore((s) => s.remove);
  const [query, setQuery] = useState('');
  const [openFriend, setOpenFriend] = useState(null);

  useFocusEffect(
    useCallback(() => {
      loadFriends();
    }, [loadFriends])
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

  const shareCode = () => {
    Share.share({ message: `Ajoute-moi sur GeoRace ! Mon code ami : ${formatFriendCode(friendCode)}` });
  };

  // The friend page Modal stays outside the ScrollView: a Modal nested in a
  // ScrollView may not show on some platforms.
  return (
    <View style={styles.container}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
        {searching ? <ActivityIndicator style={styles.spinner} color="#111" /> : null}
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
        {loading && friends.length === 0 ? <ActivityIndicator style={styles.spinner} color="#111" /> : null}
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
              <Ionicons name="chevron-forward" size={20} color="#999" />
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
    backgroundColor: '#fff',
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 10,
  },
  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#1DB954',
    borderRadius: 12,
    padding: 14,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#666',
  },
  code: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111',
    letterSpacing: 2,
    marginTop: 2,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#111',
  },
  spinner: {
    marginVertical: 8,
  },
  section: {
    marginTop: 16,
    fontWeight: '600',
    color: '#333',
  },
  empty: {
    color: '#999',
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F6F6F6',
    borderRadius: 12,
    padding: 12,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1DB954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  rowText: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  subtitle: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  tag: {
    fontSize: 13,
    color: '#666',
  },
  button: {
    backgroundColor: '#1DB954',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonSecondary: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#DDD',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  buttonTextSecondary: {
    color: '#333',
  },
});
