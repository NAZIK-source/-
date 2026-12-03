import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthContext, call, setAuthLostHandler, store, User } from '../api';
import { Btn, C, Field } from '../ui';

function Login({ onDone }: { onDone: (u: User) => void }) {
  const ins = useSafeAreaInsets();
  const [url, setUrl] = useState(''), [login, setLogin] = useState(''), [pin, setPin] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { store.url().then(v => v && setUrl(v)); }, []);
  const go = async () => {
    setBusy(true);
    try {
      await store.setUrl(url.trim());
      const r = await call<{ token: string; user: User }>('login', { login, pin });
      await store.setToken(r.token);
      onDone(r.user);
    } catch (e: any) { Alert.alert('Не удалось войти', e.message); } finally { setBusy(false); }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: ins.top + 40 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 30, fontWeight: '700', color: C.ink, marginBottom: 4 }}>Задачи</Text>
        <Text style={{ color: C.sub, marginBottom: 24 }}>Alcity Stroy</Text>
        <Field label="Адрес сервера (…/exec)" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://script.google.com/macros/s/…/exec" />
        <Field label="Логин" value={login} onChangeText={setLogin} autoCapitalize="none" autoCorrect={false} />
        <Field label="PIN" value={pin} onChangeText={setPin} secureTextEntry keyboardType="number-pad" />
        <Btn title="Войти" onPress={go} busy={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Root() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const logout = useCallback(async () => { await store.setToken(null); setUser(null); }, []);
  useEffect(() => {
    setAuthLostHandler(() => setUser(null));
    (async () => {
      if (!(await store.token())) return setUser(null);
      try { setUser(await call<User>('me')); } catch { setUser(null); }
    })();
  }, []);
  if (user === undefined) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" /></View>;
  if (!user) return <Login onDone={setUser} />;
  return (
    <AuthContext.Provider value={{ user, logout }}>
      <Stack screenOptions={{ headerTitleAlign: 'center', contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Screen name="index" options={{ title: 'Задачи' }} />
        <Stack.Screen name="new" options={{ title: 'Новая задача' }} />
        <Stack.Screen name="people" options={{ title: 'Люди' }} />
        <Stack.Screen name="templates" options={{ title: 'Шаблоны' }} />
        <Stack.Screen name="profile" options={{ title: 'Профиль' }} />
        <Stack.Screen name="task/[id]" options={{ title: 'Задача' }} />
      </Stack>
    </AuthContext.Provider>
  );
}

export default function Layout() {
  return <SafeAreaProvider><StatusBar style="dark" /><Root /></SafeAreaProvider>;
}
