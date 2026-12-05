import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet,
  KeyboardAvoidingView, Platform, RefreshControl, AppState,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme';
import { requireUser } from '../../lib/studentIdentity';
import { enqueueChatMessage, listChatOutbox, removeChatOutboxItem, type ChatOutboxItem } from '../../lib/chatOutbox';
import { loadAdvisorThread, flushAdvisorOutbox, type AdvisorMessage } from '../../services/advisorChat';

// A reply still on the phone (waiting for signal, or refused by the server) shown beside the sent ones.
type Row = AdvisorMessage & { pending?: 'sending' | 'rejected'; reason?: string };

export default function AdvisorChatScreen() {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState('');
  const [hasAdvisor, setHasAdvisor] = useState(true);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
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

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color="#0A3824" /></View>;

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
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
            <View style={[s.bubbleRow, { justifyContent: mine ? 'flex-end' : 'flex-start' }]}>
              <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleOther, item.pending === 'sending' && { opacity: 0.6 }]}>
                {!mine && <Text style={s.sender}>{item.kind === 'broadcast' ? 'Announcement from your advisor' : 'Your advisor'}</Text>}
                <Text style={[s.body, mine && { color: '#fff' }]}>{item.content}</Text>
                <Text style={[s.time, mine && { color: '#CFE6D8' }]}>
                  {item.pending === 'sending' ? "Sending… will send when you're back online"
                    : item.pending === 'rejected' ? `Not sent: ${item.reason}`
                    : new Date(item.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </Text>
                {item.pending === 'rejected' && (
                  <TouchableOpacity onPress={() => discard(item.message_id)} accessibilityRole="button" accessibilityLabel="Delete unsent message">
                    <Text style={[s.time, { color: '#fff', fontWeight: '800', marginTop: 4 }]}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        }}
      />
      {hasAdvisor && (
        <View style={[s.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          <TextInput value={draft} onChangeText={setDraft} placeholder="Reply to your advisor…" multiline maxLength={4000}
            style={s.input} accessibilityLabel="Write a message" />
          <TouchableOpacity onPress={send} disabled={!draft.trim() || !me} accessibilityRole="button" accessibilityLabel="Send"
            style={[s.sendBtn, (!draft.trim() || !me) && { opacity: 0.35 }]}>
            <Ionicons name="arrow-up" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  error: { marginHorizontal: 16, marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: '#FDECEC', color: '#9B1C1C', fontSize: 13 },
  empty: { textAlign: 'center', color: '#7A887D', marginTop: 40, fontSize: 14 },
  bubbleRow: { flexDirection: 'row' },
  bubble: { maxWidth: '82%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMine: { backgroundColor: '#0A3824' },
  bubbleOther: { backgroundColor: '#FFFEFB', borderWidth: 1, borderColor: '#DCE5DB' },
  sender: { fontSize: 11, fontWeight: '800', color: '#0A3824', marginBottom: 2 },
  body: { fontSize: 14, color: '#1F2A22' },
  time: { fontSize: 10, color: colors.muted, marginTop: 3 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#DCE5DB', backgroundColor: '#FFFEFB' },
  input: { flex: 1, maxHeight: 110, minHeight: 42, borderWidth: 1, borderColor: '#DCE5DB', borderRadius: 21, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, backgroundColor: '#fff' },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0A3824' },
});
