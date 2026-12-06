import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { DataProvider } from "@/providers/DataProvider";
import { ThemeProvider } from "@/providers/ThemeProvider";
import "./globals.css";
import "./workspace.css";
import "./design-system.css";

const headingFont = localFont({
  src: [
    { path: "./fonts/PTSerif-Regular.ttf", weight: "400" },
    { path: "./fonts/PTSerif-Bold.ttf", weight: "700" },
  ],
  variable: "--font-heading",
  display: "swap",
});

const workspaceFont = localFont({
  src: "./fonts/Manrope.ttf",
  variable: "--font-workspace",
  display: "swap",
  weight: "200 800",
});

const themeInitScript = `(function(){try{
  var root=document.documentElement;
  root.dataset.shape=localStorage.getItem("sipi-interface-rounded")==="true"?"rounded":"sharp";
  root.dataset.panelTone=localStorage.getItem("sipi-interface-warm-panels")==="true"?"warm":"graphite";
  var t=localStorage.getItem("sipi-theme")||"system";
  var d=t==="system"?(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):t;
  root.dataset.theme=d;
  root.style.colorScheme=d;
}catch(e){document.documentElement.dataset.theme="light";}})();`;

export const metadata: Metadata = {
  title: { default: "Сипи — проекты и задачи", template: "%s · Сипи" },
  description: "Задачи, участники и материалы учебных проектов.",
  applicationName: "Сипи",
  appleWebApp: { capable: true, title: "Сипи", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#191917" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ru"
      className={`${workspaceFont.variable} ${headingFont.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>
          <DataProvider>{children}</DataProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
