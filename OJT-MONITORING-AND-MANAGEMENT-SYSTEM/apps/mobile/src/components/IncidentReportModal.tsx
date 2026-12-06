import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  INCIDENT_CATEGORIES, listMyIncidentReports, submitIncidentReport,
  type IncidentCategory, type MyIncidentReport,
} from '../services/incidentReports';
import { useMemo } from 'react';
import { useTheme, type Theme } from '../themeContext';

export default function IncidentReportModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [category, setCategory] = useState<IncidentCategory>('harassment');
  const [description, setDescription] = useState('');
  const [reports, setReports] = useState<MyIncidentReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setError('');
    setLoading(true);
    listMyIncidentReports().then((result) => {
      if (result.data) setReports(result.data);
      else setError(result.error?.message ?? 'Could not load your reports.');
    }).finally(() => setLoading(false));
  }, [visible]);

  async function submit() {
    setError(''); setSaving(true);
    const result = await submitIncidentReport({ category, description });
    setSaving(false);
    if (result.error) { setError(result.error.message); return; }
    setDescription('');
    Alert.alert('Report sent', 'Only your OJT Coordinator can read this report. Your company and supervisor cannot see it.');
    const refreshed = await listMyIncidentReports();
    if (refreshed.data) setReports(refreshed.data);
  }

  return <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
    <View style={s.overlay}><View style={s.container}>
      <View style={s.header}>
        <View style={{ flex: 1 }}><Text style={s.title}>Report a concern</Text>
          <Text style={s.subtitle}>Confidential: only your OJT Coordinator can read it. Your company and supervisor cannot.</Text></View>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close incident report"><Ionicons name="close" size={22} color={t.muted} /></TouchableOpacity>
      </View>
      {loading ? <ActivityIndicator style={{ margin: 20 }} color={t.accent} /> : <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <Text style={s.section}>What kind of concern is it?</Text>
        <View style={s.chips}>
          {INCIDENT_CATEGORIES.map((item) => <TouchableOpacity key={item.value} onPress={() => setCategory(item.value)} accessibilityRole="button"
            accessibilityState={{ selected: category === item.value }} style={[s.chip, category === item.value && s.chipActive]}>
            <Text style={[s.chipText, category === item.value && s.chipTextActive]}>{item.label}</Text>
          </TouchableOpacity>)}
        </View>
        <Text style={s.section}>What happened?</Text>
        <TextInput style={[s.input, s.textarea]} multiline maxLength={4000} value={description} onChangeText={setDescription}
          placeholder="Describe what happened, when, and who was involved." placeholderTextColor={t.muted} textAlignVertical="top" />
        <Text style={s.helper}>{description.trim().length}/4000</Text>
        {!!error && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
        <TouchableOpacity style={[s.submit, description.trim().length < 10 && { opacity: 0.55 }]} onPress={submit}
          disabled={saving || description.trim().length < 10} accessibilityRole="button">
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Send to my OJT Coordinator</Text>}
        </TouchableOpacity>
        <Text style={s.section}>Your reports</Text>
        {reports.length ? reports.map((item) => <View key={item.incident_id} style={s.card}>
          <Text style={s.cardTitle}>{INCIDENT_CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category} · {new Date(item.created_at).toLocaleDateString()}</Text>
          <Text style={s.cardStatus}>{item.status.toUpperCase()}{item.coordinator_response ? ` — ${item.coordinator_response}` : ''}</Text>
        </View>) : <Text style={s.helper}>No reports yet.</Text>}
      </ScrollView>}
    </View></View>
  </Modal>;
}

const makeStyles = (t: Theme) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  container: { backgroundColor: t.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '94%' },
  header: { padding: 18, borderBottomWidth: 1, borderBottomColor: t.line, flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  title: { color: t.ink, fontSize: 18, fontWeight: '800' }, subtitle: { color: t.muted, fontSize: 12, marginTop: 4 },
  body: { padding: 18, paddingBottom: 36 }, section: { color: t.ink, fontSize: 14, fontWeight: '800', marginTop: 12, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: t.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: t.surface },
  chipActive: { backgroundColor: t.accent, borderColor: t.accent }, chipText: { color: t.text, fontWeight: '600', fontSize: 12 }, chipTextActive: { color: '#fff' },
  input: { borderWidth: 1, borderColor: t.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: t.ink, backgroundColor: t.surface },
  textarea: { minHeight: 140 }, helper: { color: t.muted, fontSize: 12, marginVertical: 8 }, error: { color: t.danger, marginVertical: 8 },
  submit: { backgroundColor: t.accent, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 8 }, submitText: { color: '#fff', fontWeight: '800' },
  card: { padding: 12, borderWidth: 1, borderColor: t.line, borderRadius: 12, marginBottom: 8 }, cardTitle: { color: t.ink, fontWeight: '700' }, cardStatus: { color: t.muted, fontSize: 12, marginTop: 4 },
});
