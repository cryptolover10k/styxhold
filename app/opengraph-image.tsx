import { ImageResponse } from "next/og";

export const alt =
  "Styxhold — Payables Vigil: the AP desk that refuses to pay the wrong account";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "72px 88px",
          background:
            "linear-gradient(135deg, #07111F 0%, #12283F 42%, #244A73 78%, #3E6E8C 100%)",
          color: "#EAF3F5",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <svg width="104" height="130" viewBox="9 1 48 60">
            <defs>
              <linearGradient id="river" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#EAF3F5" />
                <stop offset="0.45" stopColor="#78B0BE" />
                <stop offset="1" stopColor="#5B8DB8" />
              </linearGradient>
            </defs>
            <path
              d="M45 15 C38 8, 24 9, 20 17 C16 25, 24 29, 33 31 C42 33, 48 37, 44 45 C40 53, 25 54, 18 46"
              fill="none"
              stroke="url(#river)"
              strokeWidth="9"
              strokeLinecap="round"
            />
            <circle cx="50" cy="12" r="4" fill="url(#river)" />
          </svg>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                fontSize: 92,
                fontWeight: 700,
                letterSpacing: -2,
                lineHeight: 1,
              }}
            >
              Styxhold
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 600,
                letterSpacing: 12,
                color: "#A9C6D2",
                marginTop: 14,
              }}
            >
              PAYABLES VIGIL
            </div>
          </div>
        </div>
        <div
          style={{
            fontSize: 44,
            lineHeight: 1.25,
            marginTop: 64,
            maxWidth: 980,
            color: "#FFFFFF",
          }}
        >
          The AP desk that refuses to pay the wrong account.
        </div>
        <div style={{ fontSize: 27, marginTop: 26, color: "#A9C6D2" }}>
          Bank details on file are an oath. Break it, and the payment holds.
        </div>
      </div>
    ),
    size,
  );
}
