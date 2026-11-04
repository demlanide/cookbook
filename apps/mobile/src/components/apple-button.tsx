import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';

/** Apple's own "Continue with Apple" button, sized like the design's primary pill. Hidden where unavailable. */
export function AppleButton({ onPress }: { onPress: () => void }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    AppleAuthentication.isAvailableAsync().then(setAvailable, () => setAvailable(false));
  }, []);
  if (!available) return null;
  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
      cornerRadius={28}
      onPress={onPress}
      style={{ alignSelf: 'stretch', height: 56 }}
    />
  );
}
