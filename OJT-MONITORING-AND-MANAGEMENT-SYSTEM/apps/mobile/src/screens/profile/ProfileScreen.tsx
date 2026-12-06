import { useState, useEffect } from 'react';
import { resolveRequiredHours } from '@ojt/shared';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Image,
  Alert,
  Platform,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { signOut, changeUserPassword } from '../../services/auth';
import { biometricsAvailable, getPin, setBiometrics } from '../../lib/pinAuth';
import ChangePinModal from './ChangePinModal';
import Avatar from '../../components/Avatar';
import { chooseAndUploadAvatar } from '../../lib/avatar';
import { useMemo } from 'react';
import { useTheme, useThemeControls, type Theme } from '../../themeContext';

export default function ProfileScreen() {
  const t = useTheme();
  const { preference, setPreference } = useThemeControls();
  const s = useMemo(() => makeStyles(t), [t]);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  // In-App Password Change State
  const [showSecurity, setShowSecurity] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showChangePin, setShowChangePin] = useState(false);
  const [pinMessage, setPinMessage] = useState('');
  const [bioEnabled, setBioEnabled] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    fetchProfile();
  }, []);

  function changePhoto() {
    if (photoBusy) return;
    const run = async (source: 'library' | 'camera') => {
      setPhotoBusy(true);
      const res = await chooseAndUploadAvatar(source);
      setPhotoBusy(false);
      if (res?.error) Alert.alert('Profile photo', res.error.message);
    };
    Alert.alert('Profile photo', 'Choose where your photo comes from.', [
      { text: 'Choose from library', onPress: () => { void run('library'); } },
      { text: 'Take a photo', onPress: () => { void run('camera'); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function fetchProfile() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: student } = await supabase
        .from('students')
        .select('*, users(full_name, email)')
        .eq('user_id', user.id)
        .maybeSingle();

      let assignment = null;
      if (student?.student_id) {
        const { data: assignData } = await supabase
          .from('student_assignments')
          .select(`
            *,
            companies ( company_name ),
            supervisors ( users ( full_name ) )
          `)
          .eq('student_id', student.student_id)
          .eq('assignment_status', 'active')
          .maybeSingle();
        assignment = assignData;
      }

      setProfile({ user, student, assignment });
      const record = await getPin(user.id);
      setBioEnabled(!!record?.biometrics);
      setBioAvailable(await biometricsAvailable());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  const getStrength = (pwd: string) => {
    if (!pwd) return 0;
    let score = 0;
    if (pwd.length >= 8) score += 25;
    if (pwd.length >= 12) score += 25;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 25;
    if (/[0-9]/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score += 25;
    return score;
  };

  const strength = getStrength(newPassword);

  async function handlePasswordChange() {
    setPwdMsg(null);
    if (!newPassword || newPassword.length < 8) {
      setPwdMsg({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPwdLoading(true);
    const result = await changeUserPassword(currentPassword, newPassword);
    setPwdLoading(false);

    if (result.error) {
      setPwdMsg({ type: 'error', text: result.error.message });
    } else {
      setPwdMsg({ type: 'success', text: 'Password successfully updated!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setShowSecurity(false), 2000);
    }
  }

  function handleSignOut() {
    Alert.alert(
      'Sign Out',
      "You'll sign in with your password next time. Your PIN stays on this phone.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            setLoggingOut(true);
            await signOut();
          },
        },
      ]
    );
  }

  async function toggleBiometrics(value: boolean) {
    const userId = profile?.user?.id;
    if (!userId) return;
    try {
      await setBiometrics(userId, value);
      setBioEnabled(value);
      setPinMessage('');
    } catch { setPinMessage('Could not change fingerprint unlock.'); }
  }

  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: t.accent }]}>
        <ActivityIndicator color={t.onAccent} size="large" />
      </View>
    );
  }

  const course = (profile?.student?.course || '').toUpperCase();
  const isICS = course.includes('BSIT') || course.includes('BSCS') || course.includes('BS-CPE') || course.includes('BSCPE') || course.includes('INFORMATION TECHNOLOGY') || course.includes('COMPUTER SCIENCE') || course.includes('COMPUTER ENGINEERING');
  const departmentName = isICS ? 'Institute of Computing Studies (ICS)' : 'Institute of Business and Entrepreneurship (IBE)';

  const supervisorUser = (profile?.assignment?.supervisors as any)?.users;
  const supervisorName = Array.isArray(supervisorUser)
    ? supervisorUser[0]?.full_name
    : supervisorUser?.full_name || 'Designated by Host';

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Profile Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={changePhoto} activeOpacity={0.85} style={s.photoWrap}
            accessibilityRole="button" accessibilityLabel="Change your profile photo">
            <Avatar size={96} initial={(profile?.student?.users?.full_name || profile?.user?.email || 'S').charAt(0).toUpperCase()} />
            <View style={s.photoBadge}>
              {photoBusy ? <ActivityIndicator size="small" color={t.accent} /> : <Ionicons name="camera" size={16} color={t.accent} />}
            </View>
          </TouchableOpacity>
          <Text style={s.name}>{profile?.student?.users?.full_name || profile?.user?.email || 'Student Trainee'}</Text>
          <Text style={s.email}>{profile?.user?.email}</Text>
          <View style={s.badge}>
            <Text style={s.badgeText}>{profile?.student?.course || 'BSIT'} • 4th Year Intern</Text>
          </View>
        </View>

        {/* Appearance */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Appearance</Text>
          <View style={s.themeRow}>
            {(['system', 'light', 'dark'] as const).map(mode => (
              <TouchableOpacity key={mode} onPress={() => setPreference(mode)} activeOpacity={0.85}
                accessibilityRole="button" accessibilityState={{ selected: preference === mode }} accessibilityLabel={`${mode} theme`}
                style={[s.themePill, preference === mode && s.themePillActive]}>
                <Text style={[s.themePillText, preference === mode && s.themePillTextActive]}>{mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Academic Details Card */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Academic Standing</Text>
          <View style={s.row}>
            <Text style={s.label}>Student Number</Text>
            <Text style={s.value}>{profile?.student?.student_number || 'N/A'}</Text>
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Text style={s.label}>Institution</Text>
            <Text style={s.value}>Colegio de Montalban</Text>
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Text style={s.label}>Department</Text>
            <Text style={s.value}>{departmentName}</Text>
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Text style={s.label}>Required Practicum</Text>
            <Text style={s.valueBold}>{resolveRequiredHours(profile?.student?.required_hours, profile?.student?.course)}.0 Hours</Text>
          </View>
        </View>

        {/* Host Training Establishment Card */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Host Training Placement</Text>
          <View style={s.row}>
            <Text style={s.label}>Company</Text>
            <Text style={s.value}>{profile?.assignment?.companies?.company_name || 'Assignment Pending'}</Text>
          </View>
          <View style={s.divider} />
          <View style={s.row}>
            <Text style={s.label}>Supervisor</Text>
            <Text style={s.value}>{supervisorName}</Text>
          </View>
        </View>

        {/* Account Security & Password Card */}
        <View style={s.card}>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            onPress={() => setShowSecurity(!showSecurity)}
            activeOpacity={0.7}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="key-outline" size={16} color={t.accent} />
              <Text style={s.cardTitleNoMargin}>Account Security & Password</Text>
            </View>
            <Ionicons name={showSecurity ? 'chevron-up' : 'chevron-down'} size={18} color={t.muted} />
          </TouchableOpacity>

          {showSecurity && (
            <View style={{ marginTop: 14 }}>
              <Text style={s.label}>Current Password</Text>
              <View style={s.passwordContainer}>
                <TextInput
                  style={s.passwordInput}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Enter current password..."
                  placeholderTextColor={t.muted}
                  secureTextEntry={!showCurrent}
                />
                <TouchableOpacity onPress={() => setShowCurrent(!showCurrent)} style={s.eyeButton}>
                  <Ionicons name={showCurrent ? 'eye-off-outline' : 'eye-outline'} size={16} color={t.muted} />
                </TouchableOpacity>
              </View>

              <Text style={s.label}>New Password</Text>
              <View style={s.passwordContainer}>
                <TextInput
                  style={s.passwordInput}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="Min. 8 characters..."
                  placeholderTextColor={t.muted}
                  secureTextEntry={!showNew}
                />
                <TouchableOpacity onPress={() => setShowNew(!showNew)} style={s.eyeButton}>
                  <Ionicons name={showNew ? 'eye-off-outline' : 'eye-outline'} size={16} color={t.muted} />
                </TouchableOpacity>
              </View>

              {newPassword.length > 0 && (
                <View style={{ marginBottom: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={{ fontSize: 10, color: t.muted }}>Strength:</Text>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: strength <= 25 ? '#e11d48' : strength <= 50 ? '#d97706' : strength <= 75 ? '#2563eb' : '#059669' }}>
                      {strength <= 25 ? 'Weak' : strength <= 50 ? 'Fair' : strength <= 75 ? 'Good' : 'Strong'}
                    </Text>
                  </View>
                  <View style={{ height: 4, backgroundColor: t.bg, borderRadius: 2, overflow: 'hidden' }}>
                    <View
                      style={{
                        height: '100%',
                        width: `${strength}%`,
                        backgroundColor: strength <= 25 ? '#e11d48' : strength <= 50 ? '#d97706' : strength <= 75 ? '#2563eb' : '#059669',
                      }}
                    />
                  </View>
                </View>
              )}

              <Text style={s.label}>Confirm New Password</Text>
              <View style={s.passwordContainer}>
                <TextInput
                  style={s.passwordInput}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Confirm new password..."
                  placeholderTextColor={t.muted}
                  secureTextEntry={!showConfirm}
                />
                <TouchableOpacity onPress={() => setShowConfirm(!showConfirm)} style={s.eyeButton}>
                  <Ionicons name={showConfirm ? 'eye-off-outline' : 'eye-outline'} size={16} color={t.muted} />
                </TouchableOpacity>
              </View>

              {!!pwdMsg && (
                <View style={pwdMsg.type === 'success' ? s.alertSuccess : s.alertError}>
                  <Text style={pwdMsg.type === 'success' ? s.alertSuccessText : s.alertErrorText}>
                    {pwdMsg.text}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={s.savePwdBtn}
                onPress={handlePasswordChange}
                disabled={pwdLoading}
                activeOpacity={0.85}
              >
                {pwdLoading ? (
                  <ActivityIndicator color={t.onAccent} size="small" />
                ) : (
                  <Text style={s.savePwdBtnText}>Update Password</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Quick-Login PIN</Text>
          <TouchableOpacity style={s.pinRow} onPress={() => { setPinMessage(''); setShowChangePin(true); }} accessibilityRole="button" accessibilityLabel="Change PIN">
            <Ionicons name="keypad-outline" size={20} color={t.accent} />
            <Text style={s.pinRowText}>Change PIN</Text>
            <Ionicons name="chevron-forward" size={18} color={t.muted} />
          </TouchableOpacity>
          {bioAvailable && (
            <View style={s.pinRow}>
              <Ionicons name="finger-print" size={20} color={t.accent} />
              <Text style={s.pinRowText}>Fingerprint or face unlock</Text>
              <Switch
                value={bioEnabled}
                onValueChange={(value) => void toggleBiometrics(value)}
                trackColor={{ true: t.accent, false: t.line }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Fingerprint or face unlock"
              />
            </View>
          )}
          {!!pinMessage && <Text accessibilityRole="alert" style={s.label}>{pinMessage}</Text>}
        </View>

        {/* System Status Notice */}
        <View style={s.infoCard}>
          <Ionicons name="shield-checkmark-outline" size={16} color={t.accent} />
          <Text style={s.infoText}>Colegio de Montalban OJT Practicum Platform</Text>
        </View>

        {/* Single Dedicated Sign Out Button */}
        <TouchableOpacity style={s.signOutBtn} onPress={handleSignOut} disabled={loggingOut} activeOpacity={0.85}>
          {loggingOut ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="log-out-outline" size={18} color="#ffffff" />
              <Text style={s.signOutBtnText}>Sign Out</Text>
            </View>
          )}
        </TouchableOpacity>
      </ScrollView>
      {showChangePin && profile?.user?.id && (
        <ChangePinModal
          userId={profile.user.id}
          onClose={() => setShowChangePin(false)}
          onDone={() => { setShowChangePin(false); setPinMessage('Your PIN was updated.'); }}
          onLocked={async () => { setShowChangePin(false); await signOut({ forgetDevice: true }); }}
        />
      )}
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  themeRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  themePill: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.line, backgroundColor: t.bg },
  themePillActive: { backgroundColor: t.accent, borderColor: t.accent },
  themePillText: { fontSize: 14, fontWeight: '700', color: t.text },
  themePillTextActive: { color: t.onAccent },
  photoWrap: { width: 96, height: 96, marginBottom: 12 },
  photoBadge: { position: 'absolute', right: -2, bottom: -2, width: 32, height: 32, borderRadius: 16, backgroundColor: '#E4DBC4', alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, backgroundColor: t.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { padding: 20, paddingBottom: 40 },
  header: {
    backgroundColor: t.accent,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(228,219,196,0.3)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  logoContainer: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: t.surface,
    padding: 5,
    marginBottom: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: '100%', height: '100%' },
  name: { fontSize: 18, fontWeight: '800', color: '#ffffff', textAlign: 'center', marginBottom: 2 },
  email: { fontSize: 12, color: t.muted, textAlign: 'center', marginBottom: 12 },
  badge: {
    backgroundColor: 'rgba(228,219,196,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(228,219,196,0.4)',
  },
  badgeText: { fontSize: 11, fontWeight: '800', color: t.onAccent, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: {
    backgroundColor: t.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: t.line,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardTitle: { fontSize: 11, fontWeight: '800', color: t.ink, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 14 },
  cardTitleNoMargin: { fontSize: 11, fontWeight: '800', color: t.ink, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 12, color: t.muted, fontWeight: '600', marginBottom: 4 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: t.line },
  pinRowText: { flex: 1, fontSize: 14, fontWeight: '700', color: t.text },
  value: { fontSize: 13, fontWeight: '700', color: t.text, flex: 1, textAlign: 'right' },
  valueBold: { fontSize: 14, fontWeight: '900', color: t.ink },
  divider: { height: 1, backgroundColor: t.bg, marginVertical: 10 },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: t.line,
    borderRadius: 12,
    backgroundColor: t.bg,
    marginBottom: 12,
    paddingRight: 8,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: t.text,
  },
  eyeButton: { padding: 4 },
  savePwdBtn: {
    backgroundColor: t.accent,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  savePwdBtnText: { color: t.onAccent, fontWeight: '800', fontSize: 13 },
  alertError: {
    backgroundColor: t.dangerBg,
    borderWidth: 1,
    borderColor: t.danger,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  alertErrorText: { fontSize: 11, color: t.danger, fontWeight: '600' },
  alertSuccess: {
    backgroundColor: t.tint,
    borderWidth: 1,
    borderColor: t.okFg,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  alertSuccessText: { fontSize: 11, color: t.okFg, fontWeight: '700' },
  infoCard: {
    backgroundColor: t.tint,
    borderWidth: 1,
    borderColor: t.tint,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  infoText: { fontSize: 11, color: t.ink, fontWeight: '700', textAlign: 'center' },
  signOutBtn: {
    backgroundColor: '#e11d48',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#e11d48',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  signOutBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
});
