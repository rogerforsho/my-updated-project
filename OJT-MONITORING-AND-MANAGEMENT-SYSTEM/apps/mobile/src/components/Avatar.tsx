import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useAvatarUrl } from '../lib/avatar';
import { useTheme } from '../themeContext';

/** Round profile photo, or the student's initial on the accent color when there is none (or it fails to load). */
export default function Avatar({ size, initial }: { size: number; initial: string }) {
  const t = useTheme();
  const url = useAvatarUrl();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  if (url && !failed)
    return <Image source={{ uri: url }} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.tint }} accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.onAccent, fontSize: size * 0.42, fontWeight: '800' }}>{initial}</Text>
    </View>
  );
}
