import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import { SESSION_COOKIE_NAME, decodeSessionCookie } from "@/lib/server/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Order food that fits your diet, allergies, and budget",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const isLoggedIn = decodeSessionCookie(cookieStore.get(SESSION_COOKIE_NAME)?.value) !== null;

  return (
    <html lang="en">
      <body>
        <AppHeader isLoggedIn={isLoggedIn} />
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
