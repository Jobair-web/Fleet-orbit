import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fleet Orbit — Vehicle & Delivery Management",
  description:
    "Fleet Orbit: shipments, trips, capacity-safe vehicle assignment, live tracking, proof of delivery, maintenance and reports.",
};

const themeScript = `(function(){try{var t=localStorage.getItem('fo-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {children}
        <Toaster richColors position="top-right" closeButton />
      </body>
    </html>
  );
}
