import { router, useLocalSearchParams } from 'expo-router';
import { ChannelMessage } from '@/components/chat/ChannelMessage';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { ConversationHeader } from '@/components/chat/ConversationHeader';
import { channelSubtitle, leaveChat, type ChannelParams } from '@/utils/chatNavigation';
import { roleLabel } from '@/utils/chatFormat';
import { isUserStaff } from '@/services/teamService';

/** Flat rows with names, coach tags and times. */
export default function ChannelScreen() {
  const params = useLocalSearchParams<ChannelParams>();
  const { conversationId, teamName, memberCount } = params;
  const name = params.name || 'team';
  const subtitle = channelSubtitle(teamName, memberCount);

  return (
    <ChatRoom
      key={conversationId}
      conversationId={conversationId}
      variant="channel"
      placeholder={`Message #${name}`}
      header={
        <ConversationHeader
          kind="channel"
          title={name}
          subtitle={subtitle.label}
          onBack={leaveChat}
          onInfo={() => router.push({ pathname: '/chat/channel/[conversationId]/info', params })}
          screenReaderParts={{ title: { label: [`${name} channel`, subtitle.spoken].filter(Boolean).join(', ') } }}
        />
      }
      renderMessage={(m) => {
        const staff = !!m.senderRole && isUserStaff(m.senderRole);
        return (
        <ChannelMessage
          key={m.message.id}
          sender={m.senderName}
          isOwn={m.isOwn}
          role={staff ? roleLabel(m.senderRole) : undefined}
          avatarTone={staff ? 'brand' : 'light'}
          text={m.message.text}
          time={m.time}
          edited={m.edited}
          deleted={m.deleted}
          onLongPress={m.onLongPress}
          actions={m.actions}
        />
        );
      }}
    />
  );
}
