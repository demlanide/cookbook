/** "Save to Dinner Shelf" in the Share menu: reads the recipe and saves it without leaving the app you're in. */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'share',
  name: 'ShareExtension',
  displayName: 'Save to Dinner Shelf',
  bundleIdentifier: '.share',
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI'],
  entitlements: {
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
});
