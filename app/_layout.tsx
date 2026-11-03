import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';

export default function Layout() {
  const router = useRouter();

  useEffect(() => {
    if (Platform.OS === 'web') return;

    // Handle cold start when opened via notification tap
    Notifications.getLastNotificationResponseAsync().then((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data?.sessionId) {
        router.push({
          pathname: '/checkin',
          params: { sessionId: String(data.sessionId) },
        });
      }
    });

    // Handle notification tap while app is in background or foreground
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data?.sessionId) {
        router.push({
          pathname: '/checkin',
          params: { sessionId: String(data.sessionId) },
        });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [router]);

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#0B0F17' },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="pause" />
        <Stack.Screen name="checkin" options={{ presentation: 'modal' }} />
        <Stack.Screen name="manage" />
        <Stack.Screen name="stats" />
        <Stack.Screen name="onboarding" />
      </Stack>
    </>
  );
}
