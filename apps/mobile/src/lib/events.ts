import { request } from './api';
import { getToken } from './session';

/** Events the admin's stats need (spec A3, A5). Names must match the server's list. */
export type AppEventName =
  'meal_planned' | 'cook_finished' | 'recipe_saved' | 'discover_collection_view' | 'discover_plan_week';

type Event = { name: AppEventName; rcpId?: string | null; collectionId?: string | null; at: string };

const queue: Event[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/** Notes an event; they're sent in small batches a few seconds later. Never throws, never waits. */
export function track(name: AppEventName, about: { rcpId?: string | null; collectionId?: string | null } = {}) {
  queue.push({ name, ...about, at: new Date().toISOString() });
  if (queue.length > 200) queue.splice(0, queue.length - 200);
  if (!timer) timer = setTimeout(() => void flushEvents(), 4_000);
}

/** Sends what's waiting. Offline, the batch is kept for the next try. */
export async function flushEvents() {
  timer = null;
  const batch = queue.splice(0, 50);
  if (batch.length === 0) return;
  try {
    const { status } = await request('POST', '/v1/events', { body: { events: batch }, token: await getToken() });
    if (status >= 500) queue.unshift(...batch);
  } catch {
    queue.unshift(...batch);
    return;
  }
  if (queue.length) timer = setTimeout(() => void flushEvents(), 1_000);
}
