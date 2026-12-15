import { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import type { StudentStackParamList } from '../navigation/types';
import { supabase } from '../lib/supabase';
import { getUnreadCount } from '../services/notifications';
import { useTheme } from '../themeContext';
import Avatar from './Avatar';

let cachedFirstName = '';
// The next student on this phone must not see the previous name.
supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') cachedFirstName = ''; });

/** Greeting on the left; notifications bell with unread badge and the account avatar on the right. Includes the status-bar inset. */
export default function TopBar() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<StudentStackParamList>>();
  const [unread, setUnread] = useState(0);
  const [name, setName] = useState(cachedFirstName);

  // Refetch whenever the tab regains focus, so the badge is right after reading notifications.
  useFocusEffect(useCallback(() => {
    let live = true;
    void getUnreadCount().then((n) => { if (live) setUnread(n); });
    if (!cachedFirstName) {
      void (async () => {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data } = await supabase.from('users').select('full_name').eq('user_id', user.id).maybeSingle();
        const first = data?.full_name?.trim().split(/\s+/)[0] ?? '';
        if (first) { cachedFirstName = first; if (live) setName(first); }
      })().catch(() => {});
    }
    return () => { live = false; };
  }, []));

  const initial = (name || 'S').charAt(0).toUpperCase();
  return (
    <View style={[s.row, { paddingTop: insets.top + 8, backgroundColor: t.bg }]}>
      {t.department === 'IBE' && (
        <Image source={require('../../assets/ibe-seal.png')} style={s.seal} resizeMode="contain" accessibilityLabel="Institute of Business and Entrepreneurship seal" />
      )}
      {t.department === 'ICS' && (
        <Image source={require('../../assets/ics-seal.png')} style={s.seal} resizeMode="contain" accessibilityLabel="Institute of Computing Studies seal" />
      )}
      <View style={{ flex: 1 }}>
        <Text style={[s.kicker, { color: t.accent }]}>Colegio de Montalban OJT</Text>
        <Text style={[s.hello, { color: t.ink }]} numberOfLines={1}>{name ? `Hi, ${name}` : 'Welcome'}</Text>
      </View>
      <TouchableOpacity onPress={() => navigation.navigate('Notifications')} style={[s.iconBtn, { backgroundColor: t.surface, borderColor: t.line }]}
        accessibilityRole="button" accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'} activeOpacity={0.8}>
        <Ionicons name="notifications-outline" size={22} color={t.ink} />
        {unread > 0 && (
          <View style={[s.badge, { backgroundColor: t.accent }]}>
            <Text style={[s.badgeText, { color: t.onAccent }]}>{unread > 99 ? '99+' : unread}</Text>
          </View>
        )}
      </TouchableOpacity>
      <TouchableOpacity onPress={() => navigation.navigate('Profile')} style={s.avatar}
        accessibilityRole="button" accessibilityLabel="Open your account" activeOpacity={0.8}>
        <Avatar size={44} initial={initial} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingBottom: 8 },
  seal: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF' },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  hello: { fontSize: 20, fontWeight: '800', marginTop: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, fontWeight: '800' },
  avatar: { width: 44, height: 44 },
});
