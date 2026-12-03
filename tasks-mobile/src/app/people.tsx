import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { call, User } from '../api';
import { Btn, C, Card, Chip, Field } from '../ui';

export default function People() {
  const [list, setList] = useState<User[]>([]);
  const [f, setF] = useState({ login: '', name: '', pin: '', email: '', role: 'executor' as 'manager' | 'executor' }), [busy, setBusy] = useState(false);
  const load = useCallback(() => { call<User[]>('listUsers').then(setList).catch(e => Alert.alert('Ошибка', e.message)); }, []);
  useEffect(load, [load]);
  const save = async (u: Record<string, unknown>) => {
    setBusy(true);
    try { await call('saveUser', u); load(); return true; } catch (e: any) { Alert.alert('Ошибка', e.message); return false; } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
      {list.map(u => (
        <Card key={u.login}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600', color: C.ink, fontSize: 16 }}>{u.name}</Text>
              <Text style={{ color: C.sub }}>{u.login} · {u.role === 'manager' ? 'руководитель' : 'исполнитель'}</Text>
            </View>
            {!u.active ? <Chip text="отключён" color={C.sub} /> : null}
          </View>
          <Pressable onPress={() => save({ login: u.login, name: u.name, role: u.role, email: u.email, active: !u.active })}>
            <Text style={{ color: C.brand, marginTop: 8 }}>{u.active ? 'Отключить' : 'Включить'}</Text>
          </Pressable>
        </Card>
      ))}
      <Text style={{ fontWeight: '700', marginVertical: 10, color: C.ink }}>Добавить / изменить</Text>
      <Field label="Логин (латиница)" value={f.login} onChangeText={v => setF({ ...f, login: v })} autoCapitalize="none" />
      <Field label="Имя" value={f.name} onChangeText={v => setF({ ...f, name: v })} />
      <Field label="PIN (4–8 цифр; пусто — не менять)" value={f.pin} onChangeText={v => setF({ ...f, pin: v })} keyboardType="number-pad" />
      <Field label="Email (необязательно)" value={f.email} onChangeText={v => setF({ ...f, email: v })} autoCapitalize="none" keyboardType="email-address" />
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
        {(['executor', 'manager'] as const).map(r => (
          <Pressable key={r} onPress={() => setF({ ...f, role: r })} style={{ padding: 10, borderRadius: 16, borderWidth: 1, borderColor: f.role === r ? C.brand : C.line, backgroundColor: f.role === r ? C.brand : '#fff' }}>
            <Text style={{ color: f.role === r ? '#fff' : C.ink }}>{r === 'manager' ? 'Руководитель' : 'Исполнитель'}</Text>
          </Pressable>
        ))}
      </View>
      <Btn title="Сохранить" busy={busy} onPress={async () => { if (await save({ ...f, active: true })) setF({ login: '', name: '', pin: '', email: '', role: 'executor' }); }} />
    </ScrollView>
  );
}
