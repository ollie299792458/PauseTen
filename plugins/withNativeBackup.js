const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withInfoPlist,
} = require('@expo/config-plugins');

const BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <include domain="database" path="RKStorage" />
  <include domain="sharedpref" path="." />
</full-backup-content>
`;

const DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <include domain="database" path="RKStorage" />
    <include domain="sharedpref" path="." />
  </cloud-backup>
  <device-transfer>
    <include domain="database" path="RKStorage" />
    <include domain="sharedpref" path="." />
  </device-transfer>
</data-extraction-rules>
`;

/**
 * Configures OS-native automatic backup:
 * - Android Auto Backup (Android <=11 fullBackupContent + Android 12+ dataExtractionRules)
 *   explicitly including AsyncStorage's RKStorage database and SharedPreferences.
 * - iOS safe default (do not exclude AsyncStorage from iCloud Device Backup).
 */
function withNativeBackup(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    const applications = manifest.manifest?.application;
    if (Array.isArray(applications) && applications.length > 0) {
      const app = applications[0];
      app.$ = app.$ || {};
      app.$['android:allowBackup'] = 'true';
      app.$['android:fullBackupContent'] = '@xml/backup_rules';
      app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      await fs.promises.mkdir(xmlDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(xmlDir, 'backup_rules.xml'),
        BACKUP_RULES_XML,
        'utf8'
      );
      await fs.promises.writeFile(
        path.join(xmlDir, 'data_extraction_rules.xml'),
        DATA_EXTRACTION_RULES_XML,
        'utf8'
      );
      return modConfig;
    },
  ]);

  config = withInfoPlist(config, (modConfig) => {
    modConfig.modResults.RCTAsyncStorageExcludeFromBackup = false;
    return modConfig;
  });

  return config;
}

module.exports = withNativeBackup;
