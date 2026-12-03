import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { call, Template, User } from '../api';
import { Btn, C, Field } from '../ui';

function Pick<T extends { key: string; name: string }>({ label, items, value, onChange }: { label: string; items: T[]; value: string; onChange: (k: string) => void }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 13, color: C.sub, marginBottom: 6 }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {items.map(i => (
          <Pressable key={i.key} onPress={() => onChange(i.key)} style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: value === i.key ? C.brand : C.line, backgroundColor: value === i.key ? C.brand : '#fff' }}>
            <Text style={{ color: value === i.key ? '#fff' : C.ink }}>{i.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function NewTask() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]), [tpls, setTpls] = useState<Template[]>([]);
  const [title, setTitle] = useState(''), [desc, setDesc] = useState(''), [asg, setAsg] = useState(''), [tpl, setTpl] = useState(''), [due, setDue] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    call<User[]>('listUsers').then(u => setUsers(u.filter(x => x.active))).catch(e => Alert.alert('Ошибка', e.message));
    call<Template[]>('listTemplates').then(setTpls).catch(() => {});
  }, []);
  const save = async () => {
    let dueMs = 0;
    if (due.trim()) {
      const m = due.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
      if (!m) return Alert.alert('Срок', 'Формат: ДД.ММ.ГГГГ ЧЧ:ММ');
      dueMs = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 18), +(m[5] || 0)).getTime();
    }
    setBusy(true);
    try { await call('createTask', { title, desc, assignee: asg, templateId: tpl || undefined, due: dueMs || undefined }); router.back(); }
    catch (e: any) { Alert.alert('Ошибка', e.message); } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
      <Field label="Название" value={title} onChangeText={setTitle} />
      <Field label="Техническое задание" value={desc} onChangeText={setDesc} multiline />
      <Pick label="Исполнитель" items={users.map(u => ({ key: u.login, name: u.name }))} value={asg} onChange={setAsg} />
      <Pick label="Чек-лист" items={[{ key: '', name: 'Без чек-листа' }, ...tpls.map(t => ({ key: t.id, name: t.name }))]} value={tpl} onChange={setTpl} />
      <Field label="Срок (ДД.ММ.ГГГГ ЧЧ:ММ, необязательно)" value={due} onChangeText={setDue} />
      <Btn title="Создать" onPress={save} busy={busy} />
    </ScrollView>
  );
}
