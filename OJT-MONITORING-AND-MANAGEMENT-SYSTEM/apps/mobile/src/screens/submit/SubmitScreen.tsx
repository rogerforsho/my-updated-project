import { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, TextInput, ActivityIndicator, StyleSheet, ScrollView,
  KeyboardAvoidingView, Platform, Linking,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { compileWeeklyJournals, listStudentReports, submitFinalReportDraft, submitStudentReport } from '../../services/reports';
import { getActiveAssignment } from '../../services/attendance';
import { isNetworkAvailable } from '../../lib/syncEngine';
import { refreshWeeklyJournalReminder } from '../../lib/attendanceReminders';
import NetworkToast from '../../components/NetworkToast';
import TopBar from '../../components/TopBar';
import { FINAL_REPORT_TYPE, STUDENT_REPORT_TYPES, WEEKLY_JOURNAL_TYPE, describeReportType, reviewerHint, getGatewayStatus, type DbReport } from '@ojt/shared';
import { useTheme, type Theme } from '../../themeContext';

function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// The upload form and the Final Report builder, moved here from the Reports tab so submitting is one tap from the tab bar.
export default function SubmitScreen() {
  const t = useTheme();
  const s = makeStyles(t);
  const navigation = useNavigation<any>();
  const [reports, setReports] = useState<DbReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [isCompleted, setIsCompleted] = useState<boolean | null>(null);
  const [hoursComplete, setHoursComplete] = useState(false);
  const [gatewayCleared, setGatewayCleared] = useState(true);
  const [selectedType, setSelectedType] = useState(WEEKLY_JOURNAL_TYPE);
  const [attachedFile, setAttachedFile] = useState<{ uri: string; name: string; size?: number; mimeType?: string } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [compiling, setCompiling] = useState(false);
  const [draft, setDraft] = useState<{ file_path: string; signedUrl: string | null } | null>(null);
  const [sendingDraft, setSendingDraft] = useState(false);

  const load = useCallback(async () => {
    const online = await isNetworkAvailable();
    setIsOffline(!online);
    const result = await listStudentReports(1, 50);
    if (result.error) setError(result.error.message);
    else {
      setReports(result.data?.reports || []);
      setIsCompleted(result.data?.isCompleted ?? null);
      setHoursComplete(result.data?.hoursComplete ?? false);
      // Same rule as the server: approved requirements only; placed students are exempt.
      const placed = await getActiveAssignment().catch(() => null);
      setGatewayCleared(Boolean(placed) || getGatewayStatus((result.data?.reports || []).filter(r => r.status === 'approved')).isCleared);
    }
    setLoading(false);
  }, []);

  // Reload on every visit so the journal counts match what was just reviewed.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const handlePickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (!asset.name.toLowerCase().endsWith('.pdf') || (asset.mimeType && asset.mimeType !== 'application/pdf')) {
          setError('Only PDF files are accepted. Save or export your document as a PDF first.');
          return;
        }
        setAttachedFile({ uri: asset.uri, name: asset.name, size: asset.size, mimeType: asset.mimeType });
        setError('');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to select document.');
    }
  };

  const handleSubmit = async () => {
    setError(''); setSuccess('');
    if (!attachedFile) { setError('Please attach a PDF file.'); return; }
    setSubmitting(true);
    let result: Awaited<ReturnType<typeof submitStudentReport>>;
    try {
      result = await submitStudentReport({ report_type: selectedType, file_attachment: attachedFile, remarks: remarks.trim() || undefined });
    } catch {
      result = { data: null, error: { code: 'SERVER_FAILURE', message: 'The submission failed. Check your connection and try again.' } };
    } finally {
      setSubmitting(false);
    }
    if (result.error) { setError(result.error.message); return; }
    if (selectedType === WEEKLY_JOURNAL_TYPE) void refreshWeeklyJournalReminder(); // this week is done: drop today's reminder
    const routedTo = describeReportType(selectedType).reviewer === 'Supervisor' ? 'your HTE Supervisor' : 'your OJT Coordinator';
    setSuccess(`${describeReportType(selectedType).label} submitted. It was sent to ${routedTo} for review.`);
    setAttachedFile(null); setRemarks(''); setSelectedType(WEEKLY_JOURNAL_TYPE);
    void load();
  };

  const journals = reports.filter(r => describeReportType(r.report_type).label === WEEKLY_JOURNAL_TYPE);
  const approvedJournals = journals.filter(r => r.supervisor_decision === 'approved').length;
  const pendingJournals = journals.filter(r => !r.supervisor_decision).length;
  const returnedJournals = journals.filter(r => r.supervisor_decision === 'returned').length;
  // A rejected Final Report can be redone; anything else means the Coordinator already has one.
  const finalSent = reports.some(r => r.report_type === FINAL_REPORT_TYPE && r.status !== 'rejected');

  const handleBuildDraft = async () => {
    setCompiling(true); setError(''); setSuccess('');
    const result = await compileWeeklyJournals();
    setCompiling(false);
    if (result.error || !result.data) { setError(result.error?.message ?? 'Could not build your Final Report.'); return; }
    setDraft({ file_path: result.data.file_path, signedUrl: result.data.signedUrl });
    const skipped = result.data.notIncluded.length;
    setSuccess(`${result.data.included} journals were merged into one PDF. Open it to check, then submit it.${skipped ? ` ${skipped} could not be included (not a readable PDF).` : ''}`);
  };

  const handleSubmitDraft = async () => {
    if (!draft) return;
    setSendingDraft(true); setError(''); setSuccess('');
    const result = await submitFinalReportDraft(draft.file_path);
    setSendingDraft(false);
    if (result.error) { setError(result.error.message); return; }
    setDraft(null);
    setSuccess('Final Report submitted. It was sent to your OJT Coordinator for review.');
    void load();
  };

  if (loading) {
    return <View style={s.center}><ActivityIndicator size="large" color={t.accent} /></View>;
  }

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TopBar />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Submit</Text>
        <Text style={s.subtitle}>Weekly journals and your Final Report (PDF only). Each type shows who reviews it.</Text>

        {!!success && (
          <View style={s.alertSuccess}>
            <Ionicons name="checkmark-circle" size={18} color={t.accent} />
            <Text style={s.alertSuccessText}>{success}</Text>
          </View>
        )}
        {!!error && (
          <View style={s.alertError}>
            <Ionicons name="alert-circle" size={18} color={t.danger} />
            <Text style={s.alertErrorText}>{error}</Text>
            <TouchableOpacity onPress={() => setError('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Dismiss error">
              <Ionicons name="close" size={16} color={t.danger} />
            </TouchableOpacity>
          </View>
        )}

        {isCompleted === true ? (
          <Text style={s.subtitle}>Your OJT is completed. Academic records are read-only.</Text>
        ) : !gatewayCleared ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Submissions are locked</Text>
            <Text style={s.cardBody}>Finish your pre-deployment requirements first. Once your OJT Coordinator approves all four, you can submit journals and your Final Report here.</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Requirements')} style={s.primaryBtn} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.primaryBtnText}>Open requirements</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={s.card}>
              <Text style={s.fieldLabel}>Document Type</Text>
              <View style={s.typeWrap}>
                {STUDENT_REPORT_TYPES.map((type) => (
                  <TouchableOpacity key={type} onPress={() => setSelectedType(type)} style={[s.typePill, selectedType === type && s.typePillActive]} activeOpacity={0.8}>
                    <Text style={[s.typePillText, selectedType === type && s.typePillTextActive]}>{describeReportType(type).label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={s.hintRow}>
                <Ionicons name="paper-plane-outline" size={14} color={t.accent} />
                <Text style={s.hintText}>{reviewerHint(selectedType)}</Text>
              </View>

              <Text style={s.fieldLabel}>Attach Document File</Text>
              {attachedFile ? (
                <View style={s.attachedCard}>
                  <Ionicons name="document-text" size={22} color={t.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.attachedName} numberOfLines={1}>{attachedFile.name}</Text>
                    <Text style={s.attachedSize}>{formatFileSize(attachedFile.size) || 'Ready to upload'}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setAttachedFile(null)} style={s.removeBtn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Remove attached file">
                    <Ionicons name="trash-outline" size={18} color={t.danger} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity onPress={handlePickDocument} style={s.attachBtn} activeOpacity={0.8}>
                  <Ionicons name="cloud-upload-outline" size={20} color={t.accent} />
                  <Text style={s.attachBtnText}>Choose PDF</Text>
                </TouchableOpacity>
              )}

              <Text style={s.fieldLabel}>Student Remarks (Optional)</Text>
              <TextInput value={remarks} onChangeText={setRemarks} placeholder="Add any notes for your reviewer..." placeholderTextColor={t.muted}
                style={[s.input, { height: 76, textAlignVertical: 'top' }]} multiline />

              <TouchableOpacity onPress={handleSubmit} disabled={submitting} style={[s.primaryBtn, submitting && { opacity: 0.7 }]} activeOpacity={0.85}>
                {submitting ? <ActivityIndicator color={t.onAccent} /> : <Text style={s.primaryBtnText}>Submit Report</Text>}
              </TouchableOpacity>
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>Build my Final Report</Text>
              <Text style={s.cardBody}>Merges all your Weekly Journals into one PDF. Check it, then submit it as your Final Report, or upload your own completed version above.</Text>
              <Text style={s.cardMeta}>{journals.length} journals · {approvedJournals} approved · {pendingJournals} waiting for Supervisor · {returnedJournals} returned</Text>
              {finalSent ? (
                <Text style={[s.cardNote, { color: t.accent }]}>Your Final Report is with your OJT Coordinator.</Text>
              ) : !hoursComplete ? (
                <Text style={s.cardNote}>Unlocks when you complete your Required Hours.</Text>
              ) : draft ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  {!!draft.signedUrl && (
                    <TouchableOpacity onPress={() => Linking.openURL(draft.signedUrl!)} style={s.secondaryBtn} activeOpacity={0.85}>
                      <Text style={s.secondaryBtnText}>Open draft</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={handleSubmitDraft} disabled={sendingDraft} style={[s.primaryBtn, { flex: 1, marginTop: 0 }, sendingDraft && { opacity: 0.5 }]} activeOpacity={0.85}>
                    {sendingDraft ? <ActivityIndicator color={t.onAccent} /> : <Text style={s.primaryBtnText}>Submit as Final Report</Text>}
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity onPress={handleBuildDraft} disabled={compiling || journals.length === 0}
                  style={[s.primaryBtn, (compiling || journals.length === 0) && { opacity: 0.5 }]} activeOpacity={0.85}>
                  {compiling ? <ActivityIndicator color={t.onAccent} /> : <Text style={s.primaryBtnText}>Build draft</Text>}
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </ScrollView>
      <NetworkToast isOffline={isOffline} />
    </KeyboardAvoidingView>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingTop: 8, gap: 14 },
  title: { fontSize: 28, fontWeight: '800', color: t.ink },
  subtitle: { fontSize: 13, color: t.muted, lineHeight: 18 },
  alertSuccess: { backgroundColor: t.tint, borderWidth: 1, borderColor: t.accent, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  alertSuccessText: { color: t.ink, fontSize: 13, fontWeight: '700', flex: 1 },
  alertError: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.danger, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  alertErrorText: { color: t.danger, fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 },
  card: { backgroundColor: t.surface, borderRadius: 20, borderWidth: 1, borderColor: t.line, padding: 18 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: t.ink },
  cardBody: { fontSize: 13, color: t.muted, marginTop: 6, lineHeight: 18 },
  cardMeta: { fontSize: 12, color: t.text, marginTop: 10 },
  cardNote: { fontSize: 12, fontWeight: '700', color: t.muted, marginTop: 12 },
  fieldLabel: { fontSize: 12, fontWeight: '800', color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 8 },
  typeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typePill: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: t.line, backgroundColor: t.bg },
  typePillActive: { backgroundColor: t.accent, borderColor: t.accent },
  typePillText: { fontSize: 13, fontWeight: '700', color: t.text },
  typePillTextActive: { color: t.onAccent },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  hintText: { fontSize: 12, fontWeight: '700', color: t.accent, flex: 1 },
  attachBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.accent },
  attachBtnText: { fontSize: 14, fontWeight: '800', color: t.accent },
  attachedCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: t.tint },
  attachedName: { fontSize: 14, fontWeight: '700', color: t.ink },
  attachedSize: { fontSize: 11, color: t.muted, marginTop: 2 },
  removeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 12, fontSize: 14, color: t.text, backgroundColor: t.bg },
  primaryBtn: { minHeight: 50, borderRadius: 14, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginTop: 16 },
  primaryBtnText: { color: t.onAccent, fontSize: 15, fontWeight: '800' },
  secondaryBtn: { minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: t.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  secondaryBtnText: { color: t.accent, fontSize: 14, fontWeight: '800' },
});
