import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PDUSU-LIBRARY",
  description: "University learning, digital library and result alerts"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
