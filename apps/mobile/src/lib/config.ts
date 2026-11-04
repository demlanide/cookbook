/**
 * Contact address for creators shown on "Is this your recipe?". Placeholder from the design:
 * set EXPO_PUBLIC_CREATORS_EMAIL to a mailbox you own before release.
 */
export const CREATORS_EMAIL = process.env.EXPO_PUBLIC_CREATORS_EMAIL ?? 'creators@ladle.app';

/** Legal pages linked from the paywall and sign-in. Required by the App Store; set before release. */
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL ?? 'https://ladle.app/terms';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? 'https://ladle.app/privacy';
