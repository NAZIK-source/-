import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import { call, useAuth } from '../api';
import { Btn, C, Field } from '../ui';

export default function Profile() {
  const { user, logout } = useAuth(), router = useRouter();
  const [pin, setPin] = useState(''), [busy, setBusy] = useState(false);
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.ink }}>{user.name}</Text>
      <Text style={{ color: C.sub, marginBottom: 20 }}>{user.login} · {user.role === 'manager' ? 'руководитель' : 'исполнитель'}</Text>
      <Field label="Новый PIN (4–8 цифр)" value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry />
      <Btn title="Сменить PIN" busy={busy} onPress={async () => {
        setBusy(true);
        try { await call('changePin', { pin }); setPin(''); Alert.alert('Готово', 'PIN изменён'); } catch (e: any) { Alert.alert('Ошибка', e.message); } finally { setBusy(false); }
      }} />
      <Btn title="Выйти" kind="danger" onPress={async () => { await logout(); router.dismissAll?.(); }} style={{ marginTop: 24 }} />
    </ScrollView>
  );
}
