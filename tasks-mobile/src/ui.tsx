import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';

export const C = { bg: '#f3f5f8', card: '#fff', ink: '#1b2430', sub: '#6b7785', line: '#e1e6ec', brand: '#1f6feb', ok: '#1a9e5c', bad: '#d93a3a', warn: '#e08a00' };

export function Btn({ title, onPress, kind = 'primary', busy, disabled, style }: { title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'ok'; busy?: boolean; disabled?: boolean; style?: ViewStyle }) {
  const bg = kind === 'primary' ? C.brand : kind === 'danger' ? C.bad : kind === 'ok' ? C.ok : 'transparent';
  const fg = kind === 'ghost' ? C.brand : '#fff';
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} style={[s.btn, { backgroundColor: bg, opacity: busy || disabled ? 0.55 : 1, borderWidth: kind === 'ghost' ? 1 : 0, borderColor: C.brand }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnT, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}
export function Field(p: TextInputProps & { label?: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {p.label ? <Text style={s.label}>{p.label}</Text> : null}
      <TextInput placeholderTextColor="#9aa5b1" {...p} style={[s.input, p.multiline && { height: 90, textAlignVertical: 'top' }, p.style]} />
    </View>
  );
}
export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) { return <View style={[s.card, style]}>{children}</View>; }
export function Chip({ text, color }: { text: string; color: string }) {
  return <View style={{ backgroundColor: color + '22', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color, fontSize: 12, fontWeight: '600' }}>{text}</Text></View>;
}
export const statusColor = (st: string) => (st === 'done' ? C.ok : st === 'in_progress' ? C.warn : st === 'cancelled' ? C.sub : C.brand);

const s = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginVertical: 4 },
  btnT: { fontSize: 16, fontWeight: '600' },
  label: { fontSize: 13, color: C.sub, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.ink },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.line },
});
