import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/app-shell";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "HomeVault — Home Inventory Manager",
  description: "Know where everything is, always. Self-hosted home storage & inventory management.",
  appleWebApp: {
    title: "HomeVault",
    statusBarStyle: "default",
    capable: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#6366f1" />
        {/* use-credentials: manifests are fetched without cookies by default, so an
            auth proxy (e.g. Cloudflare Access) would redirect to its login page. */}
        <link rel="manifest" href="/manifest.json" crossOrigin="use-credentials" />
        {/* Favicons — ordered largest-to-smallest so browsers pick the best fit */}
        <link rel="icon" type="image/png" href="/icon-512.png" sizes="512x512" />
        <link rel="icon" type="image/png" href="/icon-192.png" sizes="192x192" />
        <link rel="icon" type="image/png" href="/favicon-64x64.png" sizes="64x64" />
        <link rel="icon" type="image/png" href="/favicon-32x32.png" sizes="32x32" />
        {/* Apple — must be a dedicated square icon, no transparency */}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="HomeVault" />
      </head>
      <body className="font-sans antialiased bg-background text-foreground min-h-screen">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
