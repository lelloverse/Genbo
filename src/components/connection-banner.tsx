import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChamberSocket } from '@/hooks/use-chamber';
import { connect, DEFAULT_HOST } from '@/lib/chamber-socket';

// Sits just above the custom tab bar (see app-tabs.tsx) so it never covers the
// scrolling content. Tapping it opens the address field; the firmware's IP is
// unknown until the phone is on the same Wi-Fi as the chamber.
export function ConnectionBanner() {
  const insets = useSafeAreaInsets();
  const { connected, message, host, status } = useChamberSocket();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(host || DEFAULT_HOST);

  const apply = () => {
    const next = draft.trim();
    connect(next.length > 0 ? next : DEFAULT_HOST);
    setEditing(false);
  };

  return (
    <View style={[styles.wrap, { bottom: 72 + insets.bottom + 10 }]} pointerEvents="box-none">
      {editing ? (
        <View style={styles.editor}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="192.168.1.42"
            placeholderTextColor="#9aa1ab"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={apply}
            style={styles.input}
          />
          <Pressable accessibilityRole="button" onPress={apply} style={styles.connect}>
            <Text style={styles.connectText}>Connect</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Chamber connection settings"
          onPress={() => {
            setDraft(host);
            setEditing(true);
          }}
          style={styles.pill}
        >
          <View style={[styles.dot, connected ? styles.dotOk : styles.dotOff]} />
          <Text style={styles.label} numberOfLines={1}>
            {connected ? `Chamber ${status?.ip ?? host}` : message}
          </Text>
          <MaterialCommunityIcons name="tune-variant" size={16} color="#5b6472" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotOk: { backgroundColor: '#22c55e' },
  dotOff: { backgroundColor: '#e5484d' },
  label: { flexShrink: 1, fontSize: 12, color: '#3d4450' },

  editor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    borderRadius: 18,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  input: {
    flex: 1,
    minWidth: 150,
    fontSize: 14,
    color: '#111',
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  connect: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#14703c',
  },
  connectText: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
