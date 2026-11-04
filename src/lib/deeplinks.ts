import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { Alternative, TargetApp } from '../types/instead';
export { parseCustomTargetUrl } from './urlParser';

export async function openUrlSafely(url: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        const opened = window.open(url, '_blank', 'noopener,noreferrer');
        if (opened) return true;
      }
      await Linking.openURL(url);
      return true;
    }
    await Linking.openURL(url);
    return true;
  } catch (err) {
    console.warn(`Failed to open URL ${url}:`, err);
    return false;
  }
}

export async function openAlternativeTarget(alternative: Alternative): Promise<boolean> {
  // If it's a built-in tool, return false so caller can open the in-app modal
  if (alternative.builtInTool) {
    return false;
  }

  // 1. If an explicit app scheme exists (e.g. spotify:// or duolingo://), attempt direct open across all native platforms!
  // Note: On Android & iOS, canOpenURL fails if not declared in manifest / LSApplicationQueriesSchemes.
  // Direct openURL inside try/catch provides immediate deep linking to user-configured apps.
  if (Platform.OS !== 'web' && alternative.iosScheme) {
    try {
      await Linking.openURL(alternative.iosScheme);
      return true;
    } catch {
      // Direct scheme open failed, fallback below to web or package store
    }
  }

  // 2. Android specific package intent fallback
  if (Platform.OS === 'android' && alternative.androidPackage) {
    const playStoreUrl = `market://details?id=${alternative.androidPackage}`;
    const webPlayStore = `https://play.google.com/store/apps/details?id=${alternative.androidPackage}`;

    if (alternative.webFallbackUrl) {
      const opened = await openUrlSafely(alternative.webFallbackUrl);
      if (opened) return true;
    }

    try {
      await Linking.openURL(playStoreUrl);
      return true;
    } catch {
      return openUrlSafely(webPlayStore);
    }
  }

  // 3. Web Fallback (or http/https URL stored in iosScheme or webFallbackUrl)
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
        try {
          await Linking.openURL('snssdk1233://');
          return true;
        } catch {
          // Fall through to web
        }
      } else if (Platform.OS === 'ios') {
        try {
          await Linking.openURL('tiktok://');
          return true;
        } catch {
          // Fall through to web
        }
      }
      return openUrlSafely('https://www.tiktok.com');
    }

    if (target === 'reels') {
      if (Platform.OS !== 'web') {
        try {
          await Linking.openURL('instagram://');
          return true;
        } catch {
          // Fall through to web
        }
      }
      return openUrlSafely('https://www.instagram.com/reels/');
    }

    if (target === 'shorts') {
      if (Platform.OS !== 'web') {
        const ytScheme = Platform.OS === 'android' ? 'vnd.youtube://' : 'youtube://';
        try {
          await Linking.openURL(ytScheme);
          return true;
        } catch {
          // Fall through to web
        }
      }
      return openUrlSafely('https://www.youtube.com/shorts');
    }
  } catch (err) {
    console.warn(`Failed to open target app ${target}:`, err);
  }
  return false;
}
