import { NativeModule, requireOptionalNativeModule } from 'expo';

/** Google Play's BillingResponseCode values the app tells apart. */
export const PlayCode = { OK: 0, USER_CANCELED: 1, BILLING_UNAVAILABLE: 3, FEATURE_NOT_SUPPORTED: -2 } as const;

declare class PlayExternalLinksModule extends NativeModule<{}> {
  /** Whether this person may be linked out to buy (US, app enrolled in the program). */
  availability(): Promise<number>;
  /** Eligibility for external content links plus a fresh external transaction token. */
  prepare(): Promise<{ code: number; token?: string }>;
  /** Google's notice before leaving the app; OK means the app may open the link. */
  launch(url: string): Promise<number>;
}

/** Android only; null elsewhere and in builds without the module. */
export default requireOptionalNativeModule<PlayExternalLinksModule>('PlayExternalLinks');
