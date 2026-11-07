import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';

export default function Layout() {
  const router = useRouter();
  const handledNotificationIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const handleNotificationResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const notifId = response.notification.request.identifier;
      if (handledNotificationIds.current.has(notifId)) return;

      const data = response.notification.request.content.data;
      if (data?.sessionId) {
        handledNotificationIds.current.add(notifId);
        router.push({
          pathname: '/checkin',
          params: { sessionId: String(data.sessionId) },
        });
      }
    };

    // Handle cold start when opened via notification tap
    Notifications.getLastNotificationResponseAsync().then(handleNotificationResponse);

    // Handle notification tap while app is in background or foreground
    const subscription = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse
    );

    return () => {
      subscription.remove();
    };
  }, [router]);

  return (
    <SafeAreaProvider>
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
    </SafeAreaProvider>
  );
}
