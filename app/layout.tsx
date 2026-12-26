import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  ),
  title: "Styxhold — Payables Vigil: the AP desk that refuses to pay the wrong account",
  description:
    "A multi-agent accounts-payable desk: deterministic policy holds wrong-account payments, a red-team agent attacks it, and every decision gets a signed evidence pack. Synthetic demo data.",
  openGraph: {
    title: "Styxhold — Payables Vigil",
    description:
      "The AP desk that refuses to pay the wrong account. Bank details on file are an oath — break it, and the payment holds.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Styxhold — Payables Vigil",
    description:
      "The AP desk that refuses to pay the wrong account. Bank details on file are an oath — break it, and the payment holds.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
