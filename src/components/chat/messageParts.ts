import type { AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';

/** Shared by `MessageBubble` (7220) and `ChannelMessage` (7300). */

/** An action on the current user's own message, such as Edit or Delete. */
export type MessageAction = {
  key: string;
  label: string;
  onPress: () => void;
};

/** Shown in place of the text once a message is deleted. */
export const DELETED_MESSAGE_TEXT = 'Message deleted';

/** "6:12 PM" or "6:12 PM · edited". */
export function messageTimeText(time: string, edited?: boolean) {
  return edited ? `${time} · edited` : time;
}

/** One spoken sentence for a message: "You: See you Thursday!, 6:17 PM, edited". */
export function spokenMessage({
  who,
  text,
  time,
  edited,
  deleted,
}: {
  who: string;
  text: string;
  time: string;
  edited?: boolean;
  deleted?: boolean;
}) {
  if (deleted) return `${who}: ${DELETED_MESSAGE_TEXT}, ${time}`;
  return [`${who}: ${text}`.trim().replace(/:$/, ''), time, edited ? 'edited' : '']
    .filter(Boolean)
    .join(', ');
}

/**
 * Screen-reader actions for a message (VoiceOver rotor, TalkBack actions menu), so Edit and
 * Delete don't depend on the long-press gesture.
 */
export function messageAccessibilityActions(actions: MessageAction[] | undefined): {
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
} {
  if (!actions?.length) return {};
  return {
    accessibilityActions: actions.map((action) => ({ name: action.key, label: action.label })),
    onAccessibilityAction: (event) => actions.find((action) => action.key === event.nativeEvent.actionName)?.onPress(),
  };
}
