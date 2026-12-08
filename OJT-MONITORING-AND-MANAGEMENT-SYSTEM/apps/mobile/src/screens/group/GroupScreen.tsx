import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet,
  Linking, RefreshControl, AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, type Theme } from '../../themeContext';
import { requireUser } from '../../lib/studentIdentity';
import { usePersonPhotos } from '../../lib/personPhotos';
import PersonAvatar from '../../components/PersonAvatar';
import { enqueueChatMessage, listChatOutbox, removeChatOutboxItem, type ChatOutboxItem } from '../../lib/chatOutbox';
import {
  listGroupMessages, flushChatOutbox, subscribeGroupMessages, listGroupDocuments, getGroupDocumentUrl,
  type GroupMessage, type GroupDocument,
} from '../../services/groupChat';

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

// A message still on the phone (waiting for signal, or refused by the server) shown beside the sent ones.
type ChatRow = GroupMessage & { pending?: 'sending' | 'rejected'; reason?: string };

export default function GroupScreen() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [tab, setTab] = useState<'chat' | 'documents'>('chat');
  const [me, setMe] = useState('');
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const photos = usePersonPhotos(messages.map(m => m.sender_user_id));
  const [documents, setDocuments] = useState<GroupDocument[]>([]);
  const [draft, setDraft] = useState('');
  const [outbox, setOutbox] = useState<ChatOutboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<FlatList<ChatRow>>(null);

  const loadMessages = useCallback(async () => {
    const res = await listGroupMessages();
    if (res.error) setError(res.error.message);
    else setMessages(res.data ?? []);
  }, []);

  const loadDocuments = useCallback(async () => {
    const res = await listGroupDocuments();
    if (res.error) setError(res.error.message);
    else setDocuments(res.data ?? []);
  }, []);

  useEffect(() => {
    void (async () => {
      const who = await requireUser();
      if (who.data) setMe(who.data.user_id);
      await Promise.all([loadMessages(), loadDocuments()]);
      setLoading(false);
    })();
    return subscribeGroupMessages(() => { void loadMessages(); });
  }, [loadMessages, loadDocuments]);

  // Sends whatever is waiting on the phone, then reloads. No signal is not an error: the messages stay queued.
  const flush = useCallback(async () => {
    if (!me) return;
    await flushChatOutbox(me);
    await loadMessages();
    setOutbox(await listChatOutbox(me));
  }, [me, loadMessages]);

  // Save first, send second: the text is safe on the phone even if the app closes mid-send.
  const send = async () => {
    const content = draft.trim();
    if (!content || !me) return;
    setDraft(''); setError('');
    await enqueueChatMessage(me, content);
    setOutbox(await listChatOutbox(me));
    await flush();
  };

  const discard = async (clientId: string) => {
    await removeChatOutboxItem(clientId);
    setOutbox(await listChatOutbox(me));
  };

  const waiting = outbox.some(i => !i.rejected);
  useEffect(() => {
    void flush();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void flush(); });
    // shortcut: a 15 s poll while messages wait (no network-change listener); upgrade if battery use matters.
    const timer = waiting ? setInterval(() => { void flush(); }, 15000) : null;
    return () => { sub.remove(); if (timer) clearInterval(timer); };
  }, [flush, waiting]);

  const rows = useMemo<ChatRow[]>(() => {
    const sent = new Set(messages.map(m => m.client_id).filter(Boolean));
    const queued = outbox.filter(i => !sent.has(i.client_id)).map<ChatRow>(i => ({
      message_id: i.client_id, sender_user_id: me, sender_name: '', sender_role: '',
      content: i.content, created_at: i.created_at, pending: i.rejected ? 'rejected' : 'sending', reason: i.rejected,
    }));
    return [...messages, ...queued];
  }, [messages, outbox, me]);

  const openDocument = async (item: GroupDocument) => {
    setError('');
    const res = await getGroupDocumentUrl(item.document_id);
    if (res.error || !res.data) { setError(res.error?.message ?? 'Could not open the document.'); return; }
    try { await Linking.openURL(res.data.signedUrl); } catch { setError('No app on this device can open the document.'); }
  };

  const onRefresh = async () => {
    setRefreshing(true); setError('');
    await Promise.all([flush(), loadDocuments()]);
    setRefreshing(false);
  };

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color={t.accent} /></View>;

  return (
    <View style={s.root}>
      <View style={s.header}>
        <View style={s.tabs}>
          {(['chat', 'documents'] as const).map(key => (
            <TouchableOpacity key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
              style={[s.tab, tab === key && s.tabActive]}>
              <Text style={[s.tabText, tab === key && s.tabTextActive]}>{key === 'chat' ? 'Group Chat' : 'Documents'}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}

      {tab === 'chat' ? (
        <>
          <FlatList
            ref={listRef}
            data={rows}
            keyExtractor={m => m.message_id}
            contentContainerStyle={{ padding: 16, gap: 10 }}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            ListEmptyComponent={<Text style={s.empty}>No messages yet. Say hello to your department.</Text>}
            renderItem={({ item, index }) => {
              const mine = item.sender_user_id === me;
              const prev = rows[index - 1];
              const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(item.created_at);
              // Same sender within the same day: show the name once and tuck the bubbles together.
              const grouped = !newDay && prev.sender_user_id === item.sender_user_id;
              return (
                <View style={grouped ? { marginTop: -6 } : undefined}>
                {newDay && <Text style={s.day}>{dayLabel(item.created_at)}</Text>}
                <View style={[s.bubbleRow, { justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: 6 }]}>
                  {!mine && (grouped ? <View style={{ width: 28 }} /> : <PersonAvatar name={item.sender_name} url={photos[item.sender_user_id]} size={28} />)}
                  <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleOther, item.pending === 'sending' && { opacity: 0.6 }]}>
                    {!mine && !grouped && <Text style={s.sender}>{item.sender_name}{item.sender_role === 'Coordinator' ? ' · Coordinator' : ''}</Text>}
                    <Text style={[s.body, mine && { color: t.onAccent }]}>{item.content}</Text>
                    <Text style={[s.time, mine && { color: t.onAccent, opacity: 0.75 }]}>
                      {item.pending === 'sending' ? "Sending… will send when you're back online"
                        : item.pending === 'rejected' ? `Not sent: ${item.reason}`
                        : new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </Text>
                    {item.pending === 'rejected' && (
                      <TouchableOpacity onPress={() => discard(item.message_id)} accessibilityRole="button" accessibilityLabel="Delete unsent message">
                        <Text style={[s.time, { color: t.onAccent, fontWeight: '800', marginTop: 4 }]}>Delete</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
                </View>
              );
            }}
          />
          <View style={[s.composer, { paddingBottom: 8 }]}>
            <TextInput value={draft} onChangeText={setDraft} placeholder="Message your department…" multiline maxLength={4000}
              placeholderTextColor={t.muted} style={s.input} accessibilityLabel="Write a message" />
            <TouchableOpacity onPress={send} disabled={!draft.trim() || !me} accessibilityRole="button" accessibilityLabel="Send"
              style={[s.sendBtn, (!draft.trim() || !me) && { opacity: 0.35 }]}>
              <Ionicons name="arrow-up" size={20} color={t.onAccent} />
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <FlatList
          data={documents}
          keyExtractor={d => d.document_id}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={<Text style={s.empty}>No documents yet. Files your Coordinator sends you appear here.</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity onPress={() => openDocument(item)} accessibilityRole="button" accessibilityLabel={`Open ${item.title}`} style={s.docCard} activeOpacity={0.8}>
              <View style={s.docIcon}><Ionicons name="document-text-outline" size={20} color={t.accent} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.docTitle}>{item.title}</Text>
                <Text style={s.docMeta}>{item.file_name} · {new Date(item.created_at).toLocaleDateString()}</Text>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg },
  header: { paddingHorizontal: 20, paddingBottom: 8 },
  // One rounded track with the selected option filled, instead of two loose pills.
  tabs: { flexDirection: 'row', marginTop: 4, padding: 3, borderRadius: 999, backgroundColor: t.tint },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 999 },
  tabActive: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line },
  tabText: { fontSize: 13, fontWeight: '700', color: t.muted },
  tabTextActive: { color: t.ink },
  day: { alignSelf: 'center', fontSize: 11, fontWeight: '700', color: t.muted, backgroundColor: t.tint, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', marginVertical: 8 },
  error: { marginHorizontal: 16, marginBottom: 4, padding: 8, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.danger, color: t.danger, fontSize: 13 },
  empty: { textAlign: 'center', color: t.muted, marginTop: 40, fontSize: 14 },
  bubbleRow: { flexDirection: 'row' },
  bubble: { maxWidth: '82%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  bubbleMine: { backgroundColor: t.accent, borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderBottomLeftRadius: 6 },
  sender: { fontSize: 11, fontWeight: '800', color: t.accent, marginBottom: 2 },
  body: { fontSize: 14.5, lineHeight: 20, color: t.text },
  time: { fontSize: 10, color: t.muted, marginTop: 3 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface },
  input: { flex: 1, maxHeight: 110, minHeight: 44, borderWidth: 1, borderColor: t.line, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: t.text, backgroundColor: t.bg },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.accent },
  docCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, padding: 14 },
  docIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.tint },
  docTitle: { fontSize: 15, fontWeight: '800', color: t.ink },
  docMeta: { fontSize: 12, color: t.muted, marginTop: 3 },
});
