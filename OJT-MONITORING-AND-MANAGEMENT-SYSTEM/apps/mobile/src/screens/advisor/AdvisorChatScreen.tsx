import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet,
  RefreshControl, AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, type Theme } from '../../themeContext';
import { requireUser } from '../../lib/studentIdentity';
import { usePersonPhotos } from '../../lib/personPhotos';
import PersonAvatar from '../../components/PersonAvatar';
import { enqueueChatMessage, listChatOutbox, removeChatOutboxItem, type ChatOutboxItem } from '../../lib/chatOutbox';
import { loadAdvisorThread, flushAdvisorOutbox, type AdvisorMessage } from '../../services/advisorChat';

// A reply still on the phone (waiting for signal, or refused by the server) shown beside the sent ones.
type Row = AdvisorMessage & { pending?: 'sending' | 'rejected'; reason?: string };

export default function AdvisorChatScreen() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [me, setMe] = useState('');
  const [hasAdvisor, setHasAdvisor] = useState(true);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const photos = usePersonPhotos(messages.map(m => m.sender_user_id));
  const [draft, setDraft] = useState('');
  const [outbox, setOutbox] = useState<ChatOutboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<FlatList<Row>>(null);

  const load = useCallback(async () => {
    const res = await loadAdvisorThread();
    if (res.error) { setError(res.error.message); return; }
    setError('');
    setHasAdvisor(res.data!.has_advisor);
    setMessages(res.data!.messages);
  }, []);

  useEffect(() => {
    void (async () => {
      const who = await requireUser();
      if (who.data) { setMe(who.data.user_id); setOutbox(await listChatOutbox(who.data.user_id, 'advisor')); }
      await load();
      setLoading(false);
    })();
  }, [load]);

  const flush = useCallback(async () => {
    if (!me) return;
    await flushAdvisorOutbox(me);
    await load();
    setOutbox(await listChatOutbox(me, 'advisor'));
  }, [me, load]);

  const send = async () => {
    const content = draft.trim();
    if (!content || !me) return;
    setDraft(''); setError('');
    await enqueueChatMessage(me, content, 'advisor');
    setOutbox(await listChatOutbox(me, 'advisor'));
    await flush();
  };

  const discard = async (clientId: string) => {
    await removeChatOutboxItem(clientId);
    setOutbox(await listChatOutbox(me, 'advisor'));
  };

  const waiting = outbox.some(i => !i.rejected);
  useEffect(() => {
    void flush();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void flush(); });
    // shortcut: poll every 15 s (no Realtime subscription) so advisor replies and queued sends both arrive; upgrade if battery use matters.
    const timer = setInterval(() => { void flush(); }, 15000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [flush, waiting]);

  const rows = useMemo<Row[]>(() => {
    const sent = new Set(messages.map(m => m.client_id).filter(Boolean));
    const queued = outbox.filter(i => !sent.has(i.client_id)).map<Row>(i => ({
      message_id: i.client_id, sender_user_id: me, content: i.content, kind: 'message', created_at: i.created_at,
      pending: i.rejected ? 'rejected' : 'sending', reason: i.rejected,
    }));
    return [...messages, ...queued];
  }, [messages, outbox, me]);

  const onRefresh = async () => { setRefreshing(true); await flush(); setRefreshing(false); };

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color={t.accent} /></View>;

  return (
    <View style={s.root}>
      {!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={m => m.message_id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={<Text style={s.empty}>{hasAdvisor ? 'No messages yet. Your advisor can reach you here, and you can reply.' : 'No advisor is assigned to you yet. Your OJT Coordinator assigns one.'}</Text>}
        renderItem={({ item }) => {
          const mine = item.sender_user_id === me;
          return (
            <View style={[s.bubbleRow, { justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: 6 }]}>
              {!mine && <PersonAvatar name="Advisor" url={photos[item.sender_user_id ?? '']} size={28} />}
              <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleOther, item.pending === 'sending' && { opacity: 0.6 }]}>
                {!mine && <Text style={s.sender}>{item.kind === 'broadcast' ? 'Announcement from your advisor' : 'Your advisor'}</Text>}
                <Text style={[s.body, mine && { color: t.onAccent }]}>{item.content}</Text>
                <Text style={[s.time, mine && { color: t.onAccent, opacity: 0.75 }]}>
                  {item.pending === 'sending' ? "Sending… will send when you're back online"
                    : item.pending === 'rejected' ? `Not sent: ${item.reason}`
                    : new Date(item.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </Text>
                {item.pending === 'rejected' && (
                  <TouchableOpacity onPress={() => discard(item.message_id)} accessibilityRole="button" accessibilityLabel="Delete unsent message">
                    <Text style={[s.time, { color: t.onAccent, fontWeight: '800', marginTop: 4 }]}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        }}
      />
      {hasAdvisor && (
        <View style={[s.composer, { paddingBottom: 8 }]}>
          <TextInput value={draft} onChangeText={setDraft} placeholder="Reply to your advisor…" multiline maxLength={4000}
            placeholderTextColor={t.muted} style={s.input} accessibilityLabel="Write a message" />
          <TouchableOpacity onPress={send} disabled={!draft.trim() || !me} accessibilityRole="button" accessibilityLabel="Send"
            style={[s.sendBtn, (!draft.trim() || !me) && { opacity: 0.35 }]}>
            <Ionicons name="arrow-up" size={20} color={t.onAccent} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg },
  error: { marginHorizontal: 16, marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.danger, color: t.danger, fontSize: 13 },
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
});
