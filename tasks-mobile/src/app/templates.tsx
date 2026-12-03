import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import { call, Template } from '../api';
import { Btn, C, Card } from '../ui';

export default function Templates() {
  const [list, setList] = useState<Template[]>([]);
  const load = useCallback(() => { call<Template[]>('listTemplates').then(setList).catch(e => Alert.alert('Ошибка', e.message)); }, []);
  useEffect(load, [load]);
  const del = (t: Template) => Alert.alert('Удалить шаблон?', t.name, [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Удалить', style: 'destructive', onPress: async () => { try { await call('deleteTemplate', { id: t.id }); load(); } catch (e: any) { Alert.alert('Ошибка', e.message); } } },
  ]);
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }}>
      {list.map(t => (
        <Card key={t.id}>
          <Text style={{ fontWeight: '600', fontSize: 16, color: C.ink }}>{t.name}</Text>
          <Text style={{ color: C.sub, marginVertical: 4 }}>Пунктов: {t.items.length}</Text>
          <Btn title="Удалить" kind="ghost" onPress={() => del(t)} />
        </Card>
      ))}
      <Text style={{ color: C.sub, marginTop: 8 }}>Новые шаблоны пока создаются в таблице «Templates» (Google Sheets) или в веб-версии.</Text>
    </ScrollView>
  );
}
