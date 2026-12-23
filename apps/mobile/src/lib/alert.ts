import { Alert as NativeAlert, Platform } from 'react-native';

type AlertButton = {
  text?: string;
  onPress?: (value?: string) => void;
  style?: 'default' | 'cancel' | 'destructive';
};

type AlertOptions = { cancelable?: boolean };
type PromptCallback = (value?: string) => void;

function webAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (typeof window === 'undefined') return;
  const options = buttons?.length ? buttons : [{ text: 'OK' }];
  const cancel = options.find((button) => button.style === 'cancel')
    ?? options.find((button) => /^(cancel|keep|stay|later|close)$/i.test(button.text ?? ''));
  const action = options.find((button) => button !== cancel) ?? options[0];
  const text = [title, message, options.length > 1 ? `\n${action.text ?? 'OK'} / ${cancel?.text ?? 'Cancel'}` : ''].filter(Boolean).join('\n\n');

  if (options.length === 1 || !cancel) {
    window.alert(text);
    action.onPress?.();
    return;
  }
  if (window.confirm(text)) action.onPress?.();
  else cancel.onPress?.();
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (Platform.OS !== 'web') {
      NativeAlert.alert(title, message, buttons, options);
      return;
    }
    webAlert(title, message, buttons);
  },
  prompt(title: string, message?: string, callback?: PromptCallback, _type?: string, defaultValue?: string) {
    if (Platform.OS !== 'web') {
      NativeAlert.prompt(title, message, callback, _type as never, defaultValue);
      return;
    }
    if (typeof window === 'undefined') return;
    const value = window.prompt([title, message].filter(Boolean).join('\n\n'), defaultValue);
    callback?.(value ?? undefined);
  },
};
