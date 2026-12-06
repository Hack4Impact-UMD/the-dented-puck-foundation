import { useMemo, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PencilIcon from '@/assets/icons/pencil.svg';
import TrashIcon from '@/assets/icons/trash.svg';
import { ActionSheet, type ActionSheetAction } from '@/components/ui/ActionSheet';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { MessageComposer } from '@/components/ui/MessageComposer';
import { colors } from '@/components/ui/tokens';
import { useChatComposer } from '@/hooks/useChatComposer';
import { useChatUser, useSenderInfo } from '@/hooks/useChatPeople';
import { useMessages } from '@/hooks/useMessages';
import useReducedMotion from '@/hooks/useReducedMotion';
import { getMessageError } from '@/services/messageService';
import type { MessageWithId, Role } from '@/types';
import { conversationDocId, formatMessageTime } from '@/utils/chatFormat';
import { MessageList, type MessageListHandle } from './MessageList';
import type { MessageAction } from './messageParts';

/** Everything a screen needs to draw one message. */
export type ChatRoomMessageProps = {
  message: MessageWithId;
  isOwn: boolean;
  /** "Coach Riley", your own username, or "Team member" when the name can't be looked up. */
  senderName: string;
  senderRole?: Role;
  time: string;
  edited: boolean;
  deleted: boolean;
  /** Your own, not-deleted messages only. */
  onLongPress?: () => void;
  actions?: MessageAction[];
};

type Props = {
  /** The route's conversation ID ("401" or "conversation_401"). */
  conversationId: string;
  /** `dm` (7220) or `channel` (7300): message spacing. */
  variant: 'dm' | 'channel';
  header: ReactElement;
  /** "Message Jordan P." or "Message #team". */
  placeholder: string;
  /** Used for other people's names when they can't be looked up (a DM's other person). */
  fallbackSenderName?: string;
  renderMessage: (props: ChatRoomMessageProps) => ReactElement;
};

/**
 * The conversation screen body shared by direct messages (7220) and channels (7300): header,
 * live message list, composer and the Edit / Delete sheet. The screen supplies the header and
 * how each message looks.
 */
export function ChatRoom({ conversationId, variant, header, placeholder, fallbackSenderName, renderMessage }: Props) {
  const docId = conversationDocId(conversationId);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const listRef = useRef<MessageListHandle>(null);

  const { messages, isPending, error } = useMessages(docId);

  const me = useChatUser();
  const composer = useChatComposer(docId);

  const otherSenderIds = useMemo(
    () => messages.filter((m) => !me.isOwn(m.senderId)).map((m) => String(m.senderId)),
    [messages, me],
  );
  const senders = useSenderInfo(otherSenderIds);

  const [menuFor, setMenuFor] = useState<MessageWithId | null>(null);

  const actionsFor = (message: MessageWithId): MessageAction[] => [
    { key: 'edit', label: 'Edit message', onPress: () => composer.startEdit(message) },
    { key: 'delete', label: 'Delete message', onPress: () => composer.confirmDelete(message) },
  ];

  const sheetActions: ActionSheetAction[] = menuFor
    ? actionsFor(menuFor).map((action) => ({
        key: action.key,
        label: action.label,
        icon: action.key === 'edit' ? PencilIcon : TrashIcon,
        tone: action.key === 'delete' ? 'danger' : 'default',
        onPress: () => {
          setMenuFor(null);
          action.onPress();
        },
      }))
    : [];

  const renderOne = (message: MessageWithId) => {
    const own = me.isOwn(message.senderId);
    const info = own ? undefined : senders.get(String(message.senderId));
    const deleted = !!message.deletedAt;
    const senderName = own ? (me.username ?? 'You') : (info?.username ?? fallbackSenderName ?? 'Team member');
    return renderMessage({
      message,
      isOwn: own,
      senderName,
      senderRole: own ? me.role : info?.role,
      time: formatMessageTime(message.timeSent),
      edited: !!message.editedAt && !deleted,
      deleted,
      onLongPress: own && !deleted ? () => setMenuFor(message) : undefined,
      actions: own && !deleted ? actionsFor(message) : undefined,
    });
  };

  const listEmpty = isPending ? (
    <View className="flex-1 items-center justify-center">
      <ActivityIndicator accessibilityLabel="Loading messages" color={colors.brand} size="large" />
    </View>
  ) : error ? undefined : (
    <View className="flex-1 items-center justify-center px-6">
      <Text className="text-center font-sans text-body text-ink-muted-dark">No messages yet. Say hello!</Text>
    </View>
  );

  const bannerError = error ? getMessageError(error) : composer.error;

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top }}>
      {header}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1">
        {bannerError ? (
          <View className="px-4 pt-3">
            <AlertBanner title={error ? "Couldn't load messages" : bannerError} message={error ? bannerError : undefined} />
          </View>
        ) : null}
        <MessageList
          ref={listRef}
          messages={messages}
          variant={variant}
          renderMessage={renderOne}
          empty={listEmpty}
          reduceMotion={reduceMotion}
        />
        <MessageComposer
          value={composer.draft}
          onChangeText={(text) => {
            composer.setDraft(text);
            if (composer.error) composer.clearError();
          }}
          onSend={() => {
            composer.submit();
            listRef.current?.scrollToLatest();
          }}
          canSend={composer.canSend}
          placeholder={placeholder}
          editing={composer.editing ? { onCancel: composer.cancelEdit } : undefined}
        />
      </KeyboardAvoidingView>

      <ActionSheet visible={!!menuFor} title="Your message" actions={sheetActions} onClose={() => setMenuFor(null)} />
    </View>
  );
}
