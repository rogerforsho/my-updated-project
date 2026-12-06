import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import type { StudentStackParamList } from '../../navigation/types';
import { useTheme, type Theme } from '../../themeContext';

const ROWS: { route: Exclude<keyof StudentStackParamList, 'Tabs'>; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { route: 'Evaluations', label: 'Results', icon: 'star-outline' },
  { route: 'HteEvaluation', label: 'HTE Evaluation', icon: 'business-outline' },
  { route: 'AdvisorChat', label: 'My Advisor', icon: 'chatbubble-ellipses-outline' },
  { route: 'Profile', label: 'Account', icon: 'person-outline' },
];

export default function MoreScreen() {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  const s = makeStyles(t);
  const navigation = useNavigation<NativeStackNavigationProp<StudentStackParamList>>();
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <Text style={s.title}>More</Text>
      <View style={s.card}>
        {ROWS.map((row, i) => (
          <TouchableOpacity
            key={row.route}
            style={[s.row, i > 0 && s.rowDivider]}
            onPress={() => navigation.navigate(row.route)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={row.label}
          >
            <Ionicons name={row.icon} size={22} color={t.accent} />
            <Text style={s.label}>{row.label}</Text>
            <Ionicons name="chevron-forward" size={18} color={t.muted} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 20 },
  title: { fontSize: 28, fontWeight: '800', color: t.ink, paddingTop: 16, paddingBottom: 16 },
  card: { backgroundColor: t.surface, borderRadius: 20, borderWidth: 1, borderColor: t.line, overflow: 'hidden' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18 },
  rowDivider: { borderTopWidth: 1, borderTopColor: t.line },
  label: { flex: 1, fontSize: 16, fontWeight: '600', color: t.ink },
});
