import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { announceForScreenReader } from '@/components/accessibility';
import { useDeleteMessage, useEditMessage, useSendMessage } from '@/hooks/useMessages';
import { getMessageError } from '@/services/messageService';
import type { MessageWithId } from '@/types';

/**
 * Draft, edit and delete for a chatroom, on top of the message hooks in useMessages.
 * `conversationId` is the Firestore doc ID ("conversation_401").
 */
export function useChatComposer(conversationId: string) {
  const send = useSendMessage(conversationId);
  const edit = useEditMessage(conversationId);
  const remove = useDeleteMessage(conversationId);

  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<MessageWithId | null>(null);
  const [error, setError] = useState<string>();

  const text = draft.trim();
  const canSend = editing ? text.length > 0 && text !== editing.text : text.length > 0;

  // Clears the field right away; puts the text back if saving fails.
  const submit = useCallback(() => {
    if (!canSend) return;
    setError(undefined);

    if (editing) {
      const target = editing;
      setDraft('');
      setEditing(null);
      edit.mutate(
        { messageId: target.id, text },
        {
          onSuccess: () => announceForScreenReader('Message edited'),
          onError: (err) => {
            setEditing(target);
            setDraft(text);
            setError(getMessageError(err));
          },
        },
      );
      return;
    }

    setDraft('');
    send.mutate(text, {
      onError: (err) => {
        // Don't overwrite anything typed since.
        setDraft((current) => current || text);
        setError(getMessageError(err));
      },
    });
  }, [canSend, editing, edit, send, text]);

  const startEdit = useCallback((message: MessageWithId) => {
    setError(undefined);
    setEditing(message);
    setDraft(message.text);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditing(null);
    setDraft('');
  }, []);

  // Asks first; deleting can't be undone.
  const confirmDelete = useCallback(
    (message: MessageWithId) => {
      Alert.alert('Delete message?', "Everyone in this chat will see that it was deleted. This can't be undone.", [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setError(undefined);
            if (editing?.id === message.id) cancelEdit();
            remove.mutate(message.id, {
              onSuccess: () => announceForScreenReader('Message deleted'),
              onError: (err) => setError(getMessageError(err)),
            });
          },
        },
      ]);
    },
    [cancelEdit, editing, remove],
  );

  return {
    draft,
    setDraft,
    editing,
    canSend,
    submit,
    startEdit,
    cancelEdit,
    confirmDelete,
    error,
    setError,
    clearError: () => setError(undefined),
  };
}
