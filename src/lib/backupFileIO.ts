import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';

export async function exportBackupFile(
  jsonString: string
): Promise<{ filename: string; method: 'share' | 'download' }> {
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `pause10-backup-${dateStr}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return { filename, method: 'download' };
  }

  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true });
  await file.write(jsonString, { encoding: 'utf8' });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device.');
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Export Pause10 Backup',
    UTI: 'public.json',
  });

  return { filename, method: 'share' };
}

export async function pickBackupFileContent(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];

  if (Platform.OS === 'web') {
    if (asset.file) {
      return await asset.file.text();
    }
    const response = await fetch(asset.uri);
    return await response.text();
  }

  const file = new File(asset.uri);
  return await file.text();
}
