import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { skipFocusProps, useScreenReaderProps, type ScreenReaderStopProps } from '@/components/accessibility';
import { Avatar } from '@/components/ui/Avatar';
import {
  DELETED_MESSAGE_TEXT,
  messageAccessibilityActions,
  messageTimeText,
  spokenMessage,
  type MessageAction,
} from './messageParts';

type Props = ScreenReaderStopProps & {
  text: string;
  time: string;
  /** `outgoing`: yellow, on the right. `incoming`: dark grey, on the left with the sender's avatar. */
  direction: 'incoming' | 'outgoing';
  /** Incoming only; used for the avatar and the spoken label. */
  sender?: string;
  avatarTone?: 'brand' | 'light';
  /** Adds "· edited" after the time. */
  edited?: boolean;
  /** Replaces the text with "Message deleted" in an outlined bubble. Hides actions. */
  deleted?: boolean;
  /** Long press on the bubble (opens the Edit / Delete sheet for your own messages). */
  onLongPress?: () => void;
  /** Offered to screen readers as actions on the message. Pass the same ones the long-press sheet shows. */
  actions?: MessageAction[];
};

/**
 * One message in a direct conversation (Figma 7220). Read as "{sender or You}: {text}, {time}",
 * plus "edited".
 */
export function MessageBubble({
  text,
  time,
  direction,
  sender,
  avatarTone = 'light',
  edited = false,
  deleted = false,
  onLongPress,
  actions,
  screenReaderLabel,
  hideFromScreenReader,
  screenReaderOrder,
}: Props) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });
  const outgoing = direction === 'outgoing';
  const hasText = deleted || text.trim().length > 0;
  const interactive = !deleted && (!!onLongPress || !!actions?.length);
  const label = screenReaderLabel ?? spokenMessage({ who: outgoing ? 'You' : (sender ?? 'Them'), text, time, edited, deleted });

  const bubbleShape = outgoing
    ? 'rounded-bl-2xl rounded-br rounded-tl-2xl rounded-tr-2xl'
    : 'rounded-bl rounded-br-2xl rounded-tl-2xl rounded-tr-2xl';
  const bubbleFill = deleted
    ? 'border border-line-faint'
    : outgoing
      ? 'bg-brand'
      : 'border border-line-faint bg-surface-alt-dark';
  const textColor = deleted ? 'text-ink-muted-dark' : outgoing ? 'text-on-brand' : 'text-white';

  const body = (
    <>
      {hasText ? (
        <View className={`px-3.5 py-2.5 ${bubbleShape} ${bubbleFill}`}>
          <Text className={`font-sans text-body ${textColor}`}>{deleted ? DELETED_MESSAGE_TEXT : text}</Text>
        </View>
      ) : null}
      <Text className="font-sans text-body text-ink-muted-dark">{messageTimeText(time, edited)}</Text>
    </>
  );
  const bodyClassName = `gap-0.5 ${outgoing ? 'items-end' : 'items-start'}`;
  const bodyA11y = {
    accessible: true,
    accessibilityRole: 'text' as const,
    accessibilityLabel: label,
    ...(interactive ? messageAccessibilityActions(actions) : {}),
  };

  return (
    <View {...screenReaderProps} className={`flex-row items-end gap-2 ${outgoing ? 'justify-end' : ''}`}>
      {!outgoing && sender ? (
        <View className="pb-[26px]">
          <Avatar name={sender} size={36} tone={avatarTone} />
        </View>
      ) : null}
      {/* About 250 of Figma's 380 px; a share of the width wraps better at large text sizes. */}
      <View className={`max-w-[78%] shrink gap-2 ${outgoing ? 'items-end' : 'items-start'}`}>
        <View className={`flex-row items-end gap-1 ${outgoing ? 'justify-end' : 'justify-start'}`}>
          {interactive ? (
            <Pressable {...bodyA11y} {...skipFocusProps(hideFromScreenReader)} onLongPress={onLongPress} delayLongPress={350} className={`${bodyClassName} active:opacity-80`}>
              {body}
            </Pressable>
          ) : (
            <View {...bodyA11y} className={bodyClassName}>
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
