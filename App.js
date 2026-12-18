import { colors as C } from './src/theme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Modal, Text, Image, AppState, StyleSheet, View } from 'react-native';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useAuthStore } from './src/stores/authStore';
import { useFriendStore } from './src/stores/friendStore';
import HomeScreen from './src/screens/HomeScreen';
import {DemoProvider,DemoHome,DemoFriends,DemoRanking,DemoRun,DemoProfile,DemoBadge} from './src/screens/Demo';
import RunScreen from './src/screens/RunScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import FriendsScreen from './src/screens/FriendsScreen';
import LeaderboardScreen from './src/screens/LeaderboardScreen';
import AuthScreen from './src/screens/AuthScreen';
import CourseDraftModal from './src/components/CourseDraftModal';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: C.accent, background: C.background,
    card: C.background, border: C.border, text: C.text, notification: C.accent },
};

function RaceBrand() {
  return <Image source={require('./assets/georace.png')} resizeMode="contain"
    accessibilityLabel="GeoRace" style={{ width: 176, height: 50, marginRight: -36 }} />;
}

const Tab = createBottomTabNavigator();

const TAB_ICONS = {
  Amis: 'people',
  Classement: 'trophy',
  Profil: 'person',
  Accueil: 'home',
};

export default function App() {
  const user = useAuthStore((s) => s.user);
  const initialize = useAuthStore((s) => s.initialize);
  const loadMe = useAuthStore((s) => s.loadMe);
  const [demo,setDemo] = useState(false);
  const [ready, setReady] = useState(false);
  const friendsBadge = useFriendStore((s) => s.incoming.length + s.unreadNotifications);

  // Friend requests and notifications (a friend beat your ghost) feed the tab
  // badge; another account must not see them. Reloaded when the app comes back
  // to the foreground, since that is when a friend may have raced meanwhile.
  useEffect(() => {
    const friends = useFriendStore.getState();
    if (demo) return undefined;
    if (!user?.id) {
      friends.reset();
      return undefined;
    }
    const load = () => {
      friends.loadFriends();
      friends.loadNotifications();
    };
    load();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && load());
    return () => sub.remove();
  }, [user?.id,demo]);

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
        <StatusBar style="light" />
        <RaceBrand />
        <ActivityIndicator size="small" color={C.accent} />
      </SafeAreaView>
    );
  } else if (demo) {
    content = (
      <DemoProvider exit={()=>setDemo(false)}>
        <DemoBadge>{badge=><Tabs demo badge={badge} exit={()=>setDemo(false)}/>}</DemoBadge>
      </DemoProvider>
    );
  } else if (!user) {
    content = (
      <>
        <StatusBar style="light" />
        <SafeAreaView style={styles.centerAuth}><AuthScreen onDemo={()=>setDemo(true)} /></SafeAreaView>
      </>
    );
  } else {
    content = <Tabs key={user.id} badge={friendsBadge} onDemo={()=>setDemo(true)}/>;
  }

  return <SafeAreaProvider>{content}</SafeAreaProvider>;
}

function Tabs({demo=false,badge,onDemo,exit}) {
  const [settings,setSettings]=useState(false);
  return (
      <NavigationContainer theme={theme}>
        <StatusBar style="light" />
        <Tab.Navigator
          initialRouteName="Accueil"
          screenOptions={({ route }) => ({
            headerRight: demo ? () => (
              <Pressable onPress={exit} hitSlop={8} style={{paddingHorizontal:12,paddingVertical:10}}>
                <Text style={{color:C.accent,fontWeight:'700'}}>Quitter</Text>
              </Pressable>
            ) : undefined,
            headerTitleAlign: 'center',
            headerShadowVisible: false,
            headerTitleStyle: { fontWeight: '800', letterSpacing: -0.5, fontSize: 20 },
            tabBarActiveTintColor: C.accent,
            tabBarInactiveTintColor: C.secondary,
            tabBarBadgeStyle: { backgroundColor: C.accent, color: C.background },
            tabBarLabelStyle: { fontWeight: '600', fontSize: 11 },
            tabBarStyle: { borderTopColor: C.border, backgroundColor: C.background },
            tabBarIcon: ({ color, size, focused }) => {
              const icon = TAB_ICONS[route.name] || 'settings';
              return <Ionicons name={focused ? icon : icon + '-outline'} size={size} color={color} />;
            },
          })}
        >
          <Tab.Screen name="Accueil" options={{headerTitle:demo?'Démo':RaceBrand}}>
            {props=>demo ? <DemoHome {...props}/> : <HomeScreen {...props} onDemo={onDemo}/>}
          </Tab.Screen>
          <Tab.Screen
            name="Amis"
            component={demo ? DemoFriends : FriendsScreen}
            options={{ tabBarBadge: badge || undefined }}
          />
          {/* Main action, in the middle of the bar */}
          <Tab.Screen
            name="Run"
            component={demo ? DemoRun : RunScreen}
            options={{
              headerTitle: demo ? "Duel démo" : RaceBrand,
              tabBarAccessibilityLabel: 'Course',
              tabBarLabel: () => null,
              tabBarIcon: ({ focused }) => (
                <View style={[styles.runButton, focused && styles.runButtonFocused]}>
                  <Ionicons name="play" size={23} color={focused ? C.background : C.accent} />
                </View>
              ),
            }}
          />
          <Tab.Screen name="Classement" component={demo ? DemoRanking : LeaderboardScreen}/>
          <Tab.Screen name="Profil" component={demo ? DemoProfile : ProfileScreen}
            options={demo ? {} : {headerRight:()=>(
              <Pressable accessibilityLabel="Réglages" onPress={()=>setSettings(true)} style={{padding:12}}>
                <Ionicons name="settings-outline" size={23} color={C.text}/>
              </Pressable>
            )}}/>
        </Tab.Navigator>
        {!demo && <CourseDraftModal />}
        {settings && (
          <Modal visible animationType="slide" onRequestClose={()=>setSettings(false)}>
            <SafeAreaView style={styles.centerAuth}>
              <Pressable style={{padding:18}} onPress={()=>setSettings(false)}>
                <Text style={{color:C.accent,fontWeight:'700'}}>‹  Retour au profil</Text>
              </Pressable>
              <SettingsScreen/>
            </SafeAreaView>
          </Modal>
        )}
      </NavigationContainer>
    );
}

const styles = StyleSheet.create({
  runButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.selected,
  },
  runButtonFocused: {
    backgroundColor: C.accent,
  },
  centerAuth: { flex: 1, backgroundColor: C.background },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.background,
  },
});
