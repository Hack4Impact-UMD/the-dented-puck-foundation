import { Pressable, Text, TextInput, View } from 'react-native';
import CheckIcon from '@/assets/icons/check-small.svg';
import SendIcon from '@/assets/icons/send.svg';
import {
  skipFocusProps,
  useScreenReaderProps,
  withPressAnnouncement,
  type ScreenReaderControlText,
  type ScreenReaderFieldText,
  type ScreenReaderProps,
} from '@/components/accessibility';
import { colors, PLACEHOLDER_COLOR } from './tokens';

export type MessageComposerScreenReaderParts = {
  /** The text field. Default label: the placeholder, or "Edit message" while editing. */
  input?: ScreenReaderFieldText;
  /** The send button. Default label: "Send message", or "Save edit" while editing. */
  send?: ScreenReaderControlText;
  /** Cancel in the editing banner. Default label: "Cancel editing". */
  cancelEdit?: ScreenReaderControlText;
};

type Props = ScreenReaderProps & {
  value: string;
  onChangeText: (text: string) => void;
  /** The send button (and the keyboard's Send key on a single-line field). */
  onSend: () => void;
  /** Whether Send is enabled. Default: there is text. */
  canSend?: boolean;
  /** For example "Message Jordan P." or "Message #team". */
  placeholder: string;
  /** Shows the "Editing message" banner with Cancel, and turns Send into Save. */
  editing?: { onCancel: () => void };
  screenReaderParts?: MessageComposerScreenReaderParts;
};

/**
 * Bottom bar of a conversation (Figma 7220, 7300): the message field and a Send button.
 * Reading order: editing banner and Cancel, field, Send.
 */
export function MessageComposer({
  value,
  onChangeText,
  onSend,
  canSend,
  placeholder,
  editing,
  screenReaderParts,
  hideFromScreenReader,
  screenReaderOrder,
}: Props) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });
  const send = screenReaderParts?.send;
  const cancel = screenReaderParts?.cancelEdit;
  const enabled = canSend ?? value.trim().length > 0;

  return (
    <View {...screenReaderProps} className="gap-3 border-t border-line-faint bg-black px-4 pb-7 pt-3">
      {editing ? (
        <View className="flex-row items-center justify-between gap-3 rounded-lg bg-surface-alt-dark pl-3.5">
          <Text className="shrink font-sans-bold text-body text-white">Editing message</Text>
          <Pressable
            {...skipFocusProps(hideFromScreenReader)}
            onPress={withPressAnnouncement(editing.onCancel, cancel?.pressAnnouncement)}
            accessibilityRole="button"
            accessibilityLabel={cancel?.label ?? 'Cancel editing'}
            accessibilityHint={cancel?.hint}
            className="min-h-12 justify-center px-3.5 active:opacity-70"
          >
            <Text className="font-sans-bold text-body text-white underline">Cancel</Text>
          </Pressable>
        </View>
      ) : null}

      <View className="flex-row items-end gap-2">
        <TextInput
          {...skipFocusProps(hideFromScreenReader)}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={PLACEHOLDER_COLOR}
          multiline
          accessibilityLabel={screenReaderParts?.input?.label ?? (editing ? 'Edit message' : placeholder)}
          accessibilityHint={screenReaderParts?.input?.hint}
          // 52 px tall with one line; grows to about five lines, then scrolls.
          className="max-h-[148px] min-h-[52px] flex-1 rounded-lg border-2 border-line bg-surface-alt-dark px-3.5 pb-3 pt-3 font-sans text-[18px] leading-[22px] text-white"
          textAlignVertical="center"
        />
        <Pressable
          {...skipFocusProps(hideFromScreenReader)}
          onPress={withPressAnnouncement(onSend, send?.pressAnnouncement)}
          disabled={!enabled}
          accessibilityRole="button"
          accessibilityLabel={send?.label ?? (editing ? 'Save edit' : 'Send message')}
          accessibilityHint={send?.hint}
          accessibilityState={{ disabled: !enabled }}
          className={`h-[52px] w-[52px] items-center justify-center rounded-lg border-2 active:opacity-70 ${
            enabled ? 'border-brand bg-brand' : 'border-line bg-surface-alt-dark'
          }`}
        >
          {editing ? (
            <CheckIcon width={26} height={26} color={enabled ? colors.black : colors.line} />
          ) : (
            <SendIcon width={24} height={24} color={enabled ? colors.black : colors.line} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
