import type { Metadata, Viewport } from "next";
import {
  SITE_DESCRIPTION,
  SITE_URL,
  SOCIAL_PREVIEW_IMAGE,
} from "@/lib/seo";
import "./globals.css";

export const viewport: Viewport = {
  colorScheme: "only light",
};

export const metadata: Metadata = {
  metadataBase: SITE_URL,
  title: {
    default: "Zosenshiyo — Co-op Island Escape Game",
    template: "%s | Zosenshiyo",
  },
  description: SITE_DESCRIPTION,
  applicationName: "Zosenshiyo",
  creator: "Demigod122111",
  publisher: "Demigod122111",
  category: "games",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "Zosenshiyo",
    title: "Zosenshiyo — Co-op Island Escape Game",
    description: SITE_DESCRIPTION,
    locale: "en_US",
    url: "/",
    images: [SOCIAL_PREVIEW_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Zosenshiyo — Co-op Island Escape Game",
    description: SITE_DESCRIPTION,
    images: [SOCIAL_PREVIEW_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body>{children}</body>
    </html>
  );
}
