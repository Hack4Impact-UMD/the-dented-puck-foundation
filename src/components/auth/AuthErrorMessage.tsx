import { Text, View } from "react-native";
import ErrorIcon from "@/assets/icons/error.svg";
import { useScreenReaderProps, type ScreenReaderStopProps } from "@/components/accessibility";

interface AuthErrorMessageProps extends ScreenReaderStopProps {
  message: string;
}

export function AuthErrorMessage({
  message,
  screenReaderLabel,
  hideFromScreenReader,
  screenReaderOrder,
}: AuthErrorMessageProps) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });

  return (
    <View {...screenReaderProps} className="flex-row gap-2">
      <View aria-hidden className="mt-0.5">
        <ErrorIcon width={22} height={22} />
      </View>
      <Text
        accessibilityRole="alert"
        accessibilityLabel={screenReaderLabel}
        className="flex-1 font-sans text-lg leading-[26px] text-danger-dark"
      >
        {message}
      </Text>
    </View>
  );
}
