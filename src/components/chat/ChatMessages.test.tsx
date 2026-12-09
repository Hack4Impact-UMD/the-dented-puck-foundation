import { fireEvent, render, screen } from '@testing-library/react-native';
import { ChannelMessage } from './ChannelMessage';
import { MessageBubble } from './MessageBubble';

const noop = () => {};

describe('MessageBubble', () => {
  it('reads your own message as "You" with the time', async () => {
    await render(<MessageBubble text="See you Thursday!" time="6:17 PM" direction="outgoing" />);
    expect(screen.getByLabelText('You: See you Thursday!, 6:17 PM')).toBeTruthy();
  });

  it('reads the sender of an incoming message', async () => {
    await render(<MessageBubble text="Got it." time="6:15 PM" direction="incoming" sender="Jordan P." />);
    expect(screen.getByLabelText('Jordan P.: Got it., 6:15 PM')).toBeTruthy();
  });

  it('shows and reads "edited"', async () => {
    await render(<MessageBubble text="Practice Friday" time="6:12 PM" direction="outgoing" edited />);
    expect(screen.getByText('6:12 PM · edited')).toBeTruthy();
    expect(screen.getByLabelText('You: Practice Friday, 6:12 PM, edited')).toBeTruthy();
  });

  it('replaces a deleted message and drops its actions', async () => {
    await render(
      <MessageBubble
        text=""
        time="6:12 PM"
        direction="outgoing"
        deleted
        actions={[{ key: 'edit', label: 'Edit message', onPress: noop }]}
      />,
    );
    expect(screen.getByText('Message deleted')).toBeTruthy();
    const message = screen.getByLabelText('You: Message deleted, 6:12 PM');
    expect(message.props.accessibilityActions).toBeUndefined();
  });

  it('offers Edit and Delete to screen readers and runs them', async () => {
    const onEdit = jest.fn();
    const onDelete = jest.fn();
    await render(
      <MessageBubble
        text="Hi"
        time="6:12 PM"
        direction="outgoing"
        onLongPress={noop}
        actions={[
          { key: 'edit', label: 'Edit message', onPress: onEdit },
          { key: 'delete', label: 'Delete message', onPress: onDelete },
        ]}
      />,
    );
    const message = screen.getByLabelText('You: Hi, 6:12 PM');
    expect(message.props.accessibilityActions).toEqual([
      { name: 'edit', label: 'Edit message' },
      { name: 'delete', label: 'Delete message' },
    ]);
    await fireEvent(message, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(onDelete).toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('opens the menu on a long press', async () => {
    const onLongPress = jest.fn();
    await render(<MessageBubble text="Hi" time="6:12 PM" direction="outgoing" onLongPress={onLongPress} />);
    await fireEvent(screen.getByLabelText('You: Hi, 6:12 PM'), 'longPress');
    expect(onLongPress).toHaveBeenCalled();
  });

  it('provides a keyboard-focusable action button', async () => {
    const onLongPress = jest.fn();
    await render(<MessageBubble text="Hi" time="6:12 PM" direction="outgoing" onLongPress={onLongPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Message actions' }));
    expect(onLongPress).toHaveBeenCalled();
  });
});

describe('ChannelMessage', () => {
  it('reads the sender and role', async () => {
    await render(<ChannelMessage sender="Coach Riley" role="Coach" text="Full gear." time="8:10 PM" />);
    expect(screen.getByLabelText('Coach Riley, Coach: Full gear., 8:10 PM')).toBeTruthy();
  });

  it('labels your own message "(You)"', async () => {
    await render(<ChannelMessage sender="nitara.sen" isOwn text="On my way" time="8:12 PM" />);
    expect(screen.getByText('nitara.sen (You)')).toBeTruthy();
    expect(screen.getByLabelText('nitara.sen (You): On my way, 8:12 PM')).toBeTruthy();
  });

  it('shows "Message deleted"', async () => {
    await render(<ChannelMessage sender="Coach Riley" text="" time="8:10 PM" deleted />);
    expect(screen.getByText('Message deleted')).toBeTruthy();
  });

  it('provides a keyboard-focusable action button for your own messages', async () => {
    const onLongPress = jest.fn();
    await render(
      <ChannelMessage
        sender="Nitara"
        isOwn
        text="On my way"
        time="8:12 PM"
        onLongPress={onLongPress}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Message actions' }));
    expect(onLongPress).toHaveBeenCalled();
  });
});
