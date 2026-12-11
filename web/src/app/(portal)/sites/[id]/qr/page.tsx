"use client";

import QRCode from "qrcode";
import { use, useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { ErrorText } from "@/lib/forms";

/** Kept open on a spare phone or tablet at the site. The code changes every 30 seconds. */
export default function ShopCodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const { code } = await api.request<{ code: string }>(`/sites/${id}/qr`);
        const data = await QRCode.toDataURL(code, { width: 360, margin: 2 });
        if (live) {
          setImage(data);
          setError("");
        }
      } catch (e) {
        if (live) setError(messageOf(e));
      }
    }
    void refresh();
    const timer = setInterval(refresh, 10_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);

  return (
    <div className="space-y-3 text-center">
      <h1 className="text-xl font-semibold">Shop code</h1>
      <p className="text-sm text-slate-600">Staff scan this with the app. It changes every 30 seconds, so keep this screen open.</p>
      <ErrorText message={error} />
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- generated data URL
        <img src={image} alt="Shop code to scan" width={360} height={360} className="mx-auto rounded border" />
      )}
    </div>
  );
}
