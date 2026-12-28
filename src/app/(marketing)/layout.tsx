import { Geist, JetBrains_Mono, Newsreader } from "next/font/google";
import "@/components/landing/landing.css";

// Loaded only on the landing page; the signed-in app keeps its system font stack.
const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap", weight: ["400", "500"] });
const display = Newsreader({ subsets: ["latin"], variable: "--font-display", display: "swap", style: ["normal", "italic"], weight: ["400", "500"] });

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <div className={`lp ${sans.variable} ${mono.variable} ${display.variable} min-h-screen antialiased`}>{children}</div>;
}
