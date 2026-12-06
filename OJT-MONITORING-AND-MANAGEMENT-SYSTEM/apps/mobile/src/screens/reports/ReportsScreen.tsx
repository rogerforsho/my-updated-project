import { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, FlatList, RefreshControl,
  ActivityIndicator, StyleSheet,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { StudentStackParamList } from '../../navigation/types';
import { Ionicons } from '@expo/vector-icons';
import { listStudentReports } from '../../services/reports';
import { isNetworkAvailable } from '../../lib/syncEngine';
import NetworkToast from '../../components/NetworkToast';
import { describeReportType, type DbReport } from '@ojt/shared';
import TopBar from '../../components/TopBar';
import CompanyRequestModal from '../../components/CompanyRequestModal';
import IncidentReportModal from '../../components/IncidentReportModal';
import { useMemo } from 'react';
import { useTheme, type Theme } from '../../themeContext';

export default function ReportsScreen() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const navigation = useNavigation<NativeStackNavigationProp<StudentStackParamList>>();
  const [reports, setReports] = useState<DbReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [companyRequestOpen, setCompanyRequestOpen] = useState(false);
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [isCompleted, setIsCompleted] = useState<boolean | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const online = await isNetworkAvailable();
    setIsOffline(!online);
    const result = await listStudentReports(1, 50);
    if (result.error) {
      setError(result.error.message);
    } else {
      setReports(result.data?.reports || []);
      setIsCompleted(result.data?.isCompleted ?? null);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  // Reload on every visit so a report just sent from the Submit tab appears here.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={t.accent} />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <TopBar />
      {/* Top Header */}
      <View style={s.header}>
        <View>
          <Text style={s.headerKicker}>Colegio de Montalban OJT</Text>
          <Text style={s.title}>Practicum Reports</Text>
          <Text style={s.subtitle}>Requirements, weekly journals & final report (PDF only)</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <TouchableOpacity onPress={() => navigation.navigate('Requirements')} style={s.btnSubmitHeader} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Open your pre-deployment requirements">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="checkbox" size={16} color={t.onAccent} />
            <Text style={s.btnSubmitHeaderText}>Requirements</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setIncidentOpen(true)} style={s.btnSubmitHeader} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Report a confidential concern to your OJT Coordinator">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="shield-checkmark" size={16} color={t.onAccent} />
            <Text style={s.btnSubmitHeaderText}>Report concern</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setCompanyRequestOpen(true)} style={s.btnSubmitHeader} activeOpacity={0.85}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="business" size={16} color={t.onAccent} />
            <Text style={s.btnSubmitHeaderText}>Request HTE</Text>
          </View>
        </TouchableOpacity>
        </View>
      </View>

      {/* Alerts */}
      {isCompleted === true && <Text style={s.subtitle}>Your OJT is completed. Academic records are read-only.</Text>}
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

      {/* Reports List */}
      <FlatList
        data={reports}
        keyExtractor={(item) => item.report_id}
        contentContainerStyle={s.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[t.accent]} />}
        ListEmptyComponent={
          <View style={s.emptyBox}>
            <Ionicons name="document-text-outline" size={44} color={t.muted} style={{ marginBottom: 8 }} />
            <Text style={s.emptyTitle}>No reports submitted yet</Text>
            <Text style={s.emptySub}>
              {isCompleted ? 'Your completed OJT records are read-only.' : 'Open the Submit tab to upload your weekly journal as a PDF.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={s.reportCard}>
            <View style={s.cardTopRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Ionicons name="document-attach-outline" size={18} color={t.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={s.reportType}>{describeReportType(item.report_type).label}</Text>
                  <Text style={s.dateText}>{describeReportType(item.report_type).reviewer === 'Supervisor' ? 'HTE Supervisor review' : 'OJT Coordinator review'}</Text>
                </View>
              </View>

              <View style={[
                s.statusBadge,
                item.status === 'reviewed' || item.status === 'approved' || item.supervisor_decision === 'approved' ? s.badgeGreen : s.badgeAmber
              ]}>
                <Text style={[
                  s.statusBadgeText,
                  item.status === 'reviewed' || item.status === 'approved' || item.supervisor_decision === 'approved' ? s.textGreen : s.textAmber
                ]}>
                  {item.supervisor_decision === 'approved' ? 'Supervisor approved' : item.supervisor_decision === 'returned' ? 'Returned for correction' : item.status === 'approved' || item.status === 'reviewed' ? 'Coordinator approved' : item.status === 'rejected' ? 'Coordinator returned' : 'Pending review'}
                </Text>
              </View>
            </View>

            <Text style={s.dateText}>
              Submitted on {new Date(item.submission_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
            </Text>

            <View style={s.fileBox}>
              <Text style={s.fileText} numberOfLines={1}>
                {item.file_path}
              </Text>
            </View>

            {!!item.remarks && (
              <View style={s.remarksBox}>
                <Text style={s.remarksLabel}>{item.status === 'rejected' ? 'Coordinator note (fix and resubmit):' : 'Remarks:'}</Text>
                <Text style={s.remarksText}>{item.remarks}</Text>
              </View>
            )}
          </View>
        )}
      />

      <CompanyRequestModal visible={companyRequestOpen} onClose={() => setCompanyRequestOpen(false)} />
      <IncidentReportModal visible={incidentOpen} onClose={() => setIncidentOpen(false)} />

      <NetworkToast isOffline={isOffline} />
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, backgroundColor: t.bg, justifyContent: 'center', alignItems: 'center' },
  header: {
    backgroundColor: t.surface,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 15,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: t.line,
  },
  headerKicker: {
    color: '#A8792B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  title: { color: t.ink, fontSize: 20, fontWeight: '800', marginTop: 2 },
  subtitle: { color: t.muted, fontSize: 11, marginTop: 2 },
  btnSubmitHeader: {
    backgroundColor: t.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: t.accent,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  btnSubmitHeaderText: { color: t.onAccent, fontSize: 12, fontWeight: '800', letterSpacing: 0.2 },
  listContent: { padding: 20, gap: 14 },
  alertSuccess: {
    backgroundColor: t.tint,
    borderWidth: 1,
    borderColor: t.accent,
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 20,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  alertSuccessText: { color: t.ink, fontSize: 13, fontWeight: '700', flex: 1 },
  alertError: {
    backgroundColor: t.dangerBg,
    borderWidth: 1,
    borderColor: t.danger,
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 20,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  alertErrorText: { color: t.danger, fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 },
  reportCard: {
    backgroundColor: t.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.line,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  reportType: { fontSize: 14, fontWeight: '800', color: t.text },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeGreen: { backgroundColor: t.tint },
  textGreen: { color: t.ink, fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  badgeAmber: { backgroundColor: t.warnBg },
  textAmber: { color: t.warnFg, fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  dateText: { fontSize: 11, color: t.muted, marginBottom: 10 },
  fileBox: { backgroundColor: t.bg, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: t.line },
  fileText: { fontSize: 12, color: t.text, fontWeight: '500' },
  remarksBox: { marginTop: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8 },
  remarksLabel: { fontSize: 11, fontWeight: '700', color: t.muted, marginBottom: 2 },
  remarksText: { fontSize: 12, color: t.text },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: t.text, marginBottom: 4 },
  emptySub: { fontSize: 12, color: t.muted, textAlign: 'center', maxWidth: 260 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: t.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 16,
    maxHeight: '88%',
    display: 'flex',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: t.line,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: t.ink },
  modalSubtitle: { fontSize: 11, color: t.muted, fontWeight: '500', marginTop: 1 },
  modalScroll: { flexShrink: 1 },
  modalScrollContent: { paddingBottom: 14 },
  modalFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: t.line,
    backgroundColor: t.surface,
  },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: t.text, marginBottom: 6, marginTop: 10 },
  typeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  typePill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: t.bg, borderWidth: 1, borderColor: t.line },
  typePillActive: { backgroundColor: t.accent, borderColor: t.accent },
  typePillText: { fontSize: 11, fontWeight: '600', color: t.text },
  typePillTextActive: { color: '#ffffff', fontWeight: '800' },
  btnAttachFile: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: t.tint,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: t.accent,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  btnAttachFileText: {
    fontSize: 13,
    fontWeight: '700',
    color: t.ink,
  },
  attachedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.tint,
    borderWidth: 1,
    borderColor: t.okFg,
    borderRadius: 12,
    padding: 12,
  },
  attachedIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: t.tint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  attachedFileName: {
    fontSize: 13,
    fontWeight: '700',
    color: t.text,
  },
  attachedFileSize: {
    fontSize: 11,
    fontWeight: '500',
    color: '#16a34a',
    marginTop: 2,
  },
  btnRemoveAttachment: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: t.dangerBg,
  },
  orDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 10,
    gap: 8,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: t.line,
  },
  orText: {
    fontSize: 10,
    fontWeight: '800',
    color: t.muted,
    letterSpacing: 0.5,
  },
  input: { borderWidth: 1.5, borderColor: t.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: t.text, backgroundColor: t.bg },
  modalBtnRow: { flexDirection: 'row', gap: 10 },
  btnCancelModal: { flex: 1, backgroundColor: t.bg, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: t.line },
  btnCancelModalText: { color: t.text, fontSize: 13, fontWeight: '800' },
  btnSubmitModal: { flex: 2, backgroundColor: t.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(228,219,196,0.3)' },
  btnSubmitModalText: { color: t.onAccent, fontSize: 13, fontWeight: '800' },
});
