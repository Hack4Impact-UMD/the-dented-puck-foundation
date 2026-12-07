import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { auth } from '@/firebase';
import { getUserProfile, isStaffRole } from '@/services/authService';
import { getProfile } from '@/services/profileService';
import { fetchConversationParticipantIds } from '@/services/conversationService';
import { getShortUserInfo } from '@/services/teamService';
import type { ShortUserInfo } from '@/types';
import { isOwnMessage, isStaffRole } from '@/utils/chatFormat';

// The signed-in user, for "(You)" and for telling which messages are theirs.
// getUserProfile only accepts the seeded user format (numeric userId, username). Accounts
// made through sign-up have firstName / lastName instead, so fall back to those for the name;
// their own messages are still recognized by auth UID.
export function useChatUser() {
  const uid = auth.currentUser?.uid ?? null;
  const profile = useQuery({
    queryKey: ['chatUser', uid],
    enabled: !!uid,
    queryFn: () => getUserProfile(uid!),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const signUpProfile = useQuery({
    queryKey: ['chatUserSignUp', uid],
    enabled: !!uid && profile.isError,
    queryFn: () => getProfile(uid!),
    staleTime: 5 * 60 * 1000,
  });

  return useMemo(() => {
    const profileUserId = profile.data?.userId ?? null;
    const signUpName = [signUpProfile.data?.firstName, signUpProfile.data?.lastName].filter(Boolean).join(' ');
    return {
      uid,
      username: profile.data?.username ?? (signUpName || undefined),
      role: profile.data?.role,
      isOwn: (senderId: string | number | undefined) => isOwnMessage(senderId, { uid, profileUserId }),
    };
  }, [uid, profile.data, signUpProfile.data]);
}

// Names and roles for the people who sent messages. Lookups that fail (a missing or
// unreadable Users doc) come back as undefined, and the screen shows "Team member".
export function useSenderInfo(senderIds: string[]) {
  const ids = useMemo(() => Array.from(new Set(senderIds.map(String))), [senderIds]);
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ['shortUserInfo', id],
      queryFn: () => getShortUserInfo(id),
      staleTime: 10 * 60 * 1000,
      retry: false,
    })),
    // Merges the lookups into one id -> user map; rebuilt only when a result changes.
    combine: (results) => {
      const byId = new Map<string, ShortUserInfo>();
      results.forEach((result, index) => {
        if (result.data) byId.set(ids[index], result.data);
      });
      return byId;
    },
  });
}

// Everyone on the team, split into staff and players (Channel info, 7310).
export function useTeamMembers(teamId: string | undefined) {
  return useQuery({
    queryKey: ['teamMembers', teamId],
    enabled: !!teamId,
    queryFn: async () => {
      const ids = await getTeamsUserIds(teamId!);
      const settled = await Promise.allSettled(ids.map((id) => getShortUserInfo(id)));
      const members = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      const byName = (a: ShortUserInfo, b: ShortUserInfo) => a.name.localeCompare(b.name);
      return {
        staff: members.filter((m) => isStaffRole(m.role)).sort(byName),
        players: members.filter((m) => !isStaffRole(m.role)).sort(byName),
        total: ids.length,
      };
    },
  });
}
