import type { Metadata } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import { SESSION_COOKIE_NAME, decodeSessionCookie } from "@/lib/server/session";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Twiggy Genie — Food ordered your way",
  description: "Tell us what you're craving. We match your diet, allergies, and budget every time.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const isLoggedIn = decodeSessionCookie(cookieStore.get(SESSION_COOKIE_NAME)?.value) !== null;

  return (
    <html lang="en" className={`${bricolage.variable} ${figtree.variable}`}>
      <body>
        <AppHeader isLoggedIn={isLoggedIn} />
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
