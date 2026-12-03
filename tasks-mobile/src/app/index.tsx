import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { call, fmtDate, STATUS, Task, useAuth } from '../api';
import { Btn, C, Card, Chip, statusColor } from '../ui';

const TABS = [['active', 'Активные'], ['done', 'Выполнены'], ['all', 'Все']] as const;

export default function Tasks() {
  const { user } = useAuth(), router = useRouter();
  const [list, setList] = useState<Task[]>([]), [tab, setTab] = useState<string>('active'), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setList(await call<Task[]>('listTasks')); } catch (e: any) { Alert.alert('Ошибка', e.message); } finally { setBusy(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const shown = list.filter(t => tab === 'all' || (tab === 'done' ? t.status === 'done' : t.status === 'new' || t.status === 'in_progress'));
  const mgr = user.role === 'manager';
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', padding: 10, gap: 8 }}>
        {TABS.map(([k, n]) => (
          <Pressable key={k} onPress={() => setTab(k)} style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, backgroundColor: tab === k ? C.brand : '#fff' }}>
            <Text style={{ color: tab === k ? '#fff' : C.ink, fontWeight: '600' }}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        data={shown} keyExtractor={t => t.id} contentContainerStyle={{ padding: 10, paddingTop: 0 }}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />}
        ListEmptyComponent={<Text style={{ textAlign: 'center', color: C.sub, marginTop: 40 }}>Задач нет</Text>}
        renderItem={({ item: t }) => (
          <Pressable onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: C.ink, flex: 1, marginRight: 8 }}>{t.title}</Text>
                <Chip text={STATUS[t.status]} color={statusColor(t.status)} />
              </View>
              <Text style={{ color: C.sub, marginTop: 6 }}>{mgr ? t.assigneeName + ' · ' : ''}{t.due ? 'до ' + fmtDate(t.due) : fmtDate(t.created)}</Text>
              {t.problems > 0 ? <Text style={{ color: C.bad, marginTop: 4, fontWeight: '600' }}>Замечаний: {t.problems}</Text> : null}
            </Card>
          </Pressable>
        )}
      />
      <View style={{ padding: 10, flexDirection: 'row', gap: 8 }}>
        {mgr ? <Btn title="+ Задача" onPress={() => router.push('/new')} style={{ flex: 2 }} /> : null}
        {mgr ? <Btn title="Люди" kind="ghost" onPress={() => router.push('/people')} style={{ flex: 1 }} /> : null}
        {mgr ? <Btn title="Шаблоны" kind="ghost" onPress={() => router.push('/templates')} style={{ flex: 1 }} /> : null}
        <Btn title="Профиль" kind="ghost" onPress={() => router.push('/profile')} style={{ flex: 1 }} />
      </View>
    </View>
  );
}
