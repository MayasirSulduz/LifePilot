import React from 'react';
import { Tabs } from 'expo-router';
import { Pressable, Text, View, SafeAreaView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, fonts } from '../../lib/theme';

const TABS: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }> = {
  home: { label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  tasks: { label: 'Tasks', icon: 'checkbox-outline', activeIcon: 'checkbox' },
  money: { label: 'Money', icon: 'wallet-outline', activeIcon: 'wallet' },
  habits: { label: 'Habits', icon: 'flame-outline', activeIcon: 'flame' },
  more: { label: 'More', icon: 'grid-outline', activeIcon: 'grid' },
};

function RetroTabBar({ state, navigation }: any) {
  const { c, shadowSm } = useTheme();
  return (
    <SafeAreaView style={{ backgroundColor: c.paper, paddingHorizontal: Platform.OS === 'web' ? 12 : 0, paddingBottom: Platform.OS === 'web' ? 8 : 0 }}>
      <View style={{ width: '100%', maxWidth: Platform.OS === 'web' ? 760 : undefined, alignSelf: 'center', flexDirection: 'row', backgroundColor: c.cream, borderTopWidth: 2, borderWidth: Platform.OS === 'web' ? 2 : 0, borderColor: c.line, borderRadius: Platform.OS === 'web' ? 14 : 0, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8, gap: 6 }}>
        {state.routes.map((route: any, index: number) => {
          const meta = TABS[route.name] ?? { label: route.name, icon: 'ellipse-outline', activeIcon: 'ellipse' };
          const focused = state.index === index;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityLabel={meta.label}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
              }}
              style={({ pressed }) => [{
                flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 10, gap: 1,
                backgroundColor: focused ? c.primary : 'transparent', borderWidth: 2, borderColor: focused ? c.line : 'transparent',
                ...(focused ? shadowSm(2) : {}), opacity: pressed ? 0.7 : 1,
              }]}
            >
              <Ionicons name={focused ? meta.activeIcon : meta.icon} size={21} color={c.ink} />
              <Text style={{ fontFamily: focused ? fonts.bold : fonts.medium, fontSize: 11, color: c.ink, letterSpacing: 0.3 }}>{meta.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <RetroTabBar {...props} />}>
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="tasks" options={{ title: 'Tasks' }} />
      <Tabs.Screen name="money" options={{ title: 'Money' }} />
      <Tabs.Screen name="habits" options={{ title: 'Habits' }} />
      <Tabs.Screen name="more" options={{ title: 'More' }} />
    </Tabs>
  );
}
