import { Image } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Signature from 'react-native-signature-canvas';
import { Answer, call, fmtDate, Item, photoUrl, STATUS, Task, useAuth } from '../../api';
import { Btn, C, Card, Chip, Field, statusColor } from '../../ui';

async function takePhoto(): Promise<string | null> {
  const choose = await new Promise<'cam' | 'lib' | null>(res => Alert.alert('Фото', 'Откуда взять снимок?', [
    { text: 'Камера', onPress: () => res('cam') }, { text: 'Галерея', onPress: () => res('lib') }, { text: 'Отмена', style: 'cancel', onPress: () => res(null) },
  ], { onDismiss: () => res(null) }));
  if (!choose) return null;
  const perm = choose === 'cam' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) { Alert.alert('Нет доступа', 'Разрешите доступ в настройках телефона'); return null; }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
  const r = choose === 'cam' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const out = await ImageManipulator.manipulateAsync(a.uri, a.width > 1280 ? [{ resize: { width: 1280 } }] : [], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  return 'data:image/jpeg;base64,' + out.base64;
}

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth(), router = useRouter();
  const [t, setT] = useState<Task | null>(null), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [ans, setAns] = useState<Record<number, Answer>>({}), [photos, setPhotos] = useState<Record<number, string>>({});
  const [sign, setSign] = useState(''), [signOpen, setSignOpen] = useState(false);
  const mgr = user.role === 'manager';

  const load = useCallback(async () => {
    try { setT(await call<Task>('getTask', { id })); } catch (e: any) { Alert.alert('Ошибка', e.message); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, back = false) => {
    setBusy(true);
    try { await fn(); if (back) router.back(); else await load(); } catch (e: any) { Alert.alert('Ошибка', e.message); } finally { setBusy(false); }
  };
  const setA = (i: number, p: Answer) => setAns(a => ({ ...a, [i]: { ...a[i], ...p } }));

  const submit = () => act(async () => {
    await call('submitReport', { id, answers: ans, photos, sign });
  });

  if (loading || !t) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" /></View>;
  const items: Item[] = t.items || [];
  const mine = t.assignee === user.login;
  const canFill = t.status === 'in_progress' && (mine || mgr);
  let lastGroup = '';

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t.title.length > 24 ? t.title.slice(0, 22) + '…' : t.title }} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: C.ink, flex: 1, marginRight: 8 }}>{t.title}</Text>
          <Chip text={STATUS[t.status]} color={statusColor(t.status)} />
        </View>
        <Text style={{ color: C.sub, marginTop: 6 }}>Исполнитель: {t.assigneeName}</Text>
        {t.due ? <Text style={{ color: C.sub }}>Срок: {fmtDate(t.due)}</Text> : null}
        {t.desc ? <Text style={{ marginTop: 10, color: C.ink, fontSize: 15 }}>{t.desc}</Text> : null}
      </Card>

      {t.status === 'new' && (mine || mgr) ? <Btn title="Приступить к работе" busy={busy} onPress={() => act(() => call('setStatus', { id, status: 'in_progress' }))} /> : null}

      {canFill && items.length === 0 ? <Text style={{ color: C.sub, marginVertical: 8 }}>У задачи нет чек-листа — отправьте отчёт с подписью.</Text> : null}

      {canFill ? items.map((it, i) => {
        const a = ans[i] || {};
        const head = it.group && it.group !== lastGroup ? <Text key={'g' + i} style={{ fontWeight: '700', color: C.sub, marginTop: 10, marginBottom: 6 }}>{it.group}</Text> : null;
        lastGroup = it.group || lastGroup;
        return (
          <View key={i}>
            {head}
            <Card>
              <Text style={{ color: C.ink, fontSize: 15, marginBottom: 8 }}>{it.name}{it.required === false ? '' : ' *'}</Text>
              {it.type === 'check' ? (
                <>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn title="ОК" kind={a.s === 'ok' ? 'ok' : 'ghost'} onPress={() => setA(i, { s: 'ok' })} style={{ flex: 1 }} />
                    <Btn title="Нет" kind={a.s === 'bad' ? 'danger' : 'ghost'} onPress={() => setA(i, { s: 'bad' })} style={{ flex: 1 }} />
                  </View>
                  {a.s === 'bad' ? <Field placeholder="Опишите проблему" value={a.c || ''} onChangeText={v => setA(i, { c: v })} /> : null}
                </>
              ) : null}
              {it.type === 'number' ? <Field keyboardType="numeric" value={a.v === undefined ? '' : String(a.v)} onChangeText={v => setA(i, { v: v.replace(',', '.') })} /> : null}
              {it.type === 'text' ? <Field multiline value={String(a.v ?? '')} onChangeText={v => setA(i, { v })} /> : null}
              {it.type === 'photo' ? (
                <>
                  {photos[i] ? <Image source={{ uri: photos[i] }} style={{ width: '100%', height: 200, borderRadius: 10, marginBottom: 8 }} resizeMode="cover" /> : null}
                  <Btn title={photos[i] ? 'Переснять' : 'Сделать фото'} kind="ghost" onPress={async () => { const p = await takePhoto(); if (p) setPhotos(x => ({ ...x, [i]: p })); }} />
                </>
              ) : null}
            </Card>
          </View>
        );
      }) : null}

      {canFill ? (
        <Card>
          <Text style={{ color: C.ink, marginBottom: 8 }}>Подпись *</Text>
          {sign ? <Image source={{ uri: sign }} style={{ width: '100%', height: 120, backgroundColor: '#fff' }} resizeMode="contain" /> : null}
          <Btn title={sign ? 'Расписаться заново' : 'Поставить подпись'} kind="ghost" onPress={() => setSignOpen(true)} />
        </Card>
      ) : null}
      {canFill ? <Btn title="Отправить отчёт" kind="ok" busy={busy} onPress={submit} /> : null}

      {t.status === 'done' && t.report ? (
        <>
          <Text style={{ fontWeight: '700', color: C.ink, marginVertical: 8 }}>Отчёт · {fmtDate(t.doneAt)}</Text>
          {items.map((it, i) => {
            const a = t.report!.answers[String(i)];
            if (!a) return null;
            return (
              <Card key={i}>
                <Text style={{ color: C.sub, marginBottom: 4 }}>{it.name}</Text>
                {a.s ? <Text style={{ color: a.s === 'ok' ? C.ok : C.bad, fontWeight: '700' }}>{a.s === 'ok' ? 'ОК' : 'НЕТ: ' + (a.c || '')}</Text> : null}
                {a.v !== undefined ? <Text style={{ color: C.ink, fontSize: 16 }}>{String(a.v)}</Text> : null}
                {a.photo ? <Image source={{ uri: photoUrl(a.photo) }} style={{ width: '100%', height: 220, borderRadius: 10 }} resizeMode="cover" /> : null}
              </Card>
            );
          })}
          {t.report.sign ? <Card><Text style={{ color: C.sub }}>Подпись</Text><Image source={{ uri: photoUrl(t.report.sign) }} style={{ width: '100%', height: 120 }} resizeMode="contain" /></Card> : null}
          {mgr && t.folder ? <Btn title="Папка с фото на Диске" kind="ghost" onPress={() => Linking.openURL(t.folder!)} /> : null}
        </>
      ) : null}

      {mgr && t.status !== 'cancelled' && t.status !== 'done' ? <Btn title="Отменить задачу" kind="ghost" onPress={() => act(() => call('setStatus', { id, status: 'cancelled' }))} /> : null}
      {mgr && t.status === 'cancelled' ? <Btn title="Вернуть в работу" kind="ghost" onPress={() => act(() => call('setStatus', { id, status: 'new' }))} /> : null}
      {mgr ? <Btn title="Удалить" kind="danger" onPress={() => Alert.alert('Удалить задачу?', t.title, [{ text: 'Отмена', style: 'cancel' }, { text: 'Удалить', style: 'destructive', onPress: () => act(() => call('deleteTask', { id }), true) }])} /> : null}

      <Modal visible={signOpen} animationType="slide" onRequestClose={() => setSignOpen(false)}>
        <View style={{ flex: 1, paddingTop: 50, backgroundColor: '#fff' }}>
          <Signature
            onOK={(img: string) => { setSign(img); setSignOpen(false); }}
            onEmpty={() => Alert.alert('Подпись', 'Распишитесь в поле')}
            descriptionText="" clearText="Очистить" confirmText="Готово" webStyle=".m-signature-pad--footer{display:block}" />
          <Pressable onPress={() => setSignOpen(false)} style={{ padding: 16, alignItems: 'center' }}><Text style={{ color: C.brand, fontSize: 16 }}>Закрыть</Text></Pressable>
        </View>
      </Modal>
    </ScrollView>
  );
}
