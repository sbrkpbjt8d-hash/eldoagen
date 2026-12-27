export async function getServerNowTimestamp() {
  const response = await fetch('/api/server-time', { cache: 'no-store' });
  if (!response.ok) throw new Error('تعذر الحصول على وقت الخادم لتسجيل الحركة.');

  const { timestamp } = await response.json();
  if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
    throw new Error('وقت الخادم المُستلم غير صالح.');
  }

  return timestamp;
}
