import { useLocalSearchParams } from 'expo-router';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { ConversationHeader } from '@/components/chat/ConversationHeader';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { leaveChat, type DirectMessageParams } from '@/utils/chatNavigation';

export default function DirectMessageScreen() {
  const { conversationId, name, subtitle, tone } = useLocalSearchParams<DirectMessageParams>();
  const title = name || 'Conversation';
  const avatarTone = tone === 'brand' ? 'brand' : 'light';

  return (
    <ChatRoom
      key={conversationId}
      conversationId={conversationId}
      variant="dm"
      placeholder={`Message ${title}`}
      fallbackSenderName={name}
      header={<ConversationHeader kind="person" title={title} subtitle={subtitle} avatarTone={avatarTone} onBack={leaveChat} />}
      renderMessage={(m) => (
        <MessageBubble
          key={m.message.id}
          text={m.message.text}
          time={m.time}
          direction={m.isOwn ? 'outgoing' : 'incoming'}
          sender={m.isOwn ? undefined : m.senderName}
          avatarTone={avatarTone}
          edited={m.edited}
          deleted={m.deleted}
          onLongPress={m.onLongPress}
          actions={m.actions}
        />
      )}
    />
  );
}
