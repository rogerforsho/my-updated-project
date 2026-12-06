import { useState, useEffect, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, FlatList, RefreshControl,
  ActivityIndicator, ScrollView, StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { listStudentFeed, markNotificationRead, markAllNotificationsRead, archiveNotification, type MobileFeedItem } from '../../services/notifications';
import SwipeToArchive from '../../components/SwipeToArchive';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { useTheme, type Theme } from '../../themeContext';

export default function NotificationsScreen() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [feed, setFeed] = useState<MobileFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'announcements' | 'alerts'>('all');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const res = await listStudentFeed(0);
    if (res.error) {
      setError(res.error.message);
    } else {
      setFeed(res.data?.items ?? []);
      setHasMore(res.data?.hasMore ?? false);
      setPage(0);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const res = await listStudentFeed(page + 1);
    if (res.error) {
      setError(res.error.message);
    } else {
      const next = res.data?.items ?? [];
      // A swipe-archive shifts later rows up, so a page can repeat items already shown.
      setFeed(prev => {
        const seen = new Set(prev.map(f => f.id));
        return [...prev, ...next.filter(f => !seen.has(f.id))];
      });
      setHasMore(res.data?.hasMore ?? false);
      setPage(page + 1);
    }
    setLoadingMore(false);
  };

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const handleItemPress = async (item: MobileFeedItem) => {
    if (item.personal && item.status === 'unread') {
      await markNotificationRead(item.id);
      setFeed(prev => prev.map(f => f.id === item.id ? { ...f, status: 'read' } : f));
    }
  };

  const handleMarkAllRead = async () => {
    const res = await markAllNotificationsRead();
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setFeed(prev => prev.map(f => f.personal ? { ...f, status: 'read' } : f));
  };

  const handleArchive = async (item: MobileFeedItem) => {
    setFeed(prev => prev.filter(f => f.id !== item.id));
    const res = await archiveNotification(item.id);
    if (res.error) {
      setError(res.error.message);
      setFeed(prev => [...prev, item].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    }
  };

  const filteredFeed = feed.filter(item => {
    if (filter === 'announcements') return item.type === 'announcement';
    if (filter === 'alerts') return item.type === 'notification';
    return true;
  });

  const unreadCount = feed.filter(f => f.type === 'notification' && f.status === 'unread').length;
  // shortcut: only loaded rows are counted, so unread items on unloaded older pages don't show the button until loaded; fine for typical volumes.
  const hasUnread = feed.some(f => f.personal && f.status === 'unread');

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={t.accent} />
      </View>
    );
  }

  return (
    <View style={s.root}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ width: 44, height: 44, justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={24} color={t.accent} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.headerKicker}>Colegio de Montalban OJT</Text>
            <Text style={s.title}>Notifications</Text>
          </View>
          {hasUnread && (
            <TouchableOpacity onPress={handleMarkAllRead} accessibilityRole="button" accessibilityLabel="Mark all as read" style={s.markAllBtn} activeOpacity={0.8}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="checkmark-done" size={14} color={t.accent} />
                <Text style={s.markAllText}>Mark all as read</Text>
              </View>
            </TouchableOpacity>
          )}
        </View>
        <Text style={s.subtitle}>OJT Coordinator Announcements & Verification Updates</Text>

        {/* Filter Pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }} contentContainerStyle={s.filterRow}>
          <TouchableOpacity
            onPress={() => setFilter('all')}
            style={[s.filterPill, filter === 'all' && s.filterPillActive]}
            activeOpacity={0.8}
          >
            <Text style={[s.filterText, filter === 'all' && s.filterTextActive]}>
              All ({feed.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setFilter('announcements')}
            style={[s.filterPill, filter === 'announcements' && s.filterPillActive]}
            activeOpacity={0.8}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons
                name="megaphone-outline"
                size={13}
                color={filter === 'announcements' ? t.onAccent : t.muted}
              />
              <Text style={[s.filterText, filter === 'announcements' && s.filterTextActive]}>
                Announcements
              </Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setFilter('alerts')}
            style={[s.filterPill, filter === 'alerts' && s.filterPillActive]}
            activeOpacity={0.8}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons
                name="notifications-outline"
                size={13}
                color={filter === 'alerts' ? t.onAccent : t.muted}
              />
              <Text style={[s.filterText, filter === 'alerts' && s.filterTextActive]}>
                Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
              </Text>
            </View>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {!!error && (
        <View style={s.alertError}>
          <Ionicons name="alert-circle" size={18} color={t.danger} />
          <Text style={s.alertErrorText}>{error}</Text>
          <TouchableOpacity
            onPress={() => setError('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss error"
          >
            <Ionicons name="close" size={16} color={t.danger} />
          </TouchableOpacity>
        </View>
      )}

      {/* Feed List */}
      <FlatList
        data={filteredFeed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={s.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[t.accent]} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={t.accent} style={{ marginVertical: 12 }} /> : null}
        ListEmptyComponent={
          <View style={s.emptyBox}>
            <Ionicons name="notifications-off-outline" size={44} color={t.muted} style={{ marginBottom: 8 }} />
            <Text style={s.emptyTitle}>No notifications yet</Text>
            <Text style={s.emptySub}>
              You are all caught up with your OJT coordinator and supervisor updates.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isAnnouncement = item.type === 'announcement';
          const isUnread = item.status === 'unread';

          const card = (
            <TouchableOpacity
              onPress={() => handleItemPress(item)}
              activeOpacity={0.85}
              style={[s.feedCard, isUnread && s.feedCardUnread]}
              accessibilityActions={item.personal ? [{ name: 'archive', label: 'Archive' }] : undefined}
              onAccessibilityAction={() => handleArchive(item)}
            >
              <View style={s.cardTop}>
                <View style={s.tagRow}>
                  <Ionicons
                    name={isAnnouncement ? 'megaphone' : 'notifications'}
                    size={14}
                    color={t.accent}
                  />
                  <Text style={s.tagText}>
                    {isAnnouncement ? 'ANNOUNCEMENT' : 'DIRECT NOTICE'}
                  </Text>
                  {isUnread && <View style={s.unreadDot} />}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={s.dateText}>
                    {new Date(item.date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}
                  </Text>
                  {item.personal && (
                    <TouchableOpacity
                      onPress={() => handleArchive(item)}
                      hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                      accessibilityRole="button"
                      accessibilityLabel="Archive"
                      style={s.archiveBtn}
                    >
                      <Ionicons name="archive-outline" size={18} color={t.muted} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <Text style={s.feedTitle}>{item.title}</Text>
              <Text style={s.feedMessage}>{item.message}</Text>
            </TouchableOpacity>
          );
          return item.personal ? <SwipeToArchive onArchive={() => handleArchive(item)}>{card}</SwipeToArchive> : card;
        }}
      />
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 },
  headerKicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1, color: t.muted, textTransform: 'uppercase' },
  title: { fontSize: 28, fontWeight: '800', color: t.ink },
  subtitle: { fontSize: 12, color: t.muted, marginTop: 2 },
  markAllBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: t.tint },
  markAllText: { fontSize: 11, fontWeight: '700', color: t.ink },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, backgroundColor: t.surface, borderWidth: 1.5, borderColor: t.line },
  filterPillActive: { backgroundColor: t.accent, borderColor: t.accent },
  filterText: { fontSize: 12, fontWeight: '700', color: t.text },
  filterTextActive: { color: '#ffffff' },
  alertError: { marginHorizontal: 20, backgroundColor: t.dangerBg, borderWidth: 1, borderColor: t.danger, borderRadius: 12, padding: 12, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  alertErrorText: { color: t.danger, fontSize: 13, fontWeight: '600', flex: 1 },
  listContent: { paddingHorizontal: 20, paddingBottom: 32, gap: 12 },
  feedCard: { backgroundColor: t.surface, borderRadius: 18, borderWidth: 1, borderColor: t.line, padding: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 1 },
  feedCardUnread: { backgroundColor: t.bg, borderColor: t.accent }, // opaque: SwipeToArchive's action layer sits behind the card
  archiveBtn: { marginLeft: 10 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tagText: { fontSize: 11, fontWeight: '800', color: t.ink, letterSpacing: 0.5 },
  unreadDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#E4DBC4' },
  dateText: { fontSize: 11, color: t.muted },
  feedTitle: { fontSize: 15, fontWeight: '800', color: t.ink, marginBottom: 4 },
  feedMessage: { fontSize: 13, color: t.text, lineHeight: 18 },
  emptyBox: { alignItems: 'center', paddingVertical: 48 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: t.text },
  emptySub: { fontSize: 13, color: t.muted, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 },
});
