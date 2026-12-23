import { NativeModule, requireOptionalNativeModule } from 'expo';

/** What Apple signed for one purchase; the server checks `jws`. */
export type SignedTransaction = { id: string; jws: string };

export type AppleProduct = {
  id: string;
  /** As the App Store shows it, in the person's currency: "39,99 €". */
  price: string;
  /** A yearly price by the month; null for the monthly one. */
  perMonth: string | null;
  /** The free trial this Apple Account can still have; 0 when it has had one. */
  trialDays: number;
};

export type PurchaseResult =
  | ({ status: 'success' } & SignedTransaction)
  /** "pending": waits for a parent's OK or the bank; it arrives later as onTransaction. */
  | { status: 'pending' | 'cancelled' | 'unavailable' };

declare class AppleIapModule extends NativeModule<{ onTransaction: (t: SignedTransaction) => void }> {
  storefront(): Promise<string | null>;
  products(ids: string[]): Promise<AppleProduct[]>;
  purchase(id: string, account: string): Promise<PurchaseResult>;
  unfinished(): Promise<SignedTransaction[]>;
  finish(id: string): Promise<void>;
  restore(): Promise<SignedTransaction[]>;
  manage(): Promise<void>;
}

/** iPhone only; null elsewhere and in builds without the module. */
export default requireOptionalNativeModule<AppleIapModule>('AppleIap');
