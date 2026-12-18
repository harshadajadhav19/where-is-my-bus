import React, { useEffect, useState } from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { COLORS } from './src/theme/colors';
import { User } from './src/types';
import { SplashScreen } from './src/screens/SplashScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RegisterScreen } from './src/screens/RegisterScreen';
import { StudentScreen } from './src/screens/StudentScreen';
import { StaffScreen } from './src/screens/StaffScreen';
import { ParentScreen } from './src/screens/ParentScreen';
import { DriverScreen } from './src/screens/DriverScreen';
import { CoordinatorScreen } from './src/screens/CoordinatorScreen';
import { AdminScreen } from './src/screens/AdminScreen';
import { api } from './src/services/api';
import { cleanupFcmOnLogout, initFcmForLoggedInUser } from './src/services/fcm';

type AppScreen = 'SPLASH' | 'LOGIN' | 'REGISTER' | 'DASHBOARD';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<AppScreen>('SPLASH');
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  useEffect(() => {
    api.warmup();
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    let cleanup: (() => void) | undefined;
    initFcmForLoggedInUser().then(unsub => {
      cleanup = unsub;
    });
    return () => {
      cleanup?.();
    };
  }, [currentUser]);

  const handleLoginSuccess = (user: User, token: string) => {
    api.setCurrentUser(user);
    api.setToken(token);
    setCurrentUser(user);
    setCurrentScreen('DASHBOARD');
  };

  const handleLogout = () => {
    api.logout().catch(() => null);
    cleanupFcmOnLogout();
    api.setCurrentUser(null);
    api.setToken(null);
    setCurrentUser(null);
    setCurrentScreen('LOGIN');
  };

  const renderDashboardByRole = () => {
    if (!currentUser) {
      return (
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          onNavigateRegister={() => setCurrentScreen('REGISTER')}
        />
      );
    }

    switch (currentUser.role) {
      case 'STUDENT':
        return <StudentScreen onLogout={handleLogout} />;
      case 'STAFF':
        return <StaffScreen onLogout={handleLogout} />;
      case 'PARENT':
        return <ParentScreen onLogout={handleLogout} />;
      case 'DRIVER':
        return <DriverScreen onLogout={handleLogout} />;
      case 'COORDINATOR':
        return <CoordinatorScreen onLogout={handleLogout} />;
      case 'ADMIN':
        return <AdminScreen onLogout={handleLogout} />;
      default:
        return <StudentScreen onLogout={handleLogout} />;
    }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />

        {currentScreen === 'SPLASH' && (
          <SplashScreen onContinue={() => setCurrentScreen('LOGIN')} />
        )}

        {currentScreen === 'LOGIN' && (
          <LoginScreen
            onLoginSuccess={handleLoginSuccess}
            onNavigateRegister={() => setCurrentScreen('REGISTER')}
          />
        )}

        {currentScreen === 'REGISTER' && (
          <RegisterScreen
            onRegisterSuccess={() => setCurrentScreen('LOGIN')}
            onNavigateLogin={() => setCurrentScreen('LOGIN')}
          />
        )}

        {currentScreen === 'DASHBOARD' && renderDashboardByRole()}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.white
  }
});
