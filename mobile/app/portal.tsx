import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Linking, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { accessToken, api } from "../lib/auth";
import { isFromServer, portalPages } from "../lib/portal-pages";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

// The package's default type argument turns every prop into `never`.
const Web = WebView<object>;
const SERVER = `${process.env.EXPO_PUBLIC_API_URL}`;
const SITE = `${SERVER}/`;
type Message = { type: "token" } | { type: "file"; name: string; text: string };

/** A page of the website's portal, shown inside the app and signed in with the app's own login. */
export default function Portal() {
  const { path } = useLocalSearchParams<{ path: string }>();
  const page = portalPages.find((p) => p.path === path) ?? portalPages[0];
  const web = useRef<WebView<object>>(null);
  const canGoBack = useRef(false);
  const [error, setError] = useState("");

  // The phone's back button goes back inside the page first.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!canGoBack.current) return false;
        web.current?.goBack();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  async function onMessage(event: WebViewMessageEvent) {
    // Only our own server is ever given the token.
    if (!isFromServer(event.nativeEvent.url, SERVER)) return;
    try {
      const message = JSON.parse(event.nativeEvent.data) as Message;
      if (message.type === "file") {
        const file = new File(Paths.cache, message.name.replace(/[^\w.-]/g, "_"));
        if (!file.exists) file.create();
        file.writeSync(message.text);
        await Sharing.shareAsync(file.uri, { mimeType: "text/csv" });
      } else {
        let token: string | null = null;
        try {
          // Any request renews an expired token first, or opens the login screen if the session is over.
          await api.request("/me");
          token = await accessToken();
        } finally {
          // With no token the page reports a failure; it does not sign anyone out.
          web.current?.injectJavaScript(
            `window.shopToken = ${JSON.stringify(token ?? undefined)}; window.dispatchEvent(new Event("shop-token")); true;`,
          );
        }
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const outside = (url: string) => void Linking.openURL(url).catch((e) => setError(messageOf(e)));

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: page.title }} />
      {error ? (
        <View style={styles.screen}>
          <ErrorText message={error} />
          <Button title="Try again" onPress={() => { setError(""); web.current?.reload(); }} />
        </View>
      ) : null}
      <Web
        ref={web}
        source={{ uri: SITE + page.path }}
        onMessage={onMessage}
        onNavigationStateChange={(state) => (canGoBack.current = state.canGoBack)}
        onShouldStartLoadWithRequest={({ url }) => {
          if (url.startsWith(SITE) || url.startsWith("blob:") || url === "about:blank") return true;
          outside(url);
          return false;
        }}
        onOpenWindow={({ nativeEvent: { targetUrl } }) => {
          if (targetUrl.startsWith(SITE)) web.current?.injectJavaScript(`location.assign(${JSON.stringify(targetUrl)}); true;`);
          else outside(targetUrl);
        }}
        onError={() => setError("Could not reach the server. Check your connection.")}
        geolocationEnabled
        startInLoadingState
      />
    </View>
  );
}
