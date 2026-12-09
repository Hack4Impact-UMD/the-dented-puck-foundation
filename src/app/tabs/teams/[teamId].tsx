import { useEffect, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, Text, View, ScrollView, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import AppButton from '@/components/team/AppButton';
import TeamHeader from '@/components/team/TeamHeader';
import TeamInfoCard from '@/components/team/TeamInfoCard';
import { getViewer, setTeamFollowed, type Viewer } from '@/services/followService';
import { getJoinRequest, getTeam, getSeasonLabel, requestToJoinTeam } from '@/services/teamService';
import { TeamWithId } from '@/types';

// Team Info/Detail Page
export default function TeamInfo() {
  // get teamId from the current URL
  const { teamId } = useLocalSearchParams<{ teamId: string }>();

  // store the last fetched team and which teamId it belongs to
  const [result, setResult] = useState<{ id: string; team: TeamWithId | null } | null>(null);
  const loading = result?.id !== teamId;
  const team = loading ? null : result.team;

  // fetch team from Firestore whenever teamId changes then update results
  useEffect(() => {
    let active = true;
    getTeam(teamId)
      .then((t) => { if (active) setResult({ id: teamId, team: t }); })
      .catch((err) => {
        console.error('Failed to load team', teamId, err);
        if (active) setResult({ id: teamId, team: null });
      });
    return () => { active = false; };
  }, [teamId]);

  // stack buttons vertically when the system font size is large
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.3;
  const pairRow = stack ? 'flex-col' : 'flex-row';
  const pairItem = stack ? 'w-full' : 'flex-1';

  const queryClient = useQueryClient();
  const { data: viewer } = useQuery({ queryKey: ['viewer'], queryFn: getViewer });
  const followed = Boolean(viewer?.followedTeamIds?.includes(teamId));

  const followMutation = useMutation({
    mutationFn: ({ follow }: { follow: boolean }) => {
      if (!viewer?.uid) throw new Error('Sign in to follow teams.');
      return setTeamFollowed(viewer.uid, teamId, follow);
    },
    onSuccess: (_, { follow }) => {
      queryClient.setQueryData<Viewer | null>(['viewer'], (old) =>
        old && {
          ...old,
          followedTeamIds: follow
            ? [...old.followedTeamIds, teamId]
            : old.followedTeamIds.filter((id) => id !== teamId),
        },
      );
      if (Platform.OS === 'ios') {
        AccessibilityInfo.announceForAccessibility(
          `${follow ? 'Following' : 'Not following'} ${team?.name ?? 'team'}`,
        );
      }
    },
  });

  // placeholder functions before establishing functionality
  const back_button = () => router.back();
  const create_button = () => router.push('/tabs/teams/create');
  const view_roster_button = () => console.log('View roster pressed', teamId);
  const view_schedule_button = () => console.log('View schedule pressed', teamId);
  const chat_with_coach_button = () => console.log('Chat with coach pressed', teamId);
  const follow_button = () => {
    if (!viewer?.uid) {
      router.push('/auth/login');
      return;
    }
    followMutation.mutate({ follow: !followed });
  };

  const { data: membership } = useQuery({
    queryKey: ['joinRequest', viewer?.uid, teamId],
    queryFn: () => getJoinRequest(teamId),
    enabled: Boolean(viewer?.uid && teamId),
  });

  const joinMutation = useMutation({
    mutationFn: () => {
      if (!viewer?.uid) throw new Error('Sign in to join a team.');
      return requestToJoinTeam(team?.id ?? teamId);
    },
    onSuccess: (request) => {
      queryClient.setQueryData(['joinRequest', viewer?.uid, teamId], request);
      router.push('/tabs/teams/request-sent');
    },
  });

  const join_team_button = () => {
    if (!viewer?.uid) {
      router.push('/auth/login');
      return;
    }
    if (membership || joinMutation.isPending) return;
    joinMutation.mutate();
  };

  const joinTitle =
    membership?.status === 'active'
      ? 'Joined'
      : membership
        ? 'Request sent'
        : joinMutation.isPending
          ? 'Sending…'
          : 'Join team';

  return (
    <SafeAreaView className="flex-1 bg-black">
      <TeamHeader onBack={back_button} onCreate={create_button} />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#FFD101" accessibilityLabel="Loading team" />
        </View>
      ) : !team ? (
        <View className="flex-1 items-center justify-center px-4">
          <Text accessibilityRole="header" className="text-white text-xl text-center">
            Team not found
          </Text>
        </View>
      ) : (
        // scroll so every button is reachable at large text sizes
        <ScrollView className="flex-1" contentContainerClassName="flex-grow">
          <TeamInfoCard name={team.name} season={getSeasonLabel()}>
            <View className={`${pairRow} gap-4 w-full mt-8`}>
              <AppButton
                title="Roster"
                onPress={view_roster_button}
                variant="outline"
                icon="list"
                className={`${pairItem} px-2`}
                accessibilityLabel="Roster"
                accessibilityHint={`Opens the ${team.name} roster`}
              />
              <AppButton
                title="Schedule"
                onPress={view_schedule_button}
                variant="outline"
                icon="calendar-outline"
                className={`${pairItem} px-2`}
                accessibilityLabel="Schedule"
                accessibilityHint={`Opens the ${team.name} schedule`}
              />
            </View>
            <AppButton
              title="Chat with coach"
              onPress={chat_with_coach_button}
              variant="outline"
              icon="chatbox"
              className="w-full mt-4"
              accessibilityLabel="Chat with coach"
              accessibilityHint="Opens a chat with the team's coach"
            />
          </TeamInfoCard>

          <View className="mt-auto px-4 py-8">
            {joinMutation.isError ? (
              <Text accessibilityRole="alert" className="mb-3 text-center text-red-400">
                {joinMutation.error.message || 'Unable to send join request. Please try again.'}
              </Text>
            ) : null}
            <View className={`${pairRow} gap-4`}>
              <AppButton
                title={followed ? 'Followed' : 'Follow'}
                onPress={follow_button}
                disabled={followMutation.isPending}
                variant={followed ? 'outline' : 'secondary'}
                className={pairItem}
                accessibilityLabel={`${followed ? 'Following' : 'Follow'} ${team.name}`}
                accessibilityHint={
                  followed
                    ? `Stop getting updates from ${team.name}`
                    : `Get updates from ${team.name}`
                }
              />
              <AppButton
                title={joinTitle}
                onPress={join_team_button}
                disabled={Boolean(membership) || joinMutation.isPending}
                variant={membership ? 'outline' : 'secondary'}
                className={pairItem}
                accessibilityLabel={joinTitle}
                accessibilityHint={
                  membership
                    ? undefined
                    : `Sends a request to the coach to join ${team.name}`
                }
              />
            </View>
          </View>
        </ScrollView>
      )}
      {/* NAVBAR */}
    </SafeAreaView>
  );
}
