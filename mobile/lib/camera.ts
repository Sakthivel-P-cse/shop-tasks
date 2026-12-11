import type { BarcodeType } from "expo-camera";

/** The shop's screen shows a QR code. Product packages carry EAN-13, EAN-8 or Code 128 barcodes. */
export const scanTypes = (mode: "code" | "barcode"): BarcodeType[] =>
  mode === "barcode" ? ["ean13", "ean8", "code128"] : ["qr"];
