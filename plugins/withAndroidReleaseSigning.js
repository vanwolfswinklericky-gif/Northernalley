const { withAppBuildGradle } = require('expo/config-plugins');

// Signs release builds with the upload keystore defined in ~/.gradle/gradle.properties.
module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes('NA_UPLOAD_STORE_FILE')) return cfg;
    g = g.replace(
      /signingConfigs\s*\{/,
      `signingConfigs {
        release {
            if (project.hasProperty('NA_UPLOAD_STORE_FILE')) {
                storeFile file(NA_UPLOAD_STORE_FILE)
                storePassword NA_UPLOAD_STORE_PASSWORD
                keyAlias NA_UPLOAD_KEY_ALIAS
                keyPassword NA_UPLOAD_KEY_PASSWORD
            }
        }`
    );
    g = g.replace(
      /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release'
    );
    cfg.modResults.contents = g;
    return cfg;
  });
