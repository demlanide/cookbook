import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import PlayExternalLinks, { PlayCode } from '../../modules/play-external-links/src/PlayExternalLinksModule';

import { request } from './api';
import { getToken } from './session';

/** Shown on the paywall; the charge itself is whatever the Stripe price says. */
export const PRICE = { year: '$39.99', yearPerMonth: '$3.33', month: '$8.99', trialDays: 7 } as const;

/** Yearly comes with the free week; monthly is billed from the first day. */
export type BillingPlan = 'year' | 'month';

export class BillingError extends Error {}

const UNAVAILABLE = 'Premium can’t be bought in this app right now.';

/**
 * Whether Premium can be bought from this device. On Android only through Google Play's external
 * content links program (US, app enrolled); anywhere else the app sells nothing and doesn't point
 * to where it could be bought.
 */
export async function canBuyHere(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (!PlayExternalLinks) return false;
  try {
    return (await PlayExternalLinks.availability()) === PlayCode.OK;
  } catch {
    return false;
  }
}

/** canBuyHere as state: null while Android is still asking Google Play. */
export function useCanBuy(): boolean | null {
  const [can, setCan] = useState<boolean | null>(Platform.OS === 'android' ? null : true);
  useEffect(() => {
    if (Platform.OS === 'android') canBuyHere().then(setCan);
  }, []);
  return can;
}

/**
 * Opens Stripe Checkout in a secure browser sheet and waits for it to hand back to the app.
 * Resolves true when Stripe says the purchase went through, false when it was left or cancelled.
 * On Android, Google Play first issues a token (the server reports the purchase to Google with it)
 * and shows its notice about leaving the app.
 */
export async function startCheckout(plan: BillingPlan = 'year'): Promise<boolean> {
  const token = await getToken();
  if (!token) throw new BillingError('Sign in first, so Premium works on all your devices.');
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
  if (status !== 200 || !json?.url) throw new BillingError(json?.message ?? 'Couldn’t open checkout. Try again.');
  if (Platform.OS === 'android') {
    const code = await PlayExternalLinks!.launch(json.url);
    if (code === PlayCode.USER_CANCELED) return false;
    if (code !== PlayCode.OK) throw new BillingError(UNAVAILABLE);
  }
  const result = await WebBrowser.openAuthSessionAsync(json.url, 'dinnershelf://billing');
  return result.type === 'success' && result.url.includes('status=success');
}

/** Stripe's page to change the card or see receipts; `cancel` opens it on cancelling. */
export async function openManageSubscription(flow?: 'cancel') {
  const token = await getToken();
  if (!token) return;
  const { status, json } = await request<{ url: string }>('POST', '/billing/portal', {
    token,
    body: flow ? { flow } : {},
  });
  if (status !== 200 || !json?.url)
    throw new BillingError(json?.message ?? 'Couldn’t open your subscription. Try again.');
  await WebBrowser.openAuthSessionAsync(json.url, 'dinnershelf://billing');
}

/** "We remind you before the trial ends": a local notification two days before. */
export async function scheduleTrialReminder(trialEnd: string) {
  const at = new Date(Date.parse(trialEnd) - 2 * 86_400_000);
  if (at.getTime() < Date.now()) return;
  try {
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return;
    await Notifications.scheduleNotificationAsync({
      identifier: 'trial-reminder',
      content: {
        title: 'Your Dinner Shelf trial ends in 2 days',
        body: `Then it’s ${PRICE.year} for a year. Cancel any time in Profile › Cancel subscription.`,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  } catch {
    // Reminder is a courtesy; Stripe emails too.
  }
}
