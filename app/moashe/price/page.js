'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { pb } from '../../lib/pocketbase'; // تأكد من مطابقة مسار ملف الـ pocketbase عندك

// البيانات الافتراضية كاملة (الأسماء، التعبئة، الأسعار، التصنيف)
const initialFeedData = [
  { id: 'p1', name: 'سوبر بادي ۲۳ %', weight: '25 / 50 كجم', price: 24800, category: 'poultry' },
  { id: 'p2', name: 'سوبر نامي ۲۱,٥ %', weight: '25 / 50 كجم', price: 24700, category: 'poultry' },
  { id: 'p3', name: 'سوبر ناهي ۱۹ %', weight: '25 / 50 كجم', price: 24550, category: 'poultry' },
  { id: 'p4', name: 'سوبر بادي ۲۳ %', weight: '10 كجم', price: 25000, category: 'poultry' },
  { id: 'p5', name: 'بادي نامي ۲۱,٥ %', weight: '25 كجم', price: 23300, category: 'poultry' },
  { id: 'p6', name: 'بادي نامي ۲۱,٥ %', weight: '10 كجم', price: 23500, category: 'poultry' },
  { id: 'p7', name: 'النور ( تربية منزلية ) ۲۱ %', weight: '25 كجم', price: 21800, category: 'poultry' },
  { id: 'p8', name: 'النور ( تربية منزلية ) ۲۱ %', weight: '10 كجم', price: 22000, category: 'poultry' },
  { id: 'p9', name: 'حمام ۱۷ %', weight: '10 كجم', price: 20300, category: 'poultry' },
  { id: 'p10', name: 'بياض ۱4 %', weight: '10 كجم', price: 19000, category: 'poultry' },
  { id: 'p11', name: 'بياض ۱4 %', weight: '25 كجم', price: 18800, category: 'poultry' },

  { id: 'l1', name: 'الزعيم تسمين ۱٦ %', weight: '( 50ك / 5ك )', price: 17150, category: 'livestock' },
  { id: 'l2', name: 'الزعيم تسمين ۱۴ %', weight: '( 50ك / 5ك )', price: 16850, category: 'livestock' },
  { id: 'l3', name: 'بط فاخر ۱۱ %', weight: '( ك 20 )', price: 10250, category: 'livestock' },
  { id: 'l4', name: 'النور سوبر مصبع ۱۱ %', weight: '( 40ك / 5ك )', price: 9550, category: 'livestock' },
  { id: 'l5', name: 'الزعيم سوبر ۱۱ %', weight: '( 50ك / 5ك )', price: 9050, category: 'livestock' },
  { id: 'l6', name: 'النور محسن ۹ %', weight: '( 50ك / 5ك )', price: 8250, category: 'livestock' },
  { id: 'l7', name: 'النور عادي ۷ %', weight: '( 50ك / 5ك )', price: 8150, category: 'livestock' },
  { id: 'l8', name: 'الوطنية ٥ %', weight: '( 30ك / 5ك )', price: 7150, category: 'livestock' },
];

export default function EditableFeedPrices() {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkMode, setBulkMode] = useState('add');
  const [bulkValue, setBulkValue] = useState('');
  const [feedback, setFeedback] = useState({ text: '', type: '' });

  const showFeedback = (text, type = 'success') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback({ text: '', type: '' }), 4000);
  };

  // جلب البيانات من جدول feed_prices في PocketBase
  const { data: feedItems = [], isLoading } = useQuery({
    queryKey: ['feed_prices'],
    queryFn: async () => {
      try {
        const records = await pb.collection('feed_prices').getFullList({ sort: 'created' });
        // لو القاعدة لسه فاضية، نرجع البيانات الافتراضية مؤقتاً لحد ما تسجلهم في القاعدة
        return records.length > 0 ? records : initialFeedData;
      } catch (err) {
        console.warn('PocketBase fetch failed, using fallback data:', err);
        return initialFeedData;
      }
    },
  });

  // تقسيم الأصناف لدواجن ومواشي بناءً على حقل category
  const poultryData = feedItems.filter((item) => item.category === 'poultry');
  const livestockData = feedItems.filter((item) => item.category === 'livestock');

  // تحديث سعر صنف فردي وحفظه في القاعدة
  const updatePriceMutation = useMutation({
    mutationFn: async ({ id, price }) => {
      // لو الـ id افتراضي (يبدأ بـ p أو l)، مش هينفع نعدل في السيرفر إلا لو متسجل بقاعدة البيانات الحقيقية
      if (id.startsWith('p') || id.startsWith('l')) {
        return { id, price: Number(price) || 0 };
      }
      return await pb.collection('feed_prices').update(id, { price: Number(price) || 0 });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed_prices'] });
      showFeedback('تم حفظ السعر بنجاح.');
    },
    onError: (error) => showFeedback(`فشل الحفظ: ${error.message}`, 'error'),
  });

  // تنفيذ وحفظ التعديل المجمع
  const bulkUpdateMutation = useMutation({
    mutationFn: async () => {
      const val = parseFloat(bulkValue);
      if (isNaN(val) || selectedIds.length === 0) return;

      const promises = selectedIds.map((id) => {
        const item = feedItems.find((i) => i.id === id);
        if (!item || id.startsWith('p') || id.startsWith('l')) return null;

        let newPrice = item.price;
        if (bulkMode === 'add') newPrice = item.price + val;
        else if (bulkMode === 'sub') newPrice = Math.max(0, item.price - val);
        else if (bulkMode === 'percent') newPrice = Math.round(item.price * (1 + val / 100));
        else if (bulkMode === 'set') newPrice = val;

        return pb.collection('feed_prices').update(id, { price: newPrice });
      });

      await Promise.all(promises.filter(Boolean));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed_prices'] });
      setSelectedIds([]);
      setBulkValue('');
      showFeedback('تم تطبيق وحفظ التعديلات المجمعة بنجاح.');
    },
    onError: (error) => showFeedback(`فشل التعديل المجمع: ${error.message}`, 'error'),
  });

  const toggleSelectItem = (id) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const toggleSelectAll = () => {
    const allIds = feedItems.map((i) => i.id);
    if (selectedIds.length === allIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allIds);
    }
  };

  const formatPrice = (price) => (price ? price.toLocaleString('en-US') : '0');

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 font-bold text-amber-700 dark:bg-slate-950 dark:text-amber-300" dir="rtl">
        جاري تحميل الأسعار...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-2 sm:p-4 font-sans text-gray-900 dark:bg-slate-950 dark:text-slate-100" dir="rtl">
      <div className="relative mx-auto max-w-3xl border-2 border-gray-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        
        {feedback.text && (
          <div className={`mb-2 rounded p-2 text-center text-xs font-bold ${feedback.type === 'error' ? 'bg-red-50 text-red-700 dark:bg-slate-800 dark:text-red-200' : 'bg-green-50 text-green-700 dark:bg-slate-800 dark:text-green-200'}`}>
            {feedback.text}
          </div>
        )}

        <div className="flex justify-between items-center mb-2">
          {isEditing && (
            <button
              onClick={toggleSelectAll}
              className="rounded bg-gray-100 px-2 py-1 text-xs font-bold text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-amber-200 dark:hover:bg-slate-600"
            >
              {selectedIds.length === feedItems.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'} ({selectedIds.length})
            </button>
          )}
          <div className="text-left ml-auto">
            <button
              onClick={() => {
                setIsEditing(!isEditing);
                if (isEditing) setSelectedIds([]);
              }}
              className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                isEditing
                  ? 'bg-green-600 hover:bg-green-700 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              {isEditing ? '✓ إنهاء وحفظ' : '⚙️ تعديل الأسعار'}
            </button>
          </div>
        </div>

        {isEditing && selectedIds.length > 0 && (
          <div className="mb-3 rounded border border-amber-200 bg-amber-50 p-2.5 shadow-md dark:border-slate-700 dark:bg-slate-800">
            <div className="mb-2 text-xs font-bold text-amber-800 dark:text-amber-300">
              تعديل مجمع لـ ({selectedIds.length}) عناصر محددة:
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value)}
                className="rounded border border-gray-300 bg-white p-1.5 text-xs text-gray-900 focus:outline-none dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-100"
              >
                <option value="add">إضافة مبلغ ثابت (+)</option>
                <option value="sub">خصم مبلغ ثابت (-)</option>
                <option value="percent">تعديل بنسبة مئوية (%)</option>
                <option value="set">تعيين سعر موحد</option>
              </select>

              <input
                type="number"
                placeholder={bulkMode === 'percent' ? 'النسبة مثلاً 5 أو -5' : 'القيمة'}
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                className="w-28 rounded border border-gray-300 bg-white p-1.5 text-center text-xs text-amber-700 focus:outline-none dark:border-slate-600 dark:bg-slate-800/80 dark:text-amber-300"
              />

              <button
                onClick={() => bulkUpdateMutation.mutate()}
                disabled={bulkUpdateMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-xs font-bold transition-colors"
              >
                {bulkUpdateMutation.isPending ? 'جاري الحفظ...' : 'تطبيق على المحدّد'}
              </button>
            </div>
          </div>
        )}

        {/* البانر العلوي */}
        <div className="mb-2 flex items-center justify-between rounded-sm border border-amber-200 bg-gradient-to-b from-amber-50 to-white p-3 dark:border-slate-700 dark:from-slate-800 dark:to-slate-900">
          <div className="text-center flex-1">
            <span className="block text-lg font-black tracking-wider text-amber-700 drop-shadow dark:text-amber-300">
              الزعـيـم
            </span>
            <span className="text-xs font-bold text-gray-700 dark:text-slate-300 sm:text-sm">
              قائمة أصناف أعلاف الزعيم علماً بأن الأسعار الآتية بالقائمة أرض المصنع وليس وصال
            </span>
          </div>
        </div>

        {/* أعلاف الدواجن */}
        <div className="mb-0 flex items-center justify-between border border-amber-200 bg-amber-100 px-3 py-2 text-base font-bold text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:text-xl">
          <div className="flex items-center gap-2">
            <span className="text-xl">🐔</span>
            <span>اعلاف الدواجن</span>
          </div>
          <span className="text-xs font-black tracking-wide text-amber-700 dark:text-amber-300">أعلاف الزعيم</span>
        </div>
        
        <table className="mb-4 w-full border-collapse border border-gray-300 bg-white text-center dark:border-slate-700 dark:bg-slate-900">
          <thead>
            <tr className="bg-gray-100 text-xs font-bold text-gray-700 dark:bg-slate-800 dark:text-slate-200 sm:text-sm">
              {isEditing && <th className="w-[8%] border border-gray-300 px-1 py-2 dark:border-slate-700">تحديد</th>}
              <th className={`border border-gray-300 px-2 py-2 dark:border-slate-700 ${isEditing ? 'w-[25%]' : 'w-[30%]'}`}>سعر الطن</th>
              <th className="w-[35%] border border-gray-300 px-2 py-2 dark:border-slate-700">التعبئة</th>
              <th className="w-[35%] border border-gray-300 px-2 py-2 dark:border-slate-700">اسم الصنف</th>
            </tr>
          </thead>
          <tbody>
            {poultryData.map((item) => (
              <tr key={item.id} className={selectedIds.includes(item.id) ? 'bg-amber-50 dark:bg-slate-800/80' : 'hover:bg-gray-50 dark:hover:bg-slate-800'}>
                {isEditing && (
                  <td className="border border-gray-300 bg-gray-50 px-1 py-1.5 text-center dark:border-slate-700 dark:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelectItem(item.id)}
                      className="accent-amber-600 cursor-pointer w-4 h-4"
                    />
                  </td>
                )}
                <td className="border border-gray-300 bg-gray-50 px-2 py-1.5 text-sm font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:text-base">
                  {isEditing ? (
                    <input
                      type="number"
                      defaultValue={item.price}
                      onBlur={(e) => updatePriceMutation.mutate({ id: item.id, price: e.target.value })}
                      className="w-full rounded border border-gray-300 bg-white px-1 py-0.5 text-center text-amber-700 focus:outline-none dark:border-slate-600 dark:bg-slate-800/80 dark:text-amber-300"
                    />
                  ) : (
                    formatPrice(item.price)
                  )}
                </td>
                <td className="border border-gray-300 px-2 py-1.5 text-xs text-gray-600 dark:border-slate-700 dark:text-slate-300 sm:text-sm">
                  {item.weight}
                </td>
                <td className="border border-gray-300 px-2 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:text-slate-100 sm:text-sm">
                  {item.name}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* أعلاف المواشي */}
        <div className="mb-0 flex items-center justify-between border border-amber-200 bg-amber-100 px-3 py-2 text-base font-bold text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:text-xl">
          <div className="flex items-center gap-2">
            <span className="text-xl">🐂</span>
            <span>اعلاف المواشي</span>
          </div>
          <span className="text-xs font-black tracking-wide text-amber-700 dark:text-amber-300">أعلاف الزعيم</span>
        </div>
        
        <table className="mb-3 w-full border-collapse border border-gray-300 bg-white text-center dark:border-slate-700 dark:bg-slate-900">
          <thead>
            <tr className="bg-gray-100 text-xs font-bold text-gray-700 dark:bg-slate-800 dark:text-slate-200 sm:text-sm">
              {isEditing && <th className="w-[8%] border border-gray-300 px-1 py-2 dark:border-slate-700">تحديد</th>}
              <th className={`border border-gray-300 px-2 py-2 dark:border-slate-700 ${isEditing ? 'w-[25%]' : 'w-[30%]'}`}>سعر الطن</th>
              <th className="w-[35%] border border-gray-300 px-2 py-2 dark:border-slate-700">التعبئة</th>
              <th className="w-[35%] border border-gray-300 px-2 py-2 dark:border-slate-700">اسم الصنف</th>
            </tr>
          </thead>
          <tbody>
            {livestockData.map((item) => (
              <tr key={item.id} className={selectedIds.includes(item.id) ? 'bg-amber-50 dark:bg-slate-800/80' : 'hover:bg-gray-50 dark:hover:bg-slate-800'}>
                {isEditing && (
                  <td className="border border-gray-300 bg-gray-50 px-1 py-1.5 text-center dark:border-slate-700 dark:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelectItem(item.id)}
                      className="accent-amber-600 cursor-pointer w-4 h-4"
                    />
                  </td>
                )}
                <td className="border border-gray-300 bg-gray-50 px-2 py-1.5 text-sm font-bold text-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-red-300 sm:text-base">
                  {isEditing ? (
                    <input
                      type="number"
                      defaultValue={item.price}
                      onBlur={(e) => updatePriceMutation.mutate({ id: item.id, price: e.target.value })}
                      className="w-full rounded border border-gray-300 bg-white px-1 py-0.5 text-center text-amber-700 focus:outline-none dark:border-slate-600 dark:bg-slate-800/80 dark:text-amber-300"
                    />
                  ) : (
                    formatPrice(item.price)
                  )}
                </td>
                <td className="border border-gray-300 px-2 py-1.5 text-xs text-gray-600 dark:border-slate-700 dark:text-slate-300 sm:text-sm">
                  {item.weight}
                </td>
                <td className="border border-gray-300 px-2 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:text-slate-100 sm:text-sm">
                  {item.name}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* التذييل */}
        <div className="rounded-sm border border-amber-200 bg-gradient-to-b from-amber-50 to-white p-2 text-center text-xs font-bold text-gray-700 dark:border-slate-700 dark:from-slate-800 dark:to-slate-900 dark:text-slate-300 sm:text-sm">
          الاسعار مقيدة بوقت التنفيذ وليس الطلب ... ادارة المبيعات ت/ ٠١٠٢٤٧٣٣٣٦٨
        </div>

      </div>
    </div>
  );
}