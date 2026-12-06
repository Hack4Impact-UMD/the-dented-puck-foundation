import { Pressable, Text, View } from 'react-native';
import { skipFocusProps, useScreenReaderProps, type ScreenReaderStopProps } from '@/components/accessibility';
import { Avatar } from '@/components/ui/Avatar';
import { Tag } from '@/components/ui/Tag';
import {
  DELETED_MESSAGE_TEXT,
  messageAccessibilityActions,
  messageTimeText,
  spokenMessage,
  type MessageAction,
} from './messageParts';

type Props = ScreenReaderStopProps & {
  sender: string;
  text: string;
  time: string;
  /** Shown as a yellow tag after the name, for example "Coach". */
  role?: string;
  avatarTone?: 'brand' | 'light';
  /** The current user's own message: the name reads "{sender} (You)". */
  isOwn?: boolean;
  /** Adds "· edited" after the time. */
  edited?: boolean;
  /** Replaces the text with "Message deleted". Hides actions. */
  deleted?: boolean;
  /** Long press on the message (opens the Edit / Delete sheet for your own messages). */
  onLongPress?: () => void;
  /** Offered to screen readers as actions on the message. Pass the same ones the long-press sheet shows. */
  actions?: MessageAction[];
};

/** One message in a team channel (Figma 7300): avatar, name, role tag, time and text. */
export function ChannelMessage({
  sender,
  text,
  time,
  role,
  avatarTone = 'light',
  isOwn = false,
  edited = false,
  deleted = false,
  onLongPress,
  actions,
  screenReaderLabel,
  hideFromScreenReader,
  screenReaderOrder,
}: Props) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });
  const name = isOwn ? `${sender} (You)` : sender;
  const interactive = !deleted && (!!onLongPress || !!actions?.length);
  const label = screenReaderLabel ?? spokenMessage({ who: [name, role].filter(Boolean).join(', '), text, time, edited, deleted });

  const body = (
    <>
      <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
        <Text className="font-sans-bold text-body text-white">{name}</Text>
        {role ? <Tag label={role} size="compact" hideFromScreenReader /> : null}
        <Text className="font-sans text-body text-ink-muted-dark">{messageTimeText(time, edited)}</Text>
      </View>
      {deleted ? (
        <Text className="font-sans text-body text-ink-muted-dark">{DELETED_MESSAGE_TEXT}</Text>
      ) : text.trim() ? (
        <Text className="font-sans text-body text-white">{text}</Text>
      ) : null}
    </>
  );
  const bodyA11y = {
    accessible: true,
    accessibilityRole: 'text' as const,
    accessibilityLabel: label,
    ...(interactive ? messageAccessibilityActions(actions) : {}),
  };

  return (
    <View {...screenReaderProps} className="flex-row items-start gap-3">
      <Avatar name={sender} size={44} tone={avatarTone} />
      <View className="flex-1 gap-2">
        {interactive ? (
          <Pressable {...bodyA11y} {...skipFocusProps(hideFromScreenReader)} onLongPress={onLongPress} delayLongPress={350} className="gap-0.5 active:opacity-80">
            {body}
          </Pressable>
        ) : (
          <View {...bodyA11y} className="gap-0.5">
            {body}
          </View>
        )}
      </View>
    </View>
  );
}
