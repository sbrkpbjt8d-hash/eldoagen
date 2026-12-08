'use client';

import { useEffect, useState } from 'react';
import { setTheme, THEME_CHANGE_EVENT } from '../lib/theme';

export default function ThemeToggle({ compact = false }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };

    syncTheme();
    window.addEventListener(THEME_CHANGE_EVENT, syncTheme);

    return () => window.removeEventListener(THEME_CHANGE_EVENT, syncTheme);
  }, []);

  const toggleTheme = () => {
    const nextTheme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
    setTheme(nextTheme);
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
      aria-pressed={isDark}
      title={isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
      className={compact
        ? 'flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-xl text-amber-300 shadow-lg transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400'
        : 'inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400'}
    >
      <span aria-hidden="true">{isDark ? '☀' : '☾'}</span>
      {!compact && <span>{isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}</span>}
    </button>
  );
}
