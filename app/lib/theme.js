export const THEME_STORAGE_KEY = 'factory-erp-theme';
export const THEME_CHANGE_EVENT = 'factory-erp-theme-change';

export function setTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}
