import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type FoodCategory = 'produce' | 'protein';

const FOODS: { id: string; name: string; emoji: string; category: FoodCategory; humidity: number }[] = [
  { id: 'cabbage', name: 'Cabbage', emoji: '🥬', category: 'produce', humidity: 95 },
  { id: 'chicken', name: 'Chicken', emoji: '🍗', category: 'protein', humidity: 75 },
  { id: 'meat', name: 'Meat', emoji: '🥩', category: 'protein', humidity: 75 },
  { id: 'egg', name: 'Egg', emoji: '🥚', category: 'protein', humidity: 70 },
  { id: 'broccoli', name: 'Broccoli', emoji: '🥦', category: 'produce', humidity: 95 },
  { id: 'corn', name: 'Corn', emoji: '🌽', category: 'produce', humidity: 90 },
  { id: 'carrot', name: 'Carrot', emoji: '🥕', category: 'produce', humidity: 95 },
  { id: 'sweet-potato', name: 'Sweet Potato', emoji: '🍠', category: 'produce', humidity: 85 },
  { id: 'lettuce', name: 'Lettuce', emoji: '🌿', category: 'produce', humidity: 95 },
];

const TOTAL_PRODUCE = FOODS.filter((f) => f.category === 'produce').length;
const TOTAL_PROTEIN = FOODS.filter((f) => f.category === 'protein').length;

const TRACK_H = 170;

export default function SettingsScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const cw = Math.min(width, 480);
  const tile = (cw - 40 - 24) / 3; // 20px side padding, 12px gaps
  const tabBarHeight = 72 + insets.bottom; // matches the custom tab bar in app-tabs.tsx

  const [picked, setPicked] = useState<string[]>(['meat', 'egg', 'lettuce']);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const bars = useMemo(() => {
    const selected = FOODS.filter((f) => picked.includes(f.id));
    const count = selected.length;
    const produceCount = selected.filter((f) => f.category === 'produce').length;
    const proteinCount = selected.filter((f) => f.category === 'protein').length;
    const avgHumidity =
      count === 0 ? 0 : Math.round(selected.reduce((sum, f) => sum + f.humidity, 0) / count);

    return [
      { label: 'Freshness', pct: count === 0 ? 0 : Math.min(96, 78 + count * 2), color: '#22c55e' },
      { label: 'Humidity', pct: avgHumidity, color: '#3b82f6' },
      { label: 'Produce', pct: Math.round((produceCount / TOTAL_PRODUCE) * 100), color: '#86a233' },
      { label: 'Proteins', pct: Math.round((proteinCount / TOTAL_PROTEIN) * 100), color: '#d97706' },
      { label: 'Capacity', pct: Math.round((count / FOODS.length) * 100), color: '#ff7a1a' },
    ];
  }, [picked]);

  const colW = (cw - 32 - 40) / bars.length; // card margin 16, card padding 20

  // Bars animate smoothly whenever the fridge inventory changes
  const [animValues] = useState(() => Array.from({ length: 5 }, () => new Animated.Value(0)));
  useEffect(() => {
    Animated.stagger(
      70,
      animValues.map((v, i) =>
        Animated.timing(v, {
          toValue: bars[i].pct / 100,
          duration: 500,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ),
    ).start();
  }, [animValues, bars]);

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: tabBarHeight + 48 }}
      >
        <View style={{ width: cw, alignSelf: 'center' }}>
          {/* Header */}
          <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
            <Text style={styles.title}>What’s inside the Fridge?</Text>
            <Text style={styles.subtitle}>Manage your inventory</Text>
          </View>

          {/* Inventory grid */}
          <View style={styles.grid}>
            {FOODS.map((f) => {
              const on = picked.includes(f.id);
              return (
                <Pressable
                  key={f.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => toggle(f.id)}
                  style={({ pressed }) => [
                    styles.tile,
                    { width: tile, height: tile },
                    on && styles.tileOn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.emoji}>{f.emoji}</Text>
                  <Text style={[styles.tileLabel, on && styles.tileLabelOn]} numberOfLines={1}>
                    {f.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Freshness balance */}
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <View style={styles.eyebrow}>
                <MaterialCommunityIcons name="fridge-outline" size={16} color="#8e8e98" />
                <Text style={styles.eyebrowText}>Storage breakdown</Text>
              </View>
              <Text style={styles.countBadge}>
                {picked.length}/{FOODS.length} items
              </Text>
            </View>
            <Text style={styles.cardTitle}>Freshness balance</Text>

            <View style={styles.bars}>
              {bars.map((b, i) => (
                <View key={b.label} style={{ width: colW, alignItems: 'center' }}>
                  <View style={[styles.track, { width: colW - 12 }]}>
                    <Animated.View
                      style={[
                        styles.fill,
                        {
                          backgroundColor: b.color,
                          height: animValues[i].interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, TRACK_H],
                          }),
                        },
                      ]}
                    >
                      {b.pct >= 16 && <Text style={styles.pct}>{b.pct}%</Text>}
                    </Animated.View>
                  </View>
                  <Text style={styles.barLabel} numberOfLines={1} adjustsFontSizeToFit>
                    {b.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f4f4f7' },

  header: { paddingHorizontal: 20, paddingBottom: 28 },
  title: { fontSize: 28, fontWeight: '400', color: '#111', letterSpacing: -0.3 },
  subtitle: { fontSize: 16, color: '#222', marginTop: 6 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 20 },
  tile: {
    borderRadius: 28,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  tileOn: {
    backgroundColor: '#e4f1b8',
    borderColor: '#b5d268',
    shadowOpacity: 0,
    elevation: 0,
  },
  emoji: { fontSize: 42 },
  tileLabel: { fontSize: 14, color: '#333' },
  tileLabelOn: { fontWeight: '700', color: '#111' },

  card: {
    marginHorizontal: 16,
    marginTop: 24,
    padding: 20,
    borderRadius: 28,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrowText: { fontSize: 14, color: '#6b6b75' },
  countBadge: { fontSize: 13, fontWeight: '600', color: '#6b6b75' },
  cardTitle: { fontSize: 24, fontWeight: '600', color: '#111', marginTop: 6, letterSpacing: -0.3 },

  bars: { flexDirection: 'row', marginTop: 28 },
  track: {
    height: TRACK_H,
    borderRadius: 22,
    backgroundColor: '#f4f0ef',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 12,
    overflow: 'hidden',
  },
  pct: { color: '#fff', fontSize: 14, fontWeight: '600' },
  barLabel: { marginTop: 10, fontSize: 12, color: '#777', textAlign: 'center' },
});