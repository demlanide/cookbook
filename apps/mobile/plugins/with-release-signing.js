// Signs Android release builds with the upload key when its env vars are set
// (DINNERSHELF_UPLOAD_STORE, DINNERSHELF_UPLOAD_PASSWORD). Without them release
// falls back to the debug key, so local release builds still work.
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (System.getenv('DINNERSHELF_UPLOAD_STORE')) {
                storeFile file(System.getenv('DINNERSHELF_UPLOAD_STORE'))
                storePassword System.getenv('DINNERSHELF_UPLOAD_PASSWORD')
                keyAlias 'upload'
                keyPassword System.getenv('DINNERSHELF_UPLOAD_PASSWORD')
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (g.includes('DINNERSHELF_UPLOAD_STORE')) return c;
    g = g.replace(/signingConfigs \{\n/, (m) => m + SIGNING.slice(1) + '\n');
    g = g.replace(
      /(release \{[^}]*?)signingConfig signingConfigs\.debug/,
      "$1signingConfig System.getenv('DINNERSHELF_UPLOAD_STORE') ? signingConfigs.release : signingConfigs.debug",
    );
    c.modResults.contents = g;
    return c;
  });
};
