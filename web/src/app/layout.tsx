import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Shop Tasks", description: "Tasks for shops and godowns" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
