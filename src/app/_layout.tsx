import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { ConnectionBanner } from '@/components/connection-banner';
import { connect, DEFAULT_HOST } from '@/lib/chamber-socket';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();

  // Open the LAN socket once for the whole app; the banner lets the user point
  // it at a different address if the chamber is not at its default host.
  useEffect(() => {
    connect(DEFAULT_HOST);
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <AppTabs />
      <ConnectionBanner />
    </ThemeProvider>
  );
}
