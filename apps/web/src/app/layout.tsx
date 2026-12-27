import type { Metadata } from "next";
import "./globals.css";
import PwaRegister from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "PDUSU-LIBRARY",
  description: "University learning, digital library and result alerts",
  manifest: "/manifest.webmanifest",
  themeColor: "#176b4a",
  icons: { icon: "/icons/pdusu.svg", apple: "/icons/pdusu.svg" }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><PwaRegister /><a className="skip-link" href="#main-content">Skip to main content</a><div id="main-content" tabIndex={-1}>{children}</div></body></html>;
}
