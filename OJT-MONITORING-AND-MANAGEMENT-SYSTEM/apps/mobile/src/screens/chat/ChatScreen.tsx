import { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import TopBar from '../../components/TopBar';
import GroupScreen from '../group/GroupScreen';
import AdvisorChatScreen from '../advisor/AdvisorChatScreen';
import { useTheme, type Theme } from '../../themeContext';

const OPTIONS = [{ key: 'group', label: 'Group' }, { key: 'advisor', label: 'My Advisor' }] as const;

// One Chat tab with two conversations. Only the selected one is mounted, so the other stops polling/subscribing.
export default function ChatScreen() {
  const t = useTheme();
  const s = makeStyles(t);
  const [active, setActive] = useState<'group' | 'advisor'>('group');
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TopBar />
      <View style={s.toggle}>
        {OPTIONS.map(o => (
          <TouchableOpacity key={o.key} onPress={() => setActive(o.key)} accessibilityRole="tab" accessibilityState={{ selected: active === o.key }}
            style={[s.option, active === o.key && s.optionActive]} activeOpacity={0.85}>
            <Text style={[s.optionText, active === o.key && s.optionTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={{ flex: 1 }}>{active === 'group' ? <GroupScreen /> : <AdvisorChatScreen />}</View>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  toggle: { flexDirection: 'row', marginHorizontal: 20, marginTop: 4, marginBottom: 8, padding: 4, borderRadius: 999, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line },
  option: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  optionActive: { backgroundColor: t.accent },
  optionText: { fontSize: 14, fontWeight: '800', color: t.muted },
  optionTextActive: { color: t.onAccent },
});
