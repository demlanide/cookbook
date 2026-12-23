import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { t } from '@/i18n';

import AppleIap, { type SignedTransaction } from '../../modules/apple-iap/src/AppleIapModule';
import PlayExternalLinks, { PlayCode } from '../../modules/play-external-links/src/PlayExternalLinksModule';

import { request } from './api';
import type { Plan } from './plan';
import { getToken } from './session';

/** Yearly comes with the free week; monthly is billed from the first day. */
export type BillingPlan = 'year' | 'month';

/**
 * How Premium is sold here. 'stripe' only where the store allows paying outside it: the US App
 * Store, and Google Play's external links program. 'apple' in every other App Store.
 */
export type Seller = 'stripe' | 'apple';

/** What the paywall shows. Prices are ready to print, in the person's currency. */
export type Offer = {
  seller: Seller;
  year: string;
  yearPerMonth: string;
  month: string;
  /** Free days on the yearly plan; 0 when this Apple Account has had its trial. */
  trialDays: number;
};

/** The charge itself is whatever the Stripe price says. */
const STRIPE_OFFER: Offer = {
  seller: 'stripe',
  year: '$39.99',
  yearPerMonth: '$3.33',
  month: '$8.99',
  trialDays: 7,
};

/** As set up in App Store Connect; the server knows the same ids. */
const APPLE_PRODUCT: Record<BillingPlan, string> = {
  year: 'com.dinnershelf.premium.year',
  month: 'com.dinnershelf.premium.month',
};

export class BillingError extends Error {}

const UNAVAILABLE = t('Premium can’t be bought in this app right now.');

/**
 * What can be bought on this device; null when nothing can, and then the app doesn't point to where
 * it could be. The App Store's own country decides, not the phone's region or language. When the
 * store can't say which country it is, that's not the US: Stripe is never shown by mistake.
 */
export async function fetchOffer(): Promise<Offer | null> {
  try {
    if (Platform.OS === 'android')
      return (await PlayExternalLinks?.availability()) === PlayCode.OK ? STRIPE_OFFER : null;
    if (!AppleIap) return null;
    if ((await AppleIap.storefront()) === 'USA') return STRIPE_OFFER;
    const products = await AppleIap.products(Object.values(APPLE_PRODUCT));
    const year = products.find((p) => p.id === APPLE_PRODUCT.year);
    const month = products.find((p) => p.id === APPLE_PRODUCT.month);
    if (!year || !month) return null;
    return {
      seller: 'apple',
      year: year.price,
      yearPerMonth: year.perMonth ?? year.price,
      month: month.price,
      trialDays: year.trialDays,
    };
  } catch {
    return null;
  }
}

/** fetchOffer as state: undefined while the store is still answering. */
export function useOffer(): Offer | null | undefined {
  const [offer, setOffer] = useState<Offer | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchOffer().then((o) => on && setOffer(o));
    return () => {
      on = false;
    };
  }, []);
  return offer;
}

/** 'done': paid. 'pending': Apple waits for a parent or the bank. 'left': closed without buying. */
export type PurchaseOutcome = 'done' | 'pending' | 'left';

/** Buys Premium the way the offer says. `account` is the signed-in Dinner Shelf account. */
export async function buyPremium(offer: Offer, plan: BillingPlan, account: string): Promise<PurchaseOutcome> {
  if (offer.seller === 'stripe') return (await stripeCheckout(plan)) ? 'done' : 'left';
  const result = await AppleIap!.purchase(APPLE_PRODUCT[plan], account);
  if (result.status === 'unavailable') throw new BillingError(UNAVAILABLE);
  if (result.status !== 'success') return result.status === 'pending' ? 'pending' : 'left';
  await confirm(result);
  return 'done';
}

/**
 * Gives Apple's signed transaction to our server, which turns Premium on, then marks it finished.
 * Until then StoreKit keeps it, and it's tried again on the next launch.
 */
async function confirm(bought: SignedTransaction): Promise<void> {
  const { status, json } = await request<{ plan: Plan }>('POST', '/billing/apple', {
    body: { transaction: bought.jws },
  });
  // 409: another Dinner Shelf account's subscription renewed; its own account already has the news.
  if (status === 200 || status === 409) await AppleIap!.finish(bought.id);
  if (status !== 200)
    throw new BillingError(json?.message ? t(json.message) : t('Couldn’t confirm the purchase. Try again.'));
}

/** Purchases the server hasn't confirmed yet: made offline, approved later, renewed. Needs an account. */
export async function settleApplePurchases(): Promise<void> {
  if (!AppleIap || !(await getToken())) return;
  for (const bought of await AppleIap.unfinished()) await confirm(bought).catch(() => undefined);
}

/** Confirms purchases that arrive while the app is open. Returns how to stop. */
export function watchApplePurchases(): () => void {
  const sub = AppleIap?.addListener('onTransaction', async (bought) => {
    if (await getToken()) await confirm(bought).catch(() => undefined);
  });
  return () => sub?.remove();
}

/** "Restore" through Apple: what this Apple Account has bought goes to the signed-in account. */
export async function restoreApple(): Promise<void> {
  if (!AppleIap) return;
  for (const bought of await AppleIap.restore()) await confirm(bought);
}

/**
 * Opens Stripe Checkout in a secure browser sheet and waits for it to hand back to the app.
 * Resolves true when Stripe says the purchase went through, false when it was left or cancelled.
 * On Android, Google Play first issues a token (the server reports the purchase to Google with it)
 * and shows its notice about leaving the app.
 */
async function stripeCheckout(plan: BillingPlan): Promise<boolean> {
  const token = await getToken();
  if (!token) throw new BillingError(t('Sign in first, so Premium works on all your devices.'));
  let playToken: string | undefined;
  if (Platform.OS === 'android') {
    const prepared = PlayExternalLinks ? await PlayExternalLinks.prepare() : null;
    if (!prepared?.token || prepared.code !== PlayCode.OK) throw new BillingError(UNAVAILABLE);
    playToken = prepared.token;
  }
  const { status, json } = await request<{ url: string }>('POST', '/billing/checkout', {
    token,
    body: playToken ? { plan, playToken } : { plan },
  });
  if (status !== 200 || !json?.url)
    throw new BillingError(json?.message ? t(json.message) : t('Couldn’t open checkout. Try again.'));
  if (Platform.OS === 'android') {
    const code = await PlayExternalLinks!.launch(json.url);
    if (code === PlayCode.USER_CANCELED) return false;
    if (code !== PlayCode.OK) throw new BillingError(UNAVAILABLE);
  }
  const result = await WebBrowser.openAuthSessionAsync(json.url, 'dinnershelf://billing');
  return result.type === 'success' && result.url.includes('status=success');
}

/**
 * Where the subscription is changed or cancelled: Apple's own sheet for one bought through Apple,
 * else Stripe's page (`cancel` opens it on cancelling).
 */
export async function openManageSubscription(provider: Plan['provider'], flow?: 'cancel') {
  if (provider === 'apple') {
    if (AppleIap) await AppleIap.manage();
    else await Linking.openURL('https://apps.apple.com/account/subscriptions');
    return;
  }
  const token = await getToken();
  if (!token) return;
  const { status, json } = await request<{ url: string }>('POST', '/billing/portal', {
    token,
    body: flow ? { flow } : {},
  });
  if (status !== 200 || !json?.url)
    throw new BillingError(json?.message ? t(json.message) : t('Couldn’t open your subscription. Try again.'));
  await WebBrowser.openAuthSessionAsync(json.url, 'dinnershelf://billing');
}

/** "We remind you before the trial ends": a local notification two days before. */
export async function scheduleTrialReminder(trialEnd: string, yearPrice: string) {
  const at = new Date(Date.parse(trialEnd) - 2 * 86_400_000);
  if (at.getTime() < Date.now()) return;
  try {
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return;
    await Notifications.scheduleNotificationAsync({
      identifier: 'trial-reminder',
      content: {
        title: t('Your Dinner Shelf trial ends in 2 days'),
        body: t('Then it’s {price} for a year. Cancel any time in Profile › Manage subscription.', {
          price: yearPrice,
        }),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  } catch {
    // The reminder is a courtesy; Stripe and Apple email too.
  }
}
