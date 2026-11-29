import { Text, View } from "react-native";
import ErrorIcon from "@/assets/icons/error.svg";
import { useScreenReaderProps, type ScreenReaderStopProps } from "@/components/accessibility";

interface AuthErrorBannerProps extends ScreenReaderStopProps {
  title: string;
  message: string;
}

// Form-level error above the fields, e.g. a wrong email or password (Figma 5120).
// Field-level errors use AuthErrorMessage under the field instead.
export function AuthErrorBanner({ title, message, screenReaderLabel, hideFromScreenReader, screenReaderOrder }: AuthErrorBannerProps) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });

  return (
    <View
      {...screenReaderProps}
      accessible
      accessibilityRole="alert"
      accessibilityLabel={screenReaderLabel ?? `${title} ${message}`}
      className="gap-2.5 rounded border-2 border-danger-dark bg-surface-field p-4"
    >
      <View className="flex-row gap-2">
        <View aria-hidden className="mt-0.5">
          <ErrorIcon width={22} height={22} />
        </View>
        <Text className="flex-1 font-sans text-lg text-danger-dark">{title}</Text>
      </View>
      <Text className="font-sans text-lg text-white">{message}</Text>
    </View>
  );
}
