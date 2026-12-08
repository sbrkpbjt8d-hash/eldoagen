import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import Sidebar from "./componetns/Slide"; // عدلنا اسم المتغير لـ Sidebar وحافظنا على المسار بتاعك

import Providers from "./componetns/providers";
import { THEME_STORAGE_KEY } from "./lib/theme";
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "مصنع أعلاف الزعيم",
  description: "مصنع أعلاف الزعيم - أعلاف لمراحل التربية المختلفة",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex bg-gray-100 text-gray-900 dark:bg-slate-950 dark:text-slate-100">
        <Script id="theme-init" strategy="beforeInteractive">
          {`(() => {
            const savedTheme = window.localStorage.getItem('${THEME_STORAGE_KEY}');
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            const isDark = savedTheme === 'dark' || (savedTheme !== 'light' && prefersDark);
            document.documentElement.classList.toggle('dark', isDark);
            document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
          })();`}
        </Script>
        <Providers>
           {/* الشريط الجانبي الثابت على اليمين */}
        <Sidebar />
        
        {/* محتوى الصفحة الرئيسي */}
        <main className="flex-1 p-6 overflow-y-auto">
          {children}
        </main>
       
        </Providers>
       
      </body>
    </html>
  );
}