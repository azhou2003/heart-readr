import type { Metadata } from "next";
import "./site.css";

export const metadata: Metadata = {
  title: "HeartReadr — Turn video readings into CSV",
  description: "Learn to extract numeric readings from local videos, review flagged frames, and save a timestamped CSV with HeartReadr.",
  icons: { icon: "/heartreader-icon.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body id="top">{children}</body></html>;
}
