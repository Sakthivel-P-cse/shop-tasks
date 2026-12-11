import { CameraView, useCameraPermissions } from "expo-camera";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { finishCapture } from "../lib/capture";
import { scanTypes } from "../lib/camera";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

/** Opens the camera to take a photo (mode=photo), scan the shop code (mode=code) or read a product barcode (mode=barcode). */
export default function Capture() {
  const { mode } = useLocalSearchParams<{ mode: "photo" | "code" | "barcode" }>();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const done = useRef(false);
  const [error, setError] = useState("");

  const finish = (result: Parameters<typeof finishCapture>[0]) => {
    if (done.current) return;
    done.current = true;
    finishCapture(result);
    router.back();
  };

  // Leaving with the back button counts as cancelling.
  useEffect(() => () => finishCapture(null), []);

  async function snap() {
    try {
      const picture = await camera.current?.takePictureAsync({ quality: 0.6 });
      if (picture) finish({ kind: "photo", uri: picture.uri });
    } catch (e) {
      setError(messageOf(e));
    }
  }

  if (!permission) return <Text style={styles.text}>Loading…</Text>;
  if (!permission.granted) {
    return (
      <View style={styles.screen}>
        <Text style={styles.text}>Shop Tasks needs the camera for this task.</Text>
        <Button title="Allow camera" onPress={requestPermission} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: mode === "photo" ? "Take a photo" : mode === "barcode" ? "Scan the barcode" : "Scan the shop code" }} />
      <CameraView
        ref={camera}
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: scanTypes(mode === "barcode" ? "barcode" : "code") }}
        onBarcodeScanned={mode !== "photo" ? ({ data }) => finish({ kind: "code", value: data }) : undefined}
      />
      <View style={styles.screen}>
        <ErrorText message={error} />
        {mode === "photo" ? <Button title="Take photo" onPress={snap} /> : <Text style={styles.text}>Point the camera at the {mode === "barcode" ? "barcode on the package" : "code on the shop screen"}.</Text>}
      </View>
    </View>
  );
}
