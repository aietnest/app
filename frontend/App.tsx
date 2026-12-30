import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Platform, Alert, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Home as HomeIcon,
  Utensils as MessIcon,
  Wrench as CareIcon,
  History as HistoryIcon,
} from 'lucide-react-native';

import { colors } from './src/theme/colors';
import { HomeScreen } from './src/screens/HomeScreen';
import { MessScreen } from './src/screens/MessScreen';
import { GrievanceScreen } from './src/screens/GrievanceScreen';
import { LeaveScreen } from './src/screens/LeaveScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { AdminPortalScreen } from './src/screens/AdminPortalScreen';
import { DocumentScreen } from './src/screens/DocumentScreen';
import { StudentLoginScreen } from './src/screens/StudentLoginScreen';
import { SecureSessionService } from './src/services/secureSession';
import { StorageService } from './src/services/storage';
import { api } from './src/services/api';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function BottomTabNavigator() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.select({
    ios: Math.max(insets.bottom, 10),
    android: Math.max(insets.bottom, 10),
    default: 8,
  });
  const tabBarHeight = 56 + bottomPadding;

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarHideOnKeyboard: true,
        tabBarAllowFontScaling: false,
        tabBarStyle: [
          styles.tabBar,
          {
            height: tabBarHeight,
            paddingBottom: bottomPadding,
          },
        ],
        tabBarLabelStyle: styles.tabBarLabel,
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ color }) => <HomeIcon size={20} color={color} />,
        }}
      />
      <Tab.Screen
        name="MessTab"
        component={MessScreen}
        options={{
          tabBarLabel: 'Mess',
          tabBarIcon: ({ color }) => <MessIcon size={20} color={color} />,
        }}
      />
      <Tab.Screen
        name="GrievanceTab"
        component={GrievanceScreen}
        options={{
          tabBarLabel: 'Hostel Care',
          tabBarIcon: ({ color }) => <CareIcon size={20} color={color} />,
        }}
      />
      <Tab.Screen
        name="LeaveTab"
        component={LeaveScreen}
        options={{
          tabBarLabel: 'History',
          tabBarIcon: ({ color }) => <HistoryIcon size={20} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.warn('RootErrorBoundary caught error:', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <SafeAreaView style={styles.errorContainer}>
          <Text style={styles.errorTitle}>Application Error</Text>
          <Text style={styles.errorSubtitle}>
            {this.state.error?.message || 'An unexpected error occurred while loading.'}
          </Text>
          <TouchableOpacity style={styles.errorReloadButton} onPress={this.handleReload} activeOpacity={0.8}>
            <Text style={styles.errorReloadButtonText}>Reload App</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [studentAuthenticated, setStudentAuthenticated] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [showAdminBeforeLogin, setShowAdminBeforeLogin] = useState(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = SecureSessionService.onStudentUnauthorized(() => {
      void StorageService.clearUserCache();
      if (active) {
        setStudentAuthenticated(false);
        setOfflineMode(false);
      }
    });

    (async () => {
      try {
        const stored = await SecureSessionService.getStudentSession();
        if (active && stored) {
          const check = await api.verifyStudentSession();
          if (!active) return;
          if (check.ok || check.status === 0) {
            if (stored.profile?.usn) {
              await StorageService.hydrateSessionProfile(stored.profile, false);
            }
            setStudentAuthenticated(true);
            if (check.ok) {
              api.flushSyncQueue().catch(() => {});
            }
          } else {
            await SecureSessionService.clearStudentSession();
            await StorageService.clearUserCache();
          }
        }
      } finally {
        if (active) setAuthReady(true);
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let subscription: any = null;
    if (Platform.OS !== 'web') {
      try {
        ScreenCapture.preventScreenCaptureAsync?.().catch?.(() => {});
        subscription = ScreenCapture.addScreenshotListener?.(() => {
          Alert.alert(
            'Security Policy Notice',
            'Screenshots and screen recordings are strictly prohibited on AIETIVA for student privacy and gate pass security.'
          );
        });
      } catch (err) {
        console.warn('ScreenCapture init error:', err);
      }
    }

    // Web-level screenshot blocking (PrintScreen key and right-click)
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'PrintScreen' || (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'S'))) {
          e.preventDefault();
          Alert.alert('Screenshot Disabled', 'Screenshots are disabled for AIETIVA security passes.');
        }
      };
      window.addEventListener('keyup', handleKeyDown);
      return () => {
        try {
          if (subscription && typeof subscription.remove === 'function') {
            subscription.remove();
          }
        } catch {}
        window.removeEventListener('keyup', handleKeyDown);
      };
    }

    return () => {
      try {
        if (subscription && typeof subscription.remove === 'function') {
          subscription.remove();
        }
      } catch {}
    };
  }, []);

  return (
    <RootErrorBoundary>
      <SafeAreaProvider>
        <View style={styles.webBackdrop}>
          <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
            <StatusBar style="dark" />
            {!authReady ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC' }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ marginTop: 10, fontSize: 13, fontWeight: '600', color: colors.textSecondary }}>
                  Verifying secure session...
                </Text>
              </View>
            ) : !studentAuthenticated && !offlineMode ? (
              showAdminBeforeLogin ? (
                <AdminPortalScreen
                  navigation={{
                    canGoBack: () => true,
                    goBack: () => setShowAdminBeforeLogin(false),
                    navigate: () => setShowAdminBeforeLogin(false),
                  }}
                />
              ) : (
                <StudentLoginScreen
                  onAuthenticated={async (session) => {
                    await StorageService.hydrateSessionProfile(session.profile, true);
                    setOfflineMode(false);
                    setStudentAuthenticated(true);
                    api.flushSyncQueue().catch(() => {});
                  }}
                  onContinueOffline={() => setOfflineMode(true)}
                  onOpenAdminPortal={() => setShowAdminBeforeLogin(true)}
                />
              )
            ) : (
              <NavigationContainer>
                <Stack.Navigator screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="MainTabs" component={BottomTabNavigator} />
                  <Stack.Screen name="Profile" component={ProfileScreen} />
                  <Stack.Screen name="AdminPortal" component={AdminPortalScreen} />
                  <Stack.Screen name="Documents" component={DocumentScreen} />
                </Stack.Navigator>
              </NavigationContainer>
            )}
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    </RootErrorBoundary>
  );
}

const styles = StyleSheet.create({
  webBackdrop: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#F8FAFC' : '#FFFFFF',
    ...Platform.select({
      web: {
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
      },
      default: {},
    }),
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 1280 : '100%',
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      web: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 24,
        overflow: 'hidden',
        height: '100%',
      },
      default: {},
    }),
  },
  tabBar: {
    backgroundColor: '#FFFFFF',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingTop: 6,
    ...Platform.select({
      web: {
        maxWidth: 1280,
        width: '100%',
        alignSelf: 'center',
      },
      default: {},
    }),
  },
  tabBarLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
    textAlign: 'center',
  },
  tabBarItem: {
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
  },
  errorSubtitle: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  errorReloadButton: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  errorReloadButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
