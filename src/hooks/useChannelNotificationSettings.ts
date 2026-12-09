import { useCallback, useSyncExternalStore } from 'react';

export type NotifyLevel = 'all' | 'mentions' | 'nothing';
export type MuteLength = '8h' | '1w' | 'forever';

export type ChannelNotificationSettings = { notify: NotifyLevel; mute: MuteLength | null };

export const NOTIFY_OPTIONS: { value: NotifyLevel; title: string; description: (channel: string) => string }[] = [
  { value: 'all', title: 'All messages', description: (channel) => `Every new message in #${channel}` },
  { value: 'mentions', title: 'Only @mentions', description: () => 'When someone tags you' },
  { value: 'nothing', title: 'Nothing', description: () => 'No alerts from this channel' },
];

export const MUTE_OPTIONS: { value: MuteLength; label: string; status: string }[] = [
  { value: '8h', label: '8 hours', status: 'Muted for 8 hours.' },
  { value: '1w', label: '1 week', status: 'Muted for 1 week.' },
  { value: 'forever', label: 'Until I turn it on', status: 'Muted until you turn it back on.' },
];

const DEFAULT: ChannelNotificationSettings = { notify: 'all', mute: null };

// TODO(notifications): save these per user and channel once there's a place for them in
// Firestore. For now they last until the app restarts, which is enough to try the screens.
const store = new Map<string, ChannelNotificationSettings>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Notification and mute choices for one channel (Figma 7310, 7311). */
export function useChannelNotificationSettings(conversationId: string) {
  const settings = useSyncExternalStore(subscribe, () => store.get(conversationId) ?? DEFAULT);

  const update = useCallback(
    (changes: Partial<ChannelNotificationSettings>) => {
      store.set(conversationId, { ...(store.get(conversationId) ?? DEFAULT), ...changes });
      listeners.forEach((listener) => listener());
    },
    [conversationId],
  );

  return { settings, update };
}

export function notifyLabel(level: NotifyLevel) {
  return NOTIFY_OPTIONS.find((option) => option.value === level)?.title ?? 'All messages';
}

export function muteLabel(mute: MuteLength | null) {
  return mute ? (MUTE_OPTIONS.find((option) => option.value === mute)?.label ?? 'On') : 'Off';
}
