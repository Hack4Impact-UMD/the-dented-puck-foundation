import { fireEvent, render, screen } from '@testing-library/react-native';
import { MessageComposer } from './MessageComposer';

const noop = () => {};

describe('MessageComposer', () => {
  it('disables Send while the field is empty', async () => {
    const onSend = jest.fn();
    await render(<MessageComposer value="   " onChangeText={noop} onSend={onSend} placeholder="Message Jordan P." />);
    const send = screen.getByLabelText('Send message');
    expect(send.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(send);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends when there is text', async () => {
    const onSend = jest.fn();
    await render(<MessageComposer value="Hi" onChangeText={noop} onSend={onSend} placeholder="Message Jordan P." />);
    await fireEvent.press(screen.getByLabelText('Send message'));
    expect(onSend).toHaveBeenCalled();
  });

  it('shows the editing banner and saves instead of sending', async () => {
    const onCancel = jest.fn();
    await render(
      <MessageComposer value="Practice Friday" onChangeText={noop} onSend={noop} placeholder="Message #team" editing={{ onCancel }} />,
    );
    expect(screen.getByText('Editing message')).toBeTruthy();
    expect(screen.getByLabelText('Save edit')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel editing'));
    expect(onCancel).toHaveBeenCalled();
  });
});
