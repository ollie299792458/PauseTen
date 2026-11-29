import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Map tracking active web timers
const activeWebTimersBySession = new Map<string, any>();

export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (window.Notification.permission === 'granted') return true;
      if (window.Notification.permission !== 'denied') {
        const res = await window.Notification.requestPermission();
        return res === 'granted';
      }
    }
    return true;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  return finalStatus === 'granted';
}

export async function cancelTimeboxNudge(sessionId: string): Promise<void> {
  if (Platform.OS === 'web') {
    const timer = activeWebTimersBySession.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      activeWebTimersBySession.delete(sessionId);
    }
    return;
  }

  // Use deterministic notification ID based on sessionId so cancellation works
  // across app restarts, process termination, and background resume!
  const notifIdentifier = `notif_${sessionId}`;
  try {
    await Notifications.cancelScheduledNotificationAsync(notifIdentifier);
  } catch (err) {
    console.warn('Failed to cancel scheduled notification:', err);
  }
}

export async function scheduleTimeboxNudge(minutes: number, sessionId: string) {
  // Cancel any existing nudge for this session before scheduling a new one
  await cancelTimeboxNudge(sessionId);

  if (Platform.OS === 'web') {
    await requestNotificationPermissions();
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'granted'
    ) {
      const timer = setTimeout(() => {
        const notif = new window.Notification('Time’s up on your scroll', {
          body: `Your ${minutes}-minute limit finished. Ready to step away and reflect?`,
        });
        notif.onclick = () => {
          window.focus();
          window.location.href = `/checkin?sessionId=${sessionId}`;
        };
        activeWebTimersBySession.delete(sessionId);
      }, minutes * 60 * 1000);
      activeWebTimersBySession.set(sessionId, timer);
    }
    return 'web-scheduled';
  }

  await requestNotificationPermissions();

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('timebox', {
      name: 'Timebox Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF6B6B',
    });
  }

  const notifIdentifier = `notif_${sessionId}`;
  return Notifications.scheduleNotificationAsync({
    identifier: notifIdentifier,
    content: {
      title: 'Time’s up on your scroll',
      body: `Your ${minutes}-minute limit finished. Ready to step away and reflect?`,
      data: { sessionId, url: `pause10://checkin?sessionId=${sessionId}` },
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: Math.max(1, Math.round(minutes * 60)),
      repeats: false,
      channelId: 'timebox',
    },
  });
}
