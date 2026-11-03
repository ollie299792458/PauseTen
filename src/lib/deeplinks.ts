import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { Alternative, TargetApp } from '../types/instead';

export function parseCustomTargetUrl(rawUrl?: string): {
  iosScheme?: string;
  webFallbackUrl?: string;
} {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return {};
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return { webFallbackUrl: trimmed };
  }

  // Custom app scheme like spotify:// or babbel://
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return { iosScheme: trimmed };
  }

  // Bare domain or path (e.g. "open.spotify.com" or "duolingo.com") -> normalize to https://
  return { webFallbackUrl: `https://${trimmed}` };
}

async function openUrlSafely(url: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  await Linking.openURL(url);
  return true;
}

export async function openAlternativeTarget(alternative: Alternative): Promise<boolean> {
  // If it's a built-in tool, return false so caller can open the in-app modal
  if (alternative.builtInTool) {
    return false;
  }

  // 1. Android specific package intent handling
  if (Platform.OS === 'android' && alternative.androidPackage) {
    const playStoreUrl = `market://details?id=${alternative.androidPackage}`;
    const webPlayStore = `https://play.google.com/store/apps/details?id=${alternative.androidPackage}`;

    // On Android, we can try direct scheme if specified
    if (alternative.iosScheme) {
      const canOpen = await Linking.canOpenURL(alternative.iosScheme).catch(() => false);
      if (canOpen) {
        await Linking.openURL(alternative.iosScheme);
        return true;
      }
    }

    // Try web fallback if available
    if (alternative.webFallbackUrl) {
      await Linking.openURL(alternative.webFallbackUrl);
      return true;
    }

    const canOpenPlay = await Linking.canOpenURL(playStoreUrl).catch(() => false);
    if (canOpenPlay) {
      await Linking.openURL(playStoreUrl);
      return true;
    } else {
      await Linking.openURL(webPlayStore);
      return true;
    }
  }

  // 2. iOS custom scheme
  if (Platform.OS === 'ios' && alternative.iosScheme) {
    const canOpen = await Linking.canOpenURL(alternative.iosScheme).catch(() => false);
    if (canOpen) {
      await Linking.openURL(alternative.iosScheme);
      return true;
    }
  }

  // 3. Web Fallback (or http/https URL stored in iosScheme)
  const webUrl =
    alternative.webFallbackUrl ||
    (alternative.iosScheme && /^https?:\/\//i.test(alternative.iosScheme)
      ? alternative.iosScheme
      : undefined);

  if (webUrl) {
    return openUrlSafely(webUrl);
  }

  return false;
}

export async function openTargetApp(target: TargetApp = 'tiktok'): Promise<boolean> {
  try {
    if (target === 'tiktok') {
      if (Platform.OS === 'android') {
        const canOpen = await Linking.canOpenURL('snssdk1233://').catch(() => false);
        if (canOpen) {
          await Linking.openURL('snssdk1233://');
          return true;
        }
      } else if (Platform.OS === 'ios') {
        const canOpen = await Linking.canOpenURL('tiktok://').catch(() => false);
        if (canOpen) {
          await Linking.openURL('tiktok://');
          return true;
        }
      }
      return openUrlSafely('https://www.tiktok.com');
    }

    if (target === 'reels') {
      if (Platform.OS !== 'web') {
        const igScheme = 'instagram://';
        const canOpen = await Linking.canOpenURL(igScheme).catch(() => false);
        if (canOpen) {
          await Linking.openURL(igScheme);
          return true;
        }
      }
      return openUrlSafely('https://www.instagram.com/reels/');
    }

    if (target === 'shorts') {
      if (Platform.OS !== 'web') {
        const ytScheme = Platform.OS === 'android' ? 'vnd.youtube://' : 'youtube://';
        const canOpen = await Linking.canOpenURL(ytScheme).catch(() => false);
        if (canOpen) {
          await Linking.openURL(ytScheme);
          return true;
        }
      }
      return openUrlSafely('https://www.youtube.com/shorts');
    }
  } catch (err) {
    console.warn(`Failed to open target app ${target}:`, err);
  }
  return false;
}
