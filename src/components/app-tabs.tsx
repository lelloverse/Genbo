import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs } from 'expo-router';
import { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PowerProvider, usePower } from '@/hooks/use-power';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const BLUE = ['#4f9dff', '#86e6ff'] as const;
const GREY = ['#b9bcc4', '#dcdfe5'] as const;

const TAB_ICONS: Record<string, ComponentProps<typeof MaterialCommunityIcons>['name']> = {
  index: 'fridge-outline',
  explore: 'cog-outline',
};

function CustomTabBar({ state, emitter, navigateToTab, insets }: TabBarProps) {
  const { on, togglePower } = usePower();
  const barHeight = 72 + insets.bottom;

  const renderTab = (route: (typeof state.routes)[number], index: number) => {
    const isFocused = state.index === index;
    const iconName = TAB_ICONS[route.name] ?? 'circle-outline';

    const onPress = () => {
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!isFocused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };

    return (
      <Pressable
        key={route.key}
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        hitSlop={12}
        onPress={onPress}
      >
        <MaterialCommunityIcons name={iconName} size={30} color={isFocused ? '#111' : '#8e8e98'} />
      </Pressable>
    );
  };

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={[styles.bar, { height: barHeight, paddingBottom: insets.bottom }]}>
        {state.routes[0] && renderTab(state.routes[0], 0)}
        {state.routes[1] && renderTab(state.routes[1], 1)}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Toggle power"
        onPress={togglePower}
        style={[styles.fabRing, { bottom: barHeight - 40 }]}
      >
        <LinearGradient colors={on ? BLUE : GREY} style={styles.fab}>
          <MaterialCommunityIcons name="power" size={32} color="#fff" />
        </LinearGradient>
      </Pressable>
    </View>
  );
}

export default function AppTabs() {
  return (
    <PowerProvider>
      <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <CustomTabBar {...props} />}>
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="explore" options={{ title: 'Settings' }} />
      </Tabs>
    </PowerProvider>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  bar: {
    backgroundColor: '#dcdcdf',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 40,
    paddingTop: 6,
  },
  fabRing: {
    position: 'absolute',
    left: '50%',
    marginLeft: -40,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  fab: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
