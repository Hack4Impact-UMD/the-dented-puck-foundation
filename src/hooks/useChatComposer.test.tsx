import { Alert } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useDeleteMessage, useEditMessage, useSendMessage } from '@/hooks/useMessages';
import type { MessageWithId } from '@/types';
import { useChatComposer } from './useChatComposer';

jest.mock('@/hooks/useMessages', () => ({
  useSendMessage: jest.fn(),
  useEditMessage: jest.fn(),
  useDeleteMessage: jest.fn(),
}));
jest.mock('@/services/messageService', () => ({
  getMessageError: (err: Error) => `readable: ${err.message}`,
}));

type Callbacks = { onSuccess?: () => void; onError?: (err: Error) => void };
const send = { mutate: jest.fn() };
const edit = { mutate: jest.fn() };
const remove = { mutate: jest.fn() };

const message: MessageWithId = {
  id: 'msg_1',
  conversationId: 'conversation_9001',
  type: 'text',
  text: 'Practice Thursday',
  senderId: 'uid_me',
  timeSent: new Date(),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useSendMessage).mockReturnValue(send as never);
  jest.mocked(useEditMessage).mockReturnValue(edit as never);
  jest.mocked(useDeleteMessage).mockReturnValue(remove as never);
});

describe('useChatComposer', () => {
  it("can't send an empty message", async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.setDraft('   '));
    expect(result.current.canSend).toBe(false);
    await act(() => result.current.submit());
    expect(send.mutate).not.toHaveBeenCalled();
  });

  it('clears the field as soon as you send, and sends the trimmed text', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.setDraft('  See you there  '));
    await act(() => result.current.submit());
    expect(send.mutate).toHaveBeenCalledWith('See you there', expect.any(Object));
    expect(result.current.draft).toBe('');
  });

  it('puts the text back and shows an error when sending fails', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.setDraft('See you there'));
    await act(() => result.current.submit());
    const { onError } = send.mutate.mock.calls[0][1] as Callbacks;
    await act(() => onError?.(new Error('offline')));
    expect(result.current.draft).toBe('See you there');
    expect(result.current.error).toBe('readable: offline');
  });

  it('edits: fills the field, then saves the new text', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.startEdit(message));
    expect(result.current.draft).toBe('Practice Thursday');
    // unchanged text can't be saved
    expect(result.current.canSend).toBe(false);
    await act(() => result.current.setDraft('Practice Friday'));
    await act(() => result.current.submit());
    expect(edit.mutate).toHaveBeenCalledWith({ messageId: 'msg_1', text: 'Practice Friday' }, expect.any(Object));
    expect(result.current.editing).toBeNull();
    expect(send.mutate).not.toHaveBeenCalled();
  });

  it('asks before deleting, then deletes', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.confirmDelete(message));
    expect(remove.mutate).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(() => buttons.find((b) => b.text === 'Delete')?.onPress?.());
    expect(remove.mutate).toHaveBeenCalledWith('msg_1', expect.any(Object));
  });
});
