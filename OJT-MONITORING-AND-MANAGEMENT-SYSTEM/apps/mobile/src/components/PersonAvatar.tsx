import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useTheme } from '../themeContext';

/** Another person's Profile Photo, or their initial when they have none, are not linked to you, or it fails to load. */
export default function PersonAvatar({ name, url, size = 32 }: { name: string; url?: string | null; size?: number }) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  if (url && !failed)
    return <Image source={{ uri: url }} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.tint }} accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.accent, fontSize: size * 0.42, fontWeight: '800' }}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}
