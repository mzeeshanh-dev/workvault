import { ImageResponse } from "next/og";

export const alt = "WorkVault: the work log that remembers what you built";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Share image: the product line on the landing page's dark ground, with the ›_ mark. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0F120F", padding: "72px 80px", color: "#F1F0E8" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 64 64">
            <rect width="64" height="64" rx="14" fill="#181D19" />
            <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" fill="none" stroke="#303830" strokeWidth="3" />
            <path d="M17 21l12 11-12 11" fill="none" stroke="#D97745" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M33 44h15" fill="none" stroke="#F1F0E8" strokeWidth="6" strokeLinecap="round" />
          </svg>
          <span style={{ fontSize: 36, letterSpacing: -0.5 }}>WorkVault</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <span style={{ fontSize: 76, lineHeight: 1.02, letterSpacing: -2, maxWidth: 940 }}>The work log that remembers what you built.</span>
          <span style={{ fontSize: 28, color: "#A3A99E", maxWidth: 940 }}>Daily notes structured by AI, project docs with versions, cited answers from your own records, and exportable reports.</span>
        </div>
        <div style={{ display: "flex", gap: 32, fontSize: 22, color: "#858B80", borderTop: "1px solid #2A312A", paddingTop: 28 }}>
          <span style={{ color: "#E08251" }}>Open source · MIT</span>
          <span>Bring your own Groq key</span>
          <span>PDF · Word · CSV · Markdown</span>
        </div>
      </div>
    ),
    size
  );
}
