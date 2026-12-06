import { useLocalSearchParams } from 'expo-router';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { ConversationHeader } from '@/components/chat/ConversationHeader';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { leaveChat, type DirectMessageParams } from '@/utils/chatNavigation';

/** Direct message (Figma 7220): bubbles on both sides */
export default function DirectMessageScreen() {
  const { conversationId, name, subtitle, tone } = useLocalSearchParams<DirectMessageParams>();
  const title = name || 'Conversation';
  const avatarTone = tone === 'brand' ? 'brand' : 'light';

  return (
    <ChatRoom
      conversationId={conversationId}
      variant="dm"
      placeholder={`Message ${title}`}
      fallbackSenderName={name}
      // No info screen for direct messages yet, so no info button.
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
