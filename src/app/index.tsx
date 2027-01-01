import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { ComponentProps, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Stop,
} from 'react-native-svg';

import { useDevice, usePresetCards, useSetpoint } from '@/hooks/use-chamber';
import { usePower } from '@/hooks/use-power';
import type { ChamberMode } from '@/lib/chamber-socket';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const MIN = 10;
const MAX = 30;
const START_ANGLE = -135; // bottom-left of the gauge (degrees from 12 o'clock, clockwise)
const END_ANGLE = 135; // bottom-right of the gauge
const SWEEP = END_ANGLE - START_ANGLE;

const BLUE = ['#4f9dff', '#86e6ff'] as const;

// Maps 1:1 onto the firmware's mode:auto|cool|heat|off commands.
const MODES: { key: ChamberMode; label: string; icon: IconName }[] = [
  { key: 'auto', label: 'AUTO', icon: 'autorenew' },
  { key: 'cool', label: 'COOL', icon: 'snowflake' },
  { key: 'heat', label: 'HEAT', icon: 'fire' },
  { key: 'off', label: 'OFF', icon: 'power' },
];

const fmt = (v: number | null | undefined, unit: string) =>
  v === null || v === undefined ? '--' : `${Math.round(v)}${unit}`;

const SLIDE_FROM = 120; // how far right (px) a preset card starts before sliding in
const STAGGER = 110; // ms between cards that enter in the same scroll

// ── Temperature dial ──────────────────────────────────────────────────────
function Dial({
  w,
  temp,
  on,
  onChange,
}: {
  w: number;
  temp: number;
  on: boolean;
  onChange: (t: number) => void;
}) {
  const h = w * 0.86;
  const cx = w / 2;
  const cy = w * 0.44;
  const arcR = w * 0.3;
  const stroke = w * 0.08;
  const innerR = w * 0.235;
  const angle = START_ANGLE + ((temp - MIN) / (MAX - MIN)) * SWEEP;

  const polar = (r: number, deg: number) => {
    const t = ((deg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
  };
  const arc = (from: number, to: number) => {
    const s = polar(arcR, from);
    const e = polar(arcR, to);
    return `M ${s.x} ${s.y} A ${arcR} ${arcR} 0 ${to - from > 180 ? 1 : 0} 1 ${e.x} ${e.y}`;
  };

  // Drag anywhere on the dial: finger angle -> temperature (clamped to 10–30° across full 270° gauge)
  const pan = useMemo(() => {
    const update = (e: GestureResponderEvent) => {
      if (!on) return;
      const { locationX: x, locationY: y } = e.nativeEvent;
      let deg = (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI;
      deg = Math.max(START_ANGLE, Math.min(END_ANGLE, deg));
      onChange(Math.round(MIN + ((deg - START_ANGLE) / SWEEP) * (MAX - MIN)));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: update,
      onPanResponderMove: update,
    });
  }, [cx, cy, on, onChange]);

  const ticks = Array.from({ length: 17 }, (_, i) => -128 + i * 16).filter((d) => d !== 0);
  const innerEdge = arcR - stroke / 2;
  const tip = polar(innerEdge + w * 0.012, angle);
  const left = polar(innerEdge - w * 0.012, angle - 3.5);
  const right = polar(innerEdge - w * 0.012, angle + 3.5);
  const label = { color: '#8a8a94', fontSize: Math.round(w * 0.04), position: 'absolute' as const };
  const minPos = polar(w * 0.42, START_ANGLE);
  const maxPos = polar(w * 0.42, END_ANGLE);

  return (
    <View style={{ width: w, height: h, opacity: on ? 1 : 0.35 }} {...pan.panHandlers}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={w} height={h}>
          <Defs>
            <SvgLinearGradient
              id="arc"
              gradientUnits="userSpaceOnUse"
              x1={cx}
              y1={cy - arcR}
              x2={cx - arcR * 0.4}
              y2={cy + arcR * 0.75}
            >
              <Stop offset="0" stopColor="#6f5cff" />
              <Stop offset="0.45" stopColor="#c457ff" />
              <Stop offset="1" stopColor="#c457ff" stopOpacity="0" />
            </SvgLinearGradient>
            <RadialGradient id="knob" cx="50%" cy="38%" r="70%">
              <Stop offset="0" stopColor="#ffffff" />
              <Stop offset="1" stopColor="#eef0f5" />
            </RadialGradient>
          </Defs>

          {ticks.map((deg) => {
            const a = polar(w * 0.372, deg);
            const b = polar(w * 0.392, deg);
            return (
              <Line
                key={deg}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={deg <= angle ? '#8a8f9c' : '#d4d7de'}
                strokeWidth={2}
                strokeLinecap="round"
              />
            );
          })}

          <Path d={arc(START_ANGLE, END_ANGLE)} stroke="#eceef3" strokeWidth={stroke} fill="none" />
          {angle > START_ANGLE && (
            <Path d={arc(START_ANGLE, angle)} stroke="url(#arc)" strokeWidth={stroke} fill="none" />
          )}
          <Polygon points={`${tip.x},${tip.y} ${left.x},${left.y} ${right.x},${right.y}`} fill="#9aa0ad" />

          <Circle cx={cx} cy={cy} r={innerR + w * 0.03} fill="#f3f4f8" />
          <Circle cx={cx} cy={cy} r={innerR} fill="url(#knob)" stroke="#e3e6ed" strokeWidth={1} />
        </Svg>
      </View>

      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Text style={[label, { left: minPos.x - 16, top: minPos.y - 6 }]}>10°</Text>
        <Text style={[label, { left: maxPos.x - 10, top: maxPos.y - 6 }]}>30°</Text>
        <Text style={[label, { left: 0, right: 0, textAlign: 'center', top: cy - w * 0.4 - 10 }]}>20°</Text>

        <View
          style={{
            position: 'absolute',
            left: cx - innerR,
            top: cy - innerR,
            width: innerR * 2,
            height: innerR * 2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#111', fontSize: w * 0.15, fontWeight: '600', letterSpacing: -1 }}>{temp}°</Text>
          <Text style={{ color: '#8b8b95', fontSize: w * 0.043 }}>Temperature</Text>
        </View>
      </View>
    </View>
  );
}

// ── Small stat pill under the dial ────────────────────────────────────────
function Stat({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statIcon}>
        <MaterialCommunityIcons name={icon} size={24} color="#1d2433" />
      </View>
      <View>
        <Text style={styles.statValue}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </View>
    </View>
  );
}

// ── Screen ────────────────────────────────────────────────────────────────
export default function HomeScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const w = Math.min(width, 480);

  const { on } = usePower();
  const { status, connected, setMode, openDoor, closeDoor, acknowledge } = useDevice();
  const { temp, change } = useSetpoint();
  const { presets, activeId, select } = usePresetCards(change);

  const alertText = status?.fault
    ? 'Sensor fault — the Peltier is off'
    : status?.over
      ? 'Over the hard limit — everything is off'
      : status?.under
        ? 'Below the hard limit'
        : null;

  const barHeight = 72 + insets.bottom;

  // ── Scroll-triggered entrance for the preset cards ──────────────────────
  const progress = useRef(presets.map(() => new Animated.Value(0))).current;
  const revealed = useRef(new Set<number>()).current;
  const cardY = useRef<number[]>([]).current; // each card's y inside the list
  const listY = useRef(0); // the list's y inside the scroll content
  const scrollY = useRef(0);
  const viewportH = useRef(0);
  const reduceMotion = useRef(false);

  const reveal = useCallback(() => {
    if (!viewportH.current) return;
    // The tab bar floats over the bottom of the screen, so a card counts as
    // "in view" once its top clears the bar.
    const limit = scrollY.current + viewportH.current - barHeight - 12;
    let order = 0; // position within this batch -> staggered delay
    presets.forEach((_, i) => {
      const y = cardY[i];
      if (revealed.has(i) || y === undefined || listY.current + y > limit) return;
      revealed.add(i);
      if (reduceMotion.current) {
        progress[i].setValue(1);
        return;
      }
      Animated.timing(progress[i], {
        toValue: 1,
        duration: 520,
        delay: order * STAGGER,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      order += 1;
    });
  }, [barHeight, presets, progress, revealed, cardY]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotion.current = v;
      reveal();
    });
  }, [reveal]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
    reveal();
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      {/* Header */}
      <SafeAreaView edges={['top']} style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>ሰላም፣ ምስራቅ</Text>
        </View>
        <Pressable style={styles.space}>
          <Text style={styles.spaceText}>What&apos;s inside</Text>
          <MaterialCommunityIcons name="chevron-down" size={16} color="#9a9aa3" />
        </Pressable>
      </SafeAreaView>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: barHeight + 48 }}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onLayout={(e) => {
          viewportH.current = e.nativeEvent.layout.height;
          reveal();
        }}
      >
        {/* Temperature card */}
        <View style={{ width: w, alignSelf: 'center', paddingHorizontal: 16 }}>
          <View style={styles.dialCard}>
            <Dial w={w - 32} temp={temp} on={on && connected} onChange={change} />
            <Text style={styles.statusTitle}>Current Status</Text>
            <Text style={styles.statusNote} numberOfLines={1}>
              {status?.doing ?? 'Waiting for the chamber…'}
            </Text>
            <View style={styles.statRow}>
              <Stat icon="thermometer" value={fmt(status?.T, '°')} label="Temp" />
              <Stat icon="water" value={fmt(status?.RH, '%')} label="Humidity" />
            </View>
          </View>
        </View>

        {/* Modes */}
        <View style={styles.modes}>
          {MODES.map((m) => {
            const active = m.key === status?.mode;
            const inner = (
              <>
                <View style={[styles.modeIcon, active && { backgroundColor: '#fff' }]}>
                  <MaterialCommunityIcons name={m.icon} size={24} color="#1d2433" />
                </View>
                <Text style={[styles.modeLabel, active && { color: '#0d1b3e' }]}>{m.label}</Text>
              </>
            );
            return (
              <Pressable key={m.key} style={{ flex: 1 }} onPress={() => setMode(m.key)}>
                {active ? (
                  <LinearGradient colors={BLUE} style={styles.mode}>
                    {inner}
                  </LinearGradient>
                ) : (
                  <View style={[styles.mode, styles.modeIdle]}>{inner}</View>
                )}
              </Pressable>
            );
          })}
        </View>

        {/* Door: the servo is the only output the modes row cannot reach */}
        <View style={styles.doorRow}>
          <MaterialCommunityIcons
            name={status?.door === 'open' ? 'door-open' : 'door-closed'}
            size={20}
            color="#1d2433"
          />
          <Text style={styles.doorLabel}>Lid {status?.door ?? '--'}</Text>
          <View style={{ flex: 1 }} />
          <Pressable
            accessibilityRole="button"
            style={styles.doorBtn}
            onPress={openDoor}
            disabled={!connected}
          >
            <Text style={styles.doorBtnText}>Open</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={[styles.doorBtn, styles.doorBtnGhost]}
            onPress={closeDoor}
            disabled={!connected}
          >
            <Text style={[styles.doorBtnText, styles.doorBtnGhostText]}>Close</Text>
          </Pressable>
        </View>

        {/* Firmware alerts: sensor fault or a hard temperature limit */}
        {alertText && (
          <View style={styles.alert}>
            <MaterialCommunityIcons name="alert-outline" size={20} color="#b42318" />
            <Text style={styles.alertText}>{alertText}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={acknowledge}>
              <Text style={styles.alertAction}>Acknowledge</Text>
            </Pressable>
          </View>
        )}

        {/* Presets */}
        <Text style={styles.sectionTitle}>Product Preset</Text>
        <View
          style={styles.presets}
          onLayout={(e) => {
            listY.current = e.nativeEvent.layout.y;
            reveal();
          }}
        >
          {presets.map((p, i) => (
            <Animated.View
              key={p.id}
              onLayout={(e) => {
                cardY[i] = e.nativeEvent.layout.y;
                reveal();
              }}
              style={{
                opacity: progress[i],
                transform: [
                  { translateX: progress[i].interpolate({ inputRange: [0, 1], outputRange: [SLIDE_FROM, 0] }) },
                ],
              }}
            >
            <Pressable
              style={[styles.preset, activeId === p.id && styles.presetOn]}
              onPress={() => select(p.id)}
            >
              <View style={styles.thumb}>
                <Text style={{ fontSize: 30 }}>{p.emoji}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.presetName}>{p.name}</Text>
                <Text style={styles.presetNote}>{p.note}</Text>
              </View>
              <View style={styles.readout}>
                <Text style={styles.readoutText}>{p.temp}°</Text>
                <View style={styles.dot} />
                <Text style={styles.readoutText}>{p.humidity}%</Text>
              </View>
            </Pressable>
            </Animated.View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },

  header: { backgroundColor: '#fff', paddingHorizontal: 20, paddingBottom: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingTop: 10 },
  title: { fontSize: 20, fontWeight: '700', color: '#111' },
  space: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 10 },
  spaceText: { fontSize: 14, color: '#9a9aa3' },

  dialCard: {
    backgroundColor: '#fff',
    borderRadius: 32,
    paddingBottom: 16,
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#eceef3',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  statusTitle: { fontSize: 18, fontWeight: '600', color: '#111', paddingHorizontal: 16, marginBottom: 4 },
  statusNote: { fontSize: 13, color: '#6b6b75', paddingHorizontal: 16, marginBottom: 12 },
  statRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 16 },
  stat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 22,
    backgroundColor: '#f1f2f6',
  },
  statIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { color: '#111', fontSize: 20, fontWeight: '700' },
  statLabel: { color: '#6b6b75', fontSize: 14, marginTop: 1 },

  modes: { flexDirection: 'row', gap: 12, paddingHorizontal: 24, paddingTop: 22 },
  mode: {
    height: 108,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  modeIdle: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  modeIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f3f3f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeLabel: { fontSize: 15, fontWeight: '500', letterSpacing: 0.5, color: '#1d1d22' },

  doorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 22,
    marginHorizontal: 24,
  },
  doorLabel: { fontSize: 14, color: '#1d2433', fontWeight: '500' },
  doorBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 14, backgroundColor: '#1d2433' },
  doorBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  doorBtnGhost: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d4d7de' },
  doorBtnGhostText: { color: '#1d2433' },

  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 22,
    marginHorizontal: 20,
    padding: 14,
    borderRadius: 20,
    backgroundColor: '#fdecec',
    borderWidth: 1,
    borderColor: '#f6c9c9',
  },
  alertText: { flex: 1, fontSize: 13, color: '#7a1c1c' },
  alertAction: { fontSize: 13, fontWeight: '700', color: '#b42318' },

  sectionTitle: { fontSize: 22, fontWeight: '500', color: '#111', paddingHorizontal: 24, marginTop: 26 },
  presets: { gap: 12, paddingHorizontal: 20, marginTop: 14 },
  preset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 10,
    paddingRight: 24,
    minHeight: 76,
    borderRadius: 24,
    backgroundColor: '#f0f0f5',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  presetOn: { borderColor: '#5b9dff', backgroundColor: '#eaf2ff' },
  thumb: {
    width: 72,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetName: { fontSize: 20, fontWeight: '500', color: '#111' },
  presetNote: { fontSize: 13, color: '#333', marginTop: 2 },
  readout: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  readoutText: { fontSize: 24, fontWeight: '400', color: '#111' },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#14703c', marginBottom: 6 },
});