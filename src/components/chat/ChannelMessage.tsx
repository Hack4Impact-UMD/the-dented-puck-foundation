import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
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
  /** Offered to screen readers as actions on the message. */
  actions?: MessageAction[];
};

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
        <View className="flex-row items-start gap-1">
          {interactive ? (
            <Pressable {...bodyA11y} {...skipFocusProps(hideFromScreenReader)} onLongPress={onLongPress} delayLongPress={350} className="flex-1 gap-0.5 active:opacity-80">
              {body}
            </Pressable>
          ) : (
            <View {...bodyA11y} className="flex-1 gap-0.5">
              {body}
            </View>
          )}
          {onLongPress ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Message actions"
              accessibilityHint="Opens Edit and Delete options"
              {...skipFocusProps(hideFromScreenReader)}
              onPress={onLongPress}
              className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
            >
              <Ionicons name="ellipsis-horizontal" size={20} color="#FFFFFF" />
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}
