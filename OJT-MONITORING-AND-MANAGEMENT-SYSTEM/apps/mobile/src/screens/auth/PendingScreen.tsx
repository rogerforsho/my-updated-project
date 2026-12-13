import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../navigation/types';
import { colors, fonts } from '../../theme';
import AuthShell, { AuthFootnote, PrimaryButton } from './AuthShell';

type Props = { navigation: NativeStackNavigationProp<AuthStackParamList, 'Pending'> };

// Numbered, not ticked: none of these steps is done yet.
const STEPS = [
  'Confirm your email. Open the message we sent and tap "Confirm my email address". Your OJT Coordinator cannot approve you until this is done.',
  'Your OJT Coordinator verifies your student number and 4th-year standing (ICS / IBE).',
  'Your training company and supervisor are linked to your account.',
  'Sign in to log attendance and track your rendered hours.',
];

export default function PendingScreen({ navigation }: Props) {
  return (
    <AuthShell
      headline="Registration under review."
      subline="Your registration was submitted. Your OJT Coordinator reviews it before you can sign in."
    >
      <View style={s.card}>
        <Text style={s.cardTitle}>What happens next</Text>
        {STEPS.map((text, i) => (
          <View key={i} style={s.row}>
            <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
            <Text style={s.rowText}>{text}</Text>
          </View>
        ))}
      </View>
      <PrimaryButton label="Return to sign in" onPress={() => navigation.navigate('SignIn')} />
      <AuthFootnote>Can't find the email? Check your Spam folder.</AuthFootnote>
    </AuthShell>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 16, marginBottom: 12 },
  cardTitle: { fontFamily: fonts.bold, fontSize: 14, color: '#26372D', marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12, marginBottom: 12, alignItems: 'flex-start' },
  num: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { fontFamily: fonts.bold, fontSize: 12, color: '#FFFFFF' },
  rowText: { flex: 1, fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
});
