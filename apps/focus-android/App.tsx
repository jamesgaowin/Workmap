import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { runCommand } from './src/db';

type NativeCall = { id: string; cmd: string; args?: Record<string, unknown> };
type Phase = 'loading' | 'ready' | 'error';

export default function App() {
  const webRef = useRef<WebView>(null);
  const oauth = useRef<((url: string) => void) | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorText, setErrorText] = useState('The timer page did not start.');

  useEffect(() => {
    const timer = setTimeout(() => {
      setPhase((current) => (current === 'loading' ? 'error' : current));
    }, 8000);
    return () => clearTimeout(timer);
  }, []);

  const settle = (id: string, ok: boolean, payload: unknown) => {
    const script = `window.__focusSettle && window.__focusSettle(${JSON.stringify(id)}, ${ok ? 'true' : 'false'}, ${JSON.stringify(payload)}); true;`;
    webRef.current?.injectJavaScript(script);
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let message: NativeCall;
    try {
      message = JSON.parse(event.nativeEvent.data) as NativeCall;
    } catch {
      return;
    }
    void handle(message);
  };

  const handle = async (message: NativeCall) => {
    const args = message.args ?? {};
    try {
      if (message.cmd === 'ready') {
        setPhase('ready');
        return;
      }
      if (message.cmd === 'capture_oauth') {
        const url = await new Promise<string>((resolve) => {
          oauth.current = resolve;
        });
        settle(message.id, true, url);
        return;
      }
      if (message.cmd === 'open_url') {
        const url = String(args.url ?? '');
        if (oauth.current) {
          const waiting = oauth.current;
          oauth.current = null;
          const result = await WebBrowser.openAuthSessionAsync(url, 'focusing://auth/callback');
          waiting(result.type === 'success' ? result.url : '');
        } else if (url) {
          await Linking.openURL(url);
        }
        settle(message.id, true, null);
        return;
      }
      settle(message.id, true, await runCommand(message.cmd, args));
    } catch (error) {
      settle(message.id, false, error instanceof Error ? error.message : 'Android command failed.');
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <WebView
        ref={webRef}
        style={styles.web}
        source={{ uri: 'file:///android_asset/web/index.html' }}
        onMessage={onMessage}
        onError={(event) => {
          setErrorText(event.nativeEvent.description || 'The timer page did not load.');
          setPhase('error');
        }}
        originWhitelist={['*']}
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        allowingReadAccessToURL="file:///android_asset/web/"
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
      />
      {phase === 'ready' ? null : (
        <View style={styles.cover}>
          <Text style={styles.title}>Focusing</Text>
          {phase === 'error' ? <Text style={styles.error}>{errorText}</Text> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f3eee6' },
  web: { flex: 1, backgroundColor: '#f3eee6' },
  cover: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f3eee6',
    padding: 24,
  },
  title: { fontSize: 28, color: '#5c564e' },
  error: { marginTop: 12, fontSize: 14, lineHeight: 20, textAlign: 'center', color: '#8d534a' },
});
