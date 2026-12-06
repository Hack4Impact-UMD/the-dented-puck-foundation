import { router } from 'expo-router';

// Routes for the chatroom screens (src/app/chat). Params let the header show right away,
// before anything loads; the screens still work from a bare link like /chat/dm/9001.

export type DirectMessageParams = {
  conversationId: string;
  name?: string;
  subtitle?: string;
  tone?: 'brand' | 'light';
};

export type ChannelParams = {
  conversationId: string;
  name?: string;
  teamId?: string;
  teamName?: string;
  memberCount?: string;
};

export function openDirectMessage(params: DirectMessageParams) {
  router.push({ pathname: '/chat/dm/[conversationId]', params });
}

export function openChannel(params: ChannelParams) {
  router.push({ pathname: '/chat/channel/[conversationId]', params });
}

// Back, or to the chat list when the chat was opened from a link with nothing behind it.
export function leaveChat() {
  if (router.canGoBack()) router.back();
  else router.replace('/tabs/chats');
}

// "Team Name · 18 members" on screen; "Team Name, 18 members" for screen readers.
export function channelSubtitle(teamName?: string, memberCount?: string | number) {
  const count = memberCount !== undefined && memberCount !== '' ? Number(memberCount) : undefined;
  const members = count !== undefined && !Number.isNaN(count) ? `${count} ${count === 1 ? 'member' : 'members'}` : undefined;
  const parts = [teamName, members].filter(Boolean) as string[];
  return { label: parts.join(' · ') || undefined, spoken: parts.join(', ') || undefined };
}
