import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { listMyCompanyRequests, submitCompanyRequest, type CompanyRequestInput } from '../services/companyRequests';
import { loadRequirements } from '../services/requirements';
import type { DbCompanyRequest } from '@ojt/shared';
import BranchLocationPicker from './BranchLocationPicker';
import { useMemo } from 'react';
import { useTheme, type Theme } from '../themeContext';

const empty: CompanyRequestInput = {
  requested_company_name: '', company_address: '', contact_person: '', contact_email: '', contact_number: '',
  requested_branch_name: '', branch_address: '', branch_latitude: null, branch_longitude: null,
};

export default function CompanyRequestModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [form, setForm] = useState<CompanyRequestInput>(empty);
  const [requests, setRequests] = useState<DbCompanyRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setError('');
    setLoading(true);
    listMyCompanyRequests().then((result) => {
      if (result.data) setRequests(result.data);
      else setError(result.error?.message ?? 'Could not load requests.');
    }).finally(() => setLoading(false));
    // Start from what the student already declared on the Placement Form; they still add the branch, pin and evidence.
    loadRequirements().then(({ data }) => {
      const p = data?.placement;
      if (p) setForm(f => f.requested_company_name ? f : {
        ...f, requested_company_name: p.company_name, company_address: p.address,
        contact_person: p.supervisor_name, contact_email: p.supervisor_email ?? '', contact_number: p.supervisor_number ?? '',
      });
    });
  }, [visible]);

  async function pickEvidence(field: 'business_permit' | 'moa') {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!picked.canceled && picked.assets[0]) {
      const { uri, name, mimeType } = picked.assets[0];
      setForm((current) => ({ ...current, [field]: { uri, name, mimeType } }));
    }
  }

  async function submit() {
    if (form.branch_latitude == null || form.branch_longitude == null) { setError('Pick the branch location on the map first.'); return; }
    setError(''); setSaving(true);
    const result = await submitCompanyRequest(form);
    setSaving(false);
    if (result.error) { setError(result.error.message); return; }
    setForm(empty);
    Alert.alert('Request submitted', 'Your OJT Coordinator will verify the HTE and branch before placement.');
    const refreshed = await listMyCompanyRequests();
    if (refreshed.data) setRequests(refreshed.data);
  }

  const field = (label: string, key: keyof CompanyRequestInput, placeholder: string, keyboardType?: 'default' | 'email-address' | 'phone-pad') => (
    <View style={s.field} key={key}>
      <Text style={s.label}>{label}</Text>
      <TextInput style={s.input} value={typeof form[key] === 'string' ? form[key] as string : ''}
        onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))}
        placeholder={placeholder} placeholderTextColor={t.muted} keyboardType={keyboardType} autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'} />
    </View>
  );
  const hasPendingRequest = requests.some((request) => request.status === 'pending');
  const hasPin = form.branch_latitude != null && form.branch_longitude != null;

  return <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
    <View style={s.overlay}><View style={s.container}>
      <View style={s.header}><View><Text style={s.title}>Request a new HTE</Text><Text style={s.subtitle}>Coordinator verification is required before placement.</Text></View>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close HTE request"><Ionicons name="close" size={22} color={t.muted} /></TouchableOpacity>
      </View>
      {loading ? <ActivityIndicator style={{ margin: 20 }} color={t.accent} /> : <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <Text style={s.section}>HTE details</Text>
        {field('HTE name', 'requested_company_name', 'Registered business name')}
        {field('HTE address', 'company_address', 'Business address')}
        {field('Contact person', 'contact_person', 'Name')}
        {field('Contact email', 'contact_email', 'contact@example.com', 'email-address')}
        {field('Contact number', 'contact_number', 'Phone number', 'phone-pad')}
        <Text style={s.section}>Proposed branch</Text>
        {field('Branch name', 'requested_branch_name', 'e.g. Main Office')}
        {field('Branch address', 'branch_address', 'Work location address')}
        <TouchableOpacity style={s.upload} onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="Pick branch location on map">
          <Ionicons name="location" size={18} color={t.accent} />
          <Text style={s.uploadText}>{hasPin ? `Pinned: ${form.branch_latitude!.toFixed(5)}, ${form.branch_longitude!.toFixed(5)} (tap to change)` : 'Pick branch location on map'}</Text>
        </TouchableOpacity>
        {picking && <BranchLocationPicker visible initialQuery={form.branch_address}
          initialPin={hasPin ? { latitude: form.branch_latitude!, longitude: form.branch_longitude! } : null}
          onClose={() => setPicking(false)}
          onConfirm={({ latitude, longitude, address }) => {
            setForm((current) => ({ ...current, branch_latitude: latitude, branch_longitude: longitude,
              branch_address: current.branch_address.trim() ? current.branch_address : (address ?? '').slice(0, 500) }));
            setPicking(false);
          }} />}
        <Text style={s.helper}>Optional evidence. The system does not create or sign an MOA.</Text>
        {(['business_permit', 'moa'] as const).map((key) => <TouchableOpacity key={key} style={s.upload} onPress={() => pickEvidence(key)}>
          <Ionicons name="attach" size={18} color={t.accent} /><Text style={s.uploadText}>{form[key]?.name ?? (key === 'moa' ? 'Attach MOA copy (optional)' : 'Attach business permit (optional)')}</Text>
        </TouchableOpacity>)}
        {!!error && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
        <TouchableOpacity style={[s.submit, hasPendingRequest && { opacity: 0.55 }]} onPress={submit} disabled={saving || hasPendingRequest} accessibilityRole="button">
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>{hasPendingRequest ? 'Request pending review' : 'Submit for Coordinator review'}</Text>}
        </TouchableOpacity>
        <Text style={s.section}>Your requests</Text>
        {requests.length ? requests.map((item) => <View key={item.request_id} style={s.requestCard}>
          <Text style={s.requestTitle}>{item.requested_company_name} · {item.requested_branch_name}</Text>
          <Text style={s.requestStatus}>{item.status.toUpperCase()}{item.feedback ? ` — ${item.feedback}` : ''}</Text>
        </View>) : <Text style={s.helper}>No HTE requests yet.</Text>}
      </ScrollView>}
    </View></View>
  </Modal>;
}

const makeStyles = (t: Theme) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  container: { backgroundColor: t.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '94%' },
  header: { padding: 18, borderBottomWidth: 1, borderBottomColor: t.line, flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: t.ink, fontSize: 18, fontWeight: '800' }, subtitle: { color: t.muted, fontSize: 12, marginTop: 4 },
  body: { padding: 18, paddingBottom: 36 }, section: { color: t.ink, fontSize: 14, fontWeight: '800', marginTop: 12, marginBottom: 8 },
  field: { marginBottom: 10 }, label: { color: t.text, fontSize: 12, fontWeight: '700', marginBottom: 5 },
  input: { borderWidth: 1, borderColor: t.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: t.ink, backgroundColor: t.surface },
  helper: { color: t.muted, fontSize: 12, marginVertical: 8 }, upload: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10, backgroundColor: t.bg, marginBottom: 8, gap: 8 },
  uploadText: { color: t.ink, fontWeight: '600', flex: 1 }, error: { color: t.danger, marginVertical: 8 },
  submit: { backgroundColor: t.accent, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 8 }, submitText: { color: '#fff', fontWeight: '800' },
  requestCard: { padding: 12, borderWidth: 1, borderColor: t.line, borderRadius: 12, marginBottom: 8 }, requestTitle: { color: t.ink, fontWeight: '700' }, requestStatus: { color: t.muted, fontSize: 12, marginTop: 4 },
});
