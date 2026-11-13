/** Contact address for creators shown on "Is this your recipe?". */
export const CREATORS_EMAIL = process.env.EXPO_PUBLIC_CREATORS_EMAIL ?? 'creators@dinnershelf.com';

/** Legal pages linked from the paywall and sign-in. Required by the App Store. */
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL ?? 'https://dinnershelf.com/terms';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? 'https://dinnershelf.com/privacy';
export const HEALTH_DATA_URL = 'https://dinnershelf.com/health-data';
export const CREATORS_URL = 'https://dinnershelf.com/creators';

/** Google sign-in (Android): the web OAuth client its ID tokens are issued for; the server checks it. Public. */
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ??
  '187651527260-nkg5jlqfkj8e911mpj5vulmud6hlka0h.apps.googleusercontent.com';
