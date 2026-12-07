import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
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

  const [draft, setDraftState] = useState('');
  const [editing, setEditing] = useState<MessageWithId | null>(null);
  const [error, setError] = useState<string>();
  const draftRevision = useRef(0);

  const setDraft = useCallback<Dispatch<SetStateAction<string>>>((value) => {
    draftRevision.current += 1;
    setDraftState(value);
  }, []);

  const text = draft.trim();
  const canSend = editing ? text.length > 0 && text !== editing.text : text.length > 0;

  // Clears the field right away; puts the text back if saving fails.
  const submit = useCallback(() => {
    if (!canSend) return;
    setError(undefined);
    const submittedRevision = draftRevision.current;

    if (editing) {
      const target = editing;
      setDraftState('');
      setEditing(null);
      void edit.mutateAsync({ messageId: target.id, text }).then(
        () => announceForScreenReader('Message edited'),
        (err: unknown) => {
          if (draftRevision.current === submittedRevision) {
            setEditing(target);
            setDraftState(text);
          }
          setError(getMessageError(err));
        },
      );
      return;
    }

    setDraftState('');
    void send.mutateAsync(text).catch((err: unknown) => {
      if (draftRevision.current === submittedRevision && !editing) {
        setDraftState(text);
      }
      setError(getMessageError(err));
    });
  }, [canSend, editing, edit, send, text]);

  const startEdit = useCallback((message: MessageWithId) => {
    draftRevision.current += 1;
    setError(undefined);
    setEditing(message);
    setDraftState(message.text);
  }, []);

  const cancelEdit = useCallback(() => {
    draftRevision.current += 1;
    setEditing(null);
    setDraftState('');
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
