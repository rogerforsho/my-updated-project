import { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, RefreshControl, Modal, TextInput, ActivityIndicator,
  StyleSheet, KeyboardAvoidingView, Platform, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { checkPlacementDetails, checkResumeInput, GATEWAY_DOCUMENT_SPECS, type EducationEntry, type RequirementState, type RequirementStep } from '@ojt/shared';
import {
  buildResume, getRequirementDraftUrl, getRequirementFileUrl, loadRequirements, submitRequirementUpload, type RequirementsState,
} from '../../services/requirements';
import { useMemo } from 'react';
import { useTheme, type Theme } from '../../themeContext';

type Open = 'resume' | 'placement' | 'endorsement' | 'waiver' | null;

const makeBadge = (t: Theme): Record<RequirementState, { label: string; color: string; bg: string; icon: keyof typeof Ionicons.glyphMap }> => ({
  locked: { label: 'Locked', color: t.muted, bg: t.tint, icon: 'lock-closed' },
  pending: { label: 'To do', color: t.ink, bg: t.tint, icon: 'ellipse-outline' },
  for_review: { label: 'For review', color: t.warnFg, bg: t.warnBg, icon: 'time' },
  approved: { label: 'Approved', color: t.ink, bg: t.okBg, icon: 'checkmark-circle' },
  rejected: { label: 'Returned', color: t.danger, bg: t.dangerBg, icon: 'alert-circle' },
});

const LEVELS = ['Elementary', 'Junior High School', 'Senior High School', 'Technical-Vocational'] as const;

async function pickPdf(): Promise<{ uri: string; name: string } | { error: string } | null> {
  try {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return null;
    const asset = result.assets[0];
    if (!asset.name.toLowerCase().endsWith('.pdf') || (asset.mimeType && asset.mimeType !== 'application/pdf'))
      return { error: 'Only PDF files are accepted. Save or export your document as a PDF first.' };
    return { uri: asset.uri, name: asset.name };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to select the document.' };
  }
}

export default function RequirementsScreen() {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [state, setState] = useState<RequirementsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState<Open>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadRequirements();
    if (result.error) setError(result.error.message);
    else { setError(''); setState(result.data); }
    setLoading(false);
    setRefreshing(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = async (key: string, get: () => Promise<{ data: { signedUrl: string | null } | null; error: { message: string } | null }>) => {
    setOpening(key);
    setError('');
    const result = await get();
    setOpening(null);
    if (result.error || !result.data?.signedUrl) { setError(result.error?.message ?? 'Could not open the document.'); return; }
    Linking.openURL(result.data.signedUrl).catch(() => setError('Could not open the document on this device.'));
  };

  const done = (message: string) => { setModal(null); setNotice(message); load(); };

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color={t.ink} /></View>;
  const steps = state?.steps ?? [];
  const approved = steps.filter(step => step.state === 'approved').length;

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={t.ink} />}>
        <Text style={s.kicker}>Pre-deployment</Text>
        <Text style={s.title}>Requirements</Text>
        <Text style={s.sub}>{approved} of {GATEWAY_DOCUMENT_SPECS.length} approved. Finish them in order; your OJT Coordinator reviews each one.</Text>

        {!!error && <View style={[s.alert, s.alertError]}><Text style={s.alertErrorText}>{error}</Text></View>}
        {!!notice && <View style={s.alert}><Text style={s.alertText}>{notice}</Text></View>}
        {state?.clearedEarlier && (
          <View style={s.alert}><Text style={s.alertText}>You are already cleared: your earlier requirements were approved. Nothing more to submit.</Text></View>
        )}

        {steps.map((step, i) => {
          const badge = makeBadge(t)[step.state];
          const locked = !step.unlocked || !!state?.clearedEarlier;
          const canAct = !locked && (step.state === 'pending' || step.state === 'rejected');
          const spec = GATEWAY_DOCUMENT_SPECS[i];
          return (
            <View key={step.id} style={[s.card, locked && s.cardLocked]}>
              <View style={s.cardHead}>
                <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
                <Text style={s.cardTitle}>{step.name}</Text>
                <View style={[s.badge, { backgroundColor: badge.bg }]}>
                  <Ionicons name={badge.icon} size={12} color={badge.color} />
                  <Text style={[s.badgeText, { color: badge.color }]}>{badge.label}</Text>
                </View>
              </View>
              {!!spec.hint && <Text style={s.hint}>{spec.hint}</Text>}
              {step.state === 'rejected' && (
                <View style={[s.alert, s.alertError, { marginTop: 10, marginBottom: 0 }]}>
                  <Text style={s.alertErrorText}>{step.remarks ? `Coordinator remarks: ${step.remarks}` : 'Your OJT Coordinator returned this document. Fix it and submit again.'}</Text>
                </View>
              )}
              <View style={s.actions}>
                {(step.id === 'endorsement' || step.id === 'waiver') && step.unlocked && !state?.clearedEarlier && step.state !== 'approved' && (
                  <Btn label="Download draft" icon="download-outline" busy={opening === `draft-${step.id}`} secondary
                    onPress={() => open(`draft-${step.id}`, () => getRequirementDraftUrl(step.id as 'endorsement' | 'waiver'))} />
                )}
                {canAct && (
                  <Btn
                    label={step.id === 'resume' ? (step.state === 'rejected' ? 'Rebuild resume' : 'Build resume') : step.state === 'rejected' ? 'Upload again' : 'Upload PDF'}
                    icon={step.id === 'resume' ? 'create-outline' : 'cloud-upload-outline'}
                    onPress={() => { setNotice(''); setModal(step.id as Open); }}
                  />
                )}
                {step.report_id && (step.state === 'for_review' || step.state === 'approved' || step.state === 'rejected') && (
                  <Btn label="View / download PDF" icon="document-text-outline" secondary busy={opening === step.report_id}
                    onPress={() => open(step.report_id!, () => getRequirementFileUrl(step.report_id!))} />
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>

      {modal === 'resume' && <ResumeModal initial={state?.resume ?? null} onClose={() => setModal(null)} onDone={() => done('Resume built and sent to your OJT Coordinator for review.')} />}
      {(modal === 'placement' || modal === 'endorsement' || modal === 'waiver') && (
        <UploadModal stepId={modal} initial={state?.placement ?? null} onClose={() => setModal(null)}
          onDone={() => done(`${GATEWAY_DOCUMENT_SPECS.find(sp => sp.id === modal)?.name} submitted. It was sent to your OJT Coordinator for review.`)} />
      )}
    </View>
  );
}

function Btn({ label, icon, onPress, secondary, busy }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; secondary?: boolean; busy?: boolean }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}
      style={[s.btn, secondary && s.btnSecondary, busy && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator size="small" color={secondary ? t.ink : t.surface} /> : <Ionicons name={icon} size={16} color={secondary ? t.ink : t.surface} />}
      <Text style={[s.btnText, secondary && { color: t.ink }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close-circle" size={26} color={t.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 4 }}>{children}</ScrollView>
          <View style={s.sheetFoot}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, value, onChange, multiline, keyboardType, maxLength, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; multiline?: boolean; keyboardType?: 'phone-pad' | 'email-address'; maxLength?: number; placeholder?: string;
}) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} multiline={multiline} keyboardType={keyboardType} autoCapitalize={keyboardType === 'email-address' ? 'none' : undefined} maxLength={maxLength} placeholder={placeholder}
        placeholderTextColor={t.muted} style={[s.input, multiline && { height: 84, textAlignVertical: 'top' }]} />
    </View>
  );
}

function ResumeModal({ initial, onClose, onDone }: { initial: RequirementsState['resume']; onClose: () => void; onDone: () => void }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [mobile, setMobile] = useState(initial?.mobile_number ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [skills, setSkills] = useState(initial?.skills ?? '');
  const [certs, setCerts] = useState(initial?.certifications ?? '');
  const [edu, setEdu] = useState<Record<string, { school: string; address: string; year: string }>>(() =>
    Object.fromEntries(LEVELS.map(level => {
      const old = (initial?.education as EducationEntry[] | undefined)?.find(e => e.level === level);
      return [level, { school: old?.school ?? '', address: old?.address ?? '', year: old?.year_graduated ?? '' }];
    })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    // A level counts only when its school is filled in.
    const education = LEVELS.filter(level => edu[level].school.trim()).map(level => ({ level, school: edu[level].school, address: edu[level].address, year_graduated: edu[level].year }));
    const input = { mobile_number: mobile, address, education, skills, certifications: certs };
    const checked = checkResumeInput(input);
    if (checked.error !== null) { setError(checked.error); return; }
    setBusy(true);
    const result = await buildResume(checked.value);
    setBusy(false);
    if (result.error) { setError(result.error.message); return; }
    onDone();
  };

  return (
    <Sheet title="Build your resume" onClose={onClose} footer={<Btn label={busy ? 'Building…' : 'Build and submit'} icon="checkmark" onPress={submit} busy={busy} />}>
      <Text style={s.hint}>Your name, email, program and student number come from your registration. Add the rest below.</Text>
      {!!error && <View style={[s.alert, s.alertError]}><Text style={s.alertErrorText}>{error}</Text></View>}
      <Field label="Mobile number" value={mobile} onChange={setMobile} keyboardType="phone-pad" maxLength={20} placeholder="+63 9XX XXX XXXX" />
      <Field label="Home address" value={address} onChange={setAddress} multiline maxLength={300} />
      <Text style={[s.label, { marginTop: 6 }]}>Education (fill in the schools you attended)</Text>
      {LEVELS.map(level => (
        <View key={level} style={s.eduBox}>
          <Text style={s.eduLevel}>{level}</Text>
          <Field label="School" value={edu[level].school} onChange={v => setEdu(e => ({ ...e, [level]: { ...e[level], school: v } }))} maxLength={120} />
          <Field label="Address" value={edu[level].address} onChange={v => setEdu(e => ({ ...e, [level]: { ...e[level], address: v } }))} maxLength={200} />
          <Field label="Year graduated" value={edu[level].year} onChange={v => setEdu(e => ({ ...e, [level]: { ...e[level], year: v.replace(/\D/g, '') } }))} keyboardType="phone-pad" maxLength={4} />
        </View>
      ))}
      <Field label="Skills" value={skills} onChange={setSkills} multiline maxLength={600} placeholder="For example: React, SQL, customer service" />
      <Field label="Projects, training and certifications (optional)" value={certs} onChange={setCerts} multiline maxLength={600} />
    </Sheet>
  );
}

function UploadModal({ stepId, initial, onClose, onDone }: { stepId: 'placement' | 'endorsement' | 'waiver'; initial: RequirementsState['placement']; onClose: () => void; onDone: () => void }) {
  const t = useTheme();
  const s = useMemo(() => makeStyles(t), [t]);
  const [company, setCompany] = useState(initial?.company_name ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [supervisor, setSupervisor] = useState(initial?.supervisor_name ?? '');
  const [position, setPosition] = useState(initial?.position ?? '');
  const [supEmail, setSupEmail] = useState(initial?.supervisor_email ?? '');
  const [supNumber, setSupNumber] = useState(initial?.supervisor_number ?? '');
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = GATEWAY_DOCUMENT_SPECS.find(sp => sp.id === stepId)!.name;

  const choose = async () => {
    const picked = await pickPdf();
    if (picked && 'error' in picked) setError(picked.error);
    else if (picked) { setFile(picked); setError(''); }
  };
  const submit = async () => {
    if (!file) { setError('Please attach the signed PDF.'); return; }
    let details;
    if (stepId === 'placement') {
      const checked = checkPlacementDetails({ company_name: company, address, supervisor_name: supervisor, position, supervisor_email: supEmail, supervisor_number: supNumber });
      if (checked.error !== null) { setError(checked.error); return; }
      details = checked.value;
    }
    setBusy(true);
    const result = await submitRequirementUpload(stepId, file, details);
    setBusy(false);
    if (result.error) { setError(result.error.message); return; }
    onDone();
  };

  return (
    <Sheet title={title} onClose={onClose} footer={<Btn label={busy ? 'Submitting…' : 'Submit for review'} icon="paper-plane-outline" onPress={submit} busy={busy} />}>
      {!!error && <View style={[s.alert, s.alertError]}><Text style={s.alertErrorText}>{error}</Text></View>}
      {stepId === 'placement' ? (
        <>
          <Text style={s.hint}>Enter the company and supervisor you are applying to. Your OJT Coordinator uses this to confirm the placement.</Text>
          <Field label="Company name" value={company} onChange={setCompany} maxLength={120} />
          <Field label="Company address" value={address} onChange={setAddress} multiline maxLength={200} />
          <Field label="Supervisor name" value={supervisor} onChange={setSupervisor} maxLength={100} />
          <Field label="Supervisor position" value={position} onChange={setPosition} maxLength={100} />
          <Field label="Supervisor email" value={supEmail} onChange={setSupEmail} keyboardType="email-address" maxLength={254} />
          <Field label="Supervisor contact number" value={supNumber} onChange={setSupNumber} keyboardType="phone-pad" maxLength={20} />
        </>
      ) : (
        <Text style={s.hint}>Upload the printed copy after it has been signed. PDF only, up to 25 MB.</Text>
      )}
      <Text style={s.label}>Signed {title} (PDF)</Text>
      <TouchableOpacity onPress={choose} style={s.pick} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Choose PDF">
        <Ionicons name={file ? 'document-text' : 'cloud-upload-outline'} size={20} color={t.ink} />
        <Text style={s.pickText} numberOfLines={1}>{file ? file.name : 'Choose PDF'}</Text>
      </TouchableOpacity>
    </Sheet>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1, color: t.muted, textTransform: 'uppercase' },
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg },
  content: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 28, fontWeight: '800', color: t.ink, marginTop: 2 },
  sub: { fontSize: 13, color: t.muted, marginTop: 4, marginBottom: 14 },
  alert: { backgroundColor: t.tint, borderRadius: 12, padding: 12, marginBottom: 12 },
  alertText: { fontSize: 13, color: t.ink, fontWeight: '600' },
  alertError: { backgroundColor: t.dangerBg },
  alertErrorText: { fontSize: 13, color: t.danger, fontWeight: '600' },
  card: { backgroundColor: t.surface, borderRadius: 16, borderWidth: 1, borderColor: t.line, padding: 14, marginBottom: 12 },
  cardLocked: { opacity: 0.65 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: t.ink, alignItems: 'center', justifyContent: 'center' },
  numText: { color: t.surface, fontWeight: '800', fontSize: 13 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: t.text },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  hint: { fontSize: 12, color: t.muted, marginTop: 8, marginBottom: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: t.ink, borderRadius: 12, paddingHorizontal: 14, minHeight: 42 },
  btnSecondary: { backgroundColor: t.tint, borderWidth: 1, borderColor: t.line },
  btnText: { color: t.surface, fontWeight: '700', fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(9,46,29,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: t.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: t.line },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: t.ink, flex: 1 },
  sheetFoot: { padding: 16, borderTopWidth: 1, borderTopColor: t.line },
  label: { fontSize: 12, fontWeight: '700', color: t.ink, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: t.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: t.text, backgroundColor: t.bg },
  eduBox: { borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 10, marginBottom: 8 },
  eduLevel: { fontSize: 13, fontWeight: '800', color: t.ink, marginBottom: 6 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: t.ink, borderRadius: 12, padding: 14, backgroundColor: t.tint },
  pickText: { flex: 1, color: t.ink, fontWeight: '600', fontSize: 14 },
});
