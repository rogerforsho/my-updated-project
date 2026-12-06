import type { ComponentType } from 'react';
import { View } from 'react-native';
import { useEffect } from 'react';
import { courseDepartment } from '@ojt/shared';
import { supabase } from '../lib/supabase';
import { useTheme, useThemeControls, type Theme } from '../themeContext';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import type { StudentStackParamList, StudentTabParamList } from './types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AttendanceScreen from '../screens/attendance/AttendanceScreen';
import ProgressScreen from '../screens/progress/ProgressScreen';
import ReportsScreen from '../screens/reports/ReportsScreen';
import SubmitScreen from '../screens/submit/SubmitScreen';
import NotificationsScreen from '../screens/notifications/NotificationsScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import EvaluationsScreen from '../screens/evaluations/EvaluationsScreen';
import HteEvaluationScreen from '../screens/hteEvaluation/HteEvaluationScreen';
import GroupScreen from '../screens/group/GroupScreen';
import AdvisorChatScreen from '../screens/advisor/AdvisorChatScreen';
import RequirementsScreen from '../screens/requirements/RequirementsScreen';
import MoreScreen from '../screens/more/MoreScreen';

const Tab = createBottomTabNavigator<StudentTabParamList>();
const Stack = createNativeStackNavigator<StudentStackParamList>();

// Icon with a soft pill behind it when its tab is selected.
function TabIcon({ on, off, color, focused }: { on: IconName; off: IconName; color: string; focused: boolean }) {
  const t = useTheme();
  return (
    <View style={{ width: 44, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? t.tint : 'transparent' }}>
      <Ionicons name={focused ? on : off} size={22} color={color} />
    </View>
  );
}

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { name: keyof StudentTabParamList; component: ComponentType; on: IconName; off: IconName }[] = [
  { name: 'Attendance', component: AttendanceScreen, on: 'camera', off: 'camera-outline' },
  { name: 'Progress', component: ProgressScreen, on: 'stats-chart', off: 'stats-chart-outline' },
  { name: 'Reports', component: ReportsScreen, on: 'document-text', off: 'document-text-outline' },
  { name: 'Submit', component: SubmitScreen, on: 'cloud-upload', off: 'cloud-upload-outline' },
  // GroupScreen until the Chat tab (Group | My Advisor) replaces it.
  { name: 'Chat', component: GroupScreen, on: 'chatbubbles', off: 'chatbubbles-outline' },
  { name: 'More', component: MoreScreen, on: 'ellipsis-horizontal', off: 'ellipsis-horizontal' },
];

function StudentTabs() {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: t.surface,
          // Dark mode: a hairline instead of a shadow, which is invisible on dark surfaces.
          borderTopWidth: t.isDark ? 1 : 0,
          borderTopColor: t.line,
          elevation: t.isDark ? 0 : 8,
          shadowColor: t.ink,
          shadowOpacity: t.isDark ? 0 : 0.08,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: -2 },
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 7,
          height: 62 + insets.bottom,
        },
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        // 10 px so six labels fit on a 360 px phone.
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', marginTop: 2 },
      }}
    >
      {TABS.map(t => (
        <Tab.Screen
          key={t.name}
          name={t.name}
          component={t.component}
          options={{
            title: t.name,
            tabBarIcon: ({ color, focused }) => <TabIcon on={t.on} off={t.off} color={color} focused={focused} />,
          }}
        />
      ))}
    </Tab.Navigator>
  );
}

const pushedHeader = (t: Theme) => ({
  headerShown: true,
  headerTintColor: t.ink,
  headerStyle: { backgroundColor: t.surface },
  headerShadowVisible: false,
  headerTitleStyle: { fontWeight: '700' as const },
});

// Loads the student's course once and tells the theme which department color to use.
function DepartmentSync() {
  const { setDepartment } = useThemeControls();
  useEffect(() => {
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.from('students').select('course').eq('user_id', user.id).maybeSingle();
      const dept = courseDepartment(data?.course);
      if (dept) setDepartment(dept);
    })().catch(() => {});
  }, [setDepartment]);
  return null;
}

export default function StudentNavigator() {
  const header = pushedHeader(useTheme());
  return (
    <>
    <DepartmentSync />
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Tabs" component={StudentTabs} />
      <Stack.Screen name="Evaluations" component={EvaluationsScreen} options={{ ...header, title: 'Results' }} />
      <Stack.Screen name="HteEvaluation" component={HteEvaluationScreen} options={{ ...header, title: 'HTE Evaluation' }} />
      <Stack.Screen name="Requirements" component={RequirementsScreen} options={{ ...header, title: 'Requirements' }} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen name="AdvisorChat" component={AdvisorChatScreen} options={{ ...header, title: 'My Advisor' }} />
      <Stack.Screen name="Profile" component={ProfileScreen} options={{ ...header, title: 'Account' }} />
    </Stack.Navigator>
    </>
  );
}
