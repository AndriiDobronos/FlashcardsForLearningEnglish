import type { Metadata } from "next";
import Link from "next/link";
import SiteNavigation from "@/components/site-navigation";
import "./globals.css";
export const metadata: Metadata = { title: "Wordly — English flashcards", description: "Інтервальне повторення англійських слів і фраз.", icons: { icon: "/icon.svg" } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uk"><body><header className="site-header"><Link href="/" className="brand">wordly<span>.</span></Link><SiteNavigation /></header><main className="page-shell">{children}</main></body></html>;
}



