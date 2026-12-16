import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useAuthStore } from './src/stores/authStore';
import { useFriendStore } from './src/stores/friendStore';
import RunScreen from './src/screens/RunScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import FriendsScreen from './src/screens/FriendsScreen';
import LeaderboardScreen from './src/screens/LeaderboardScreen';
import AuthScreen from './src/screens/AuthScreen';
import CourseDraftModal from './src/components/CourseDraftModal';

const Tab = createBottomTabNavigator();

const TAB_ICONS = {
  Amis: 'people',
  Classement: 'trophy',
  Profil: 'person',
  Settings: 'settings',
};

export default function App() {
  const user = useAuthStore((s) => s.user);
  const initialize = useAuthStore((s) => s.initialize);
  const loadMe = useAuthStore((s) => s.loadMe);
  const [ready, setReady] = useState(false);
  const incomingCount = useFriendStore((s) => s.incoming.length);

  // Friend requests feed the tab badge; another account must not see them.
  useEffect(() => {
    if (user?.id) useFriendStore.getState().loadFriends();
    else useFriendStore.getState().reset();
  }, [user?.id]);

  // Restore any persisted session, then recover the profile from the JWT so
  // returning users stay signed in. `ready` tracks whether that check has finished.
  useEffect(() => {
    let mounted = true;
    (async () => {
      await initialize();
      await loadMe();
      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [initialize, loadMe]);

  let content;
  if (!ready) {
    content = (
      <SafeAreaView style={styles.center}>
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color="#111" />
      </SafeAreaView>
    );
  } else if (!user) {
    content = (
      <>
        <StatusBar style="dark" />
        <AuthScreen />
      </>
    );
  } else {
    content = (
      <NavigationContainer>
        <StatusBar style="dark" />
        <Tab.Navigator
          initialRouteName="Run"
          screenOptions={({ route }) => ({
            headerShown: true,
            tabBarActiveTintColor: '#111',
            tabBarInactiveTintColor: '#777',
            tabBarIcon: ({ color, size }) => {
              const icon = TAB_ICONS[route.name] || 'settings';
              return <Ionicons name={icon} size={size} color={color} />;
            },
          })}
        >
          <Tab.Screen
            name="Amis"
            component={FriendsScreen}
            options={{ tabBarBadge: incomingCount > 0 ? incomingCount : undefined }}
          />
          <Tab.Screen name="Classement" component={LeaderboardScreen} />
          {/* Main action, in the middle of the bar */}
          <Tab.Screen
            name="Run"
            component={RunScreen}
            options={{
              tabBarLabel: () => null,
              tabBarIcon: ({ focused }) => (
                <View style={[styles.runButton, focused && styles.runButtonFocused]}>
                  <Ionicons name="play" size={26} color="#fff" />
                </View>
              ),
            }}
          />
          <Tab.Screen name="Profil" component={ProfileScreen} />
          <Tab.Screen name="Settings" component={SettingsScreen} />
        </Tab.Navigator>
        <CourseDraftModal />
      </NavigationContainer>
    );
  }

  return (
    <SafeAreaProvider>
      {content}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  runButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#555',
  },
  runButtonFocused: {
    backgroundColor: '#1DB954',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
});
