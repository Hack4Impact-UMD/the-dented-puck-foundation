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

const send = { mutateAsync: jest.fn() };
const edit = { mutateAsync: jest.fn() };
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
  send.mutateAsync.mockReset().mockResolvedValue(undefined);
  edit.mutateAsync.mockReset().mockResolvedValue(undefined);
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
    expect(send.mutateAsync).not.toHaveBeenCalled();
  });

  it('clears the field as soon as you send, and sends the trimmed text', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.setDraft('  See you there  '));
    await act(() => result.current.submit());
    expect(send.mutateAsync).toHaveBeenCalledWith('See you there');
    expect(result.current.draft).toBe('');
  });

  it('puts the text back and shows an error when sending fails', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.setDraft('See you there'));
    send.mutateAsync.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      result.current.submit();
      await Promise.resolve();
    });
    expect(result.current.draft).toBe('See you there');
    expect(result.current.error).toBe('readable: offline');
  });

  it('does not restore a failed earlier send over a newer draft and still reports its failure', async () => {
    let rejectFirstSend!: (error: Error) => void;
    send.mutateAsync
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirstSend = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));

    await act(() => result.current.setDraft('First message'));
    await act(() => result.current.submit());
    await act(() => result.current.setDraft('Second message'));
    await act(() => result.current.submit());
    await act(async () => {
      rejectFirstSend(new Error('offline'));
      await Promise.resolve();
    });

    expect(result.current.draft).toBe('');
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
    expect(edit.mutateAsync).toHaveBeenCalledWith({ messageId: 'msg_1', text: 'Practice Friday' });
    expect(result.current.editing).toBeNull();
    expect(send.mutateAsync).not.toHaveBeenCalled();
  });

  it('restores a failed edit when its draft revision is unchanged', async () => {
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.startEdit(message));
    await act(() => result.current.setDraft('Practice Friday'));
    edit.mutateAsync.mockRejectedValueOnce(new Error('offline'));

    await act(async () => {
      result.current.submit();
      await Promise.resolve();
    });

    expect(result.current.editing).toEqual(message);
    expect(result.current.draft).toBe('Practice Friday');
    expect(result.current.error).toBe('readable: offline');
  });

  it('does not restore a failed edit over a newer draft session', async () => {
    let rejectEdit!: (error: Error) => void;
    edit.mutateAsync.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectEdit = reject;
        }),
    );
    const { result } = await renderHook(() => useChatComposer('conversation_9001'));
    await act(() => result.current.startEdit(message));
    await act(() => result.current.setDraft('Practice Friday'));
    await act(() => result.current.submit());
    await act(() => result.current.setDraft('A newer draft'));
    await act(async () => {
      rejectEdit(new Error('offline'));
      await Promise.resolve();
    });

    expect(result.current.editing).toBeNull();
    expect(result.current.draft).toBe('A newer draft');
    expect(result.current.error).toBe('readable: offline');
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
