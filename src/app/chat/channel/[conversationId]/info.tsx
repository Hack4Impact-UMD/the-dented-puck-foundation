import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BellIcon from '@/assets/icons/bell.svg';
import BellOffIcon from '@/assets/icons/bell-off.svg';
import { ChannelIdentity } from '@/components/chat/ChannelIdentity';
import { Avatar } from '@/components/ui/Avatar';
import { ListGroup } from '@/components/ui/ListGroup';
import { ListRow } from '@/components/ui/ListRow';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { colors } from '@/components/ui/tokens';
import { muteLabel, notifyLabel, useChannelNotificationSettings } from '@/hooks/useChannelNotificationSettings';
import { useTeamMembers } from '@/hooks/useChatPeople';
import type { ShortUserInfo } from '@/types';
import { roleLabel } from '@/utils/chatFormat';
import { channelSubtitle, type ChannelParams } from '@/utils/chatNavigation';

function MemberSection({ title, members, tone }: { title: string; members: ShortUserInfo[]; tone: 'brand' | 'light' }) {
  if (members.length === 0) return null;
  return (
    <View className="gap-2">
      <SectionHeader
        title={`${title} · ${members.length}`}
        size="small"
        screenReaderParts={{ title: { label: `${title}, ${members.length}` } }}
      />
      <View>
        {members.map((member) => (
          <ListRow
            key={member.userId}
            title={member.username}
            value={roleLabel(member.role)}
            leading={<Avatar name={member.username} size={40} tone={tone} />}
            divider="subtle"
            size="large"
          />
        ))}
      </View>
    </View>
  );
}

/** Channel info (Figma 7310): channel name, notification settings and the members. */
export default function ChannelInfoScreen() {
  const params = useLocalSearchParams<ChannelParams>();
  const { conversationId, teamId, teamName, memberCount } = params;
  const name = params.name || 'team';
  const insets = useSafeAreaInsets();
  const { settings } = useChannelNotificationSettings(conversationId);
  const members = useTeamMembers(teamId);
  const subtitle = channelSubtitle(teamName, members.data?.total ?? memberCount);
  const openNotifications = () => router.push({ pathname: '/chat/channel/[conversationId]/notifications', params });

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top }}>
      <ScreenHeader title="Channel info" titleAlign="start" divider="subtle" leading={{ kind: 'back', onPress: () => router.back() }} />
      <ScrollView contentContainerClassName="gap-7 px-5 pt-6" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <ChannelIdentity
          name={name}
          detail={subtitle.label}
          screenReaderLabel={[`${name} channel`, subtitle.spoken].filter(Boolean).join(', ')}
        />

        <View className="gap-3">
          <SectionHeader title="Notifications" size="small" />
          <ListGroup
            rows={[
              {
                key: 'notify',
                icon: BellIcon,
                title: 'Notify me about',
                subtitle: notifyLabel(settings.notify),
                accessory: 'chevron',
                onPress: openNotifications,
              },
              {
                key: 'mute',
                icon: BellOffIcon,
                title: 'Mute this channel',
                subtitle: muteLabel(settings.mute),
                accessory: 'chevron',
                onPress: openNotifications,
              },
            ]}
          />
        </View>

        {members.isPending && teamId ? (
          <ActivityIndicator accessibilityLabel="Loading members" color={colors.brand} />
        ) : members.isError ? (
          <Text className="font-sans text-body text-ink-muted-dark">Couldn&apos;t load the members.</Text>
        ) : members.data ? (
          <>
            <MemberSection title="Coaches and staff" members={members.data.staff} tone="brand" />
            <MemberSection title="Players" members={members.data.players} tone="light" />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
