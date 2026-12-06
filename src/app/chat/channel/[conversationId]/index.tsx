import { router, useLocalSearchParams } from 'expo-router';
import { ChannelMessage } from '@/components/chat/ChannelMessage';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { ConversationHeader } from '@/components/chat/ConversationHeader';
import { channelSubtitle, leaveChat, type ChannelParams } from '@/utils/chatNavigation';
import { isStaffRole, roleLabel } from '@/utils/chatFormat';

/** Team channel (Figma 7300): flat rows with names, coach tags and times. */
export default function ChannelScreen() {
  const params = useLocalSearchParams<ChannelParams>();
  const { conversationId, teamName, memberCount } = params;
  const name = params.name || 'team';
  const subtitle = channelSubtitle(teamName, memberCount);

  return (
    <ChatRoom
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
      renderMessage={(m) => (
        <ChannelMessage
          key={m.message.id}
          sender={m.senderName}
          isOwn={m.isOwn}
          role={isStaffRole(m.senderRole) ? roleLabel(m.senderRole) : undefined}
          avatarTone={isStaffRole(m.senderRole) ? 'brand' : 'light'}
          text={m.message.text}
          time={m.time}
          edited={m.edited}
          deleted={m.deleted}
          onLongPress={m.onLongPress}
          actions={m.actions}
        />
      )}
    />
  );
}
