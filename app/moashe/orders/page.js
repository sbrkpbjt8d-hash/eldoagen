'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { pb } from '../../lib/pocketbase';
import { archiveAndDeleteRecord } from '../../lib/deleted-records';
import { addQuantities, formatQuantity, roundQuantity } from '../../lib/quantity';
import toast, { Toaster } from 'react-hot-toast';
import { getServerNowTimestamp } from '../../lib/date-time';

const CAIRO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const CAIRO_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'Africa/Cairo',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const getCairoDateKey = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    CAIRO_DATE_FORMATTER.formatToParts(date).map(({ type, value: partValue }) => [type, partValue]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const formatProductionOrderDateTime = (value) => {
  if (!value) return 'غير متاح';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'غير متاح';
  return CAIRO_DATE_TIME_FORMATTER.format(date);
};

const getRecipeBagWeightKg = (recipe) => {
  if (!recipe.length) return null;
  const bagWeightKg = Number(recipe[0].bag_weight_kg);
  if (!Number.isFinite(bagWeightKg) || bagWeightKg <= 0) return null;
  return recipe.every((item) => Number(item.bag_weight_kg) === bagWeightKg) ? bagWeightKg : null;
};

export default function ProductionOrdersPage() {
  const queryClient = useQueryClient();
  const [selectedProduct, setSelectedProduct] = useState('');
  const [bagCount, setBagCount] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // حالة نافذة التأكيد الاحترافية (Modal) للحذف أو التنفيذ
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
  });

  // جلب البيانات باستخدام TanStack Query بشكل متوازي
  const {
    data: materials = [],
    isError: materialsLoadFailed,
  } = useQuery({
    queryKey: ['khamat_moashe'],
    queryFn: async () => {
      return await pb.collection('khamat_moashe').getFullList();
    },
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  const { data: allRecipes = [] } = useQuery({
    queryKey: ['products_recipes'],
    queryFn: async () => {
      return await pb.collection('products_recipes').getFullList({ sort: '-created' }).catch(() => []);
    },
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  const { data: productionOrders = [], isLoading: loadingOrders } = useQuery({
    queryKey: ['production_orders'],
    queryFn: async () => {
      return await pb.collection('production_orders').getFullList({ sort: '-created' }).catch(() => []);
    },
  });

  const { data: productsStock = [] } = useQuery({
    queryKey: ['products_stock'],
    queryFn: async () => {
      return await pb.collection('products_stock').getFullList().catch(() => []);
    },
  });

  const normalizeProductName = (value) => String(value ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // الحصول على اسم أو إيميل المستخدم الحالي لتسجيله في العمليات
  const getCurrentActorName = () => {
    return pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم';
  };

  // تنفيذ أمر التصنيع، خصم الخامات، وتحديث مخزن المنتجات النهائية (products_stock)
  const executeProductionMutation = useMutation({
    mutationFn: async ({ bagCount: requestedBagCount, bagWeightKg: requestedBagWeightKg, currentRecipe }) => {
      const normalizedBagCount = Number(requestedBagCount);
      const normalizedBagWeightKg = Number(requestedBagWeightKg);
      if (!Number.isSafeInteger(normalizedBagCount) || normalizedBagCount <= 0) {
        throw new Error('عدد الشكاير يجب أن يكون عددًا صحيحًا موجبًا.');
      }
      if (!Number.isFinite(normalizedBagWeightKg) || normalizedBagWeightKg <= 0 ||
        getRecipeBagWeightKg(currentRecipe) !== normalizedBagWeightKg) {
        throw new Error('وزن الشيكارة غير مسجل أو غير صالح أو غير موحّد في تركيبة المنتج.');
      }
      const totalProductionKg = normalizedBagCount * normalizedBagWeightKg;
      const normalizedQty = roundQuantity(totalProductionKg / 1000);
      if (!Number.isFinite(totalProductionKg) || !Number.isFinite(normalizedQty) || normalizedQty <= 0) {
        throw new Error('تعذر حساب كمية التصنيع من عدد الشكاير ووزنها.');
      }

      const costToAdd = currentRecipe.reduce((sum, item) => {
        const matId = item.raw_material_id || item.material_id;
        const matInfo = materials.find(m => m.id === matId);
        const matPrice = matInfo ? Number(matInfo.price || 0) : 0;
        const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
        const totalQtyNeeded = qtyPerUnit * normalizedQty;
        return sum + (matPrice * totalQtyNeeded);
      }, 0);

      for (const item of currentRecipe) {
        const matId = item.raw_material_id || item.material_id;
        const matInfo = materials.find(m => m.id === matId);
        const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
        const totalNeeded = qtyPerUnit * normalizedQty;
        const currentStock = Number(matInfo?.stock ?? matInfo?.quantity ?? 0);
        const newStock = currentStock - totalNeeded;

        await pb.collection('khamat_moashe').update(matId, {
          stock: newStock
        });

        if (matInfo && matId) {
          await pb.collection('material_adjustments').create({
            material_id: matId,
            material_name: matInfo.name,
            quantity: -totalNeeded,
            old_stock: currentStock,
            new_stock: newStock,
            reason: `استهلاك في أمر تصنيع: ${selectedProduct}`,
            production_order: selectedProduct,
            production_order_quantity: normalizedQty,
            source_type: 'production_order',
            actor_name: getCurrentActorName(),
            date: new Date().toISOString(),
          }).catch(() => {});
        }
      }

      const existingProductStock = productsStock.find(p => normalizeProductName(p.product_name || p.name) === normalizeProductName(selectedProduct));
      const finalProductStock = roundQuantity(addQuantities(existingProductStock?.stock || 0, normalizedQty));
      let productStockId = existingProductStock?.id || '';

      if (existingProductStock) {
        const updatedStock = finalProductStock;
        const updatedCost = Number(existingProductStock.total_cost || 0) + costToAdd;
        await pb.collection('products_stock').update(existingProductStock.id, {
          stock: updatedStock,
          total_cost: updatedCost,
          actor_name: getCurrentActorName(),
        });
      } else {
        const createdProductStock = await pb.collection('products_stock').create({
          product_name: selectedProduct,
          stock: normalizedQty,
          total_cost: costToAdd,
          actor_name: getCurrentActorName(),
        });
        productStockId = createdProductStock.id;
      }

      await pb.collection('product_stock_transactions').create({
        product_name: selectedProduct,
        quantity: normalizedQty,
        movement_type: 'production',
        title: 'أمر تصنيع',
        notes: `تم تصنيع ${normalizedBagCount} شيكارة × ${formatQuantity(normalizedBagWeightKg)} كجم`,
        actor_name: getCurrentActorName(),
        source_type: 'production_order',
        source_id: selectedProduct,
        product_stock_id: productStockId,
        movement_at: await getServerNowTimestamp(),
        balance_after: finalProductStock,
      });

      return await pb.collection('production_orders').create({
        product_name: selectedProduct,
        batch_quantity: normalizedQty,
        bag_count: normalizedBagCount,
        bag_weight_kg: normalizedBagWeightKg,
        total_cost: costToAdd,
        status: 'مكتمل',
        actor_name: getCurrentActorName()
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_orders'] });
      queryClient.invalidateQueries({ queryKey: ['khamat_moashe'] });
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      toast.success('تم تنفيذ أمر التصنيع وتحديث المخازن بنجاح! 🚀');
      setSelectedProduct('');
      setBagCount('');
      setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
    },
    onError: (error) => {
      console.error("خطأ أثناء تنفيذ التصنيع:", error);
      toast.error('حدث خطأ: ' + (error.message || 'فشل التنفيذ'));
      setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
    },
  });

  // حذف أمر التصنيع وإرجاع الخامات والمنتجات لحالتها السابقة
  const deleteProductionMutation = useMutation({
    mutationFn: async (order) => {
      const productName = order.product_name;
      const qtyProduced = roundQuantity(order.batch_quantity || 0);
      const orderCost = Number(order.total_cost || 0);

      const recipe = allRecipes.filter(r => normalizeProductName(r.product_name || r.name || r.product) === normalizeProductName(productName));
      for (const item of recipe) {
        const matId = item.raw_material_id || item.material_id;
        const matInfo = materials.find(m => m.id === matId);
        if (matInfo) {
          const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
          const totalToRestore = qtyPerUnit * qtyProduced;
          const currentStock = Number(matInfo.stock ?? matInfo.quantity ?? 0);
          const newStock = currentStock + totalToRestore;

          await pb.collection('khamat_moashe').update(matId, {
            stock: newStock
          });

          await pb.collection('material_adjustments').create({
            material_id: matId,
            material_name: matInfo.name,
            quantity: totalToRestore,
            old_stock: currentStock,
            new_stock: newStock,
            reason: `إلغاء أمر تصنيع: ${productName}`,
            production_order: productName,
            production_order_quantity: qtyProduced,
            source_type: 'production_order_cancelled',
            actor_name: getCurrentActorName(),
            date: new Date().toISOString(),
          }).catch(() => {});
        }
      }

      const freshProductsStock = await pb.collection('products_stock').getFullList();
      const matchingProductStocks = freshProductsStock.filter(p => (
        normalizeProductName(p.product_name || p.name) === normalizeProductName(productName)
      ));
      const totalCurrentStock = matchingProductStocks.reduce((sum, productStock) => addQuantities(sum, productStock.stock), 0);
      const totalCurrentCost = matchingProductStocks.reduce((sum, productStock) => sum + Number(productStock.total_cost || 0), 0);
      const updatedStock = Math.max(0, addQuantities(totalCurrentStock, -qtyProduced));
      const updatedCost = Math.max(0, totalCurrentCost - orderCost);

      if (matchingProductStocks.length > 0) {
        await pb.collection('products_stock').update(matchingProductStocks[0].id, {
          stock: updatedStock,
          total_cost: updatedCost,
        });
        for (const duplicateStock of matchingProductStocks.slice(1)) {
          await pb.collection('products_stock').update(duplicateStock.id, {
            stock: 0,
            total_cost: 0,
          });
        }
      }

      await archiveAndDeleteRecord('production_orders', order.id, productName, { allowNonAdmin: true });
      await pb.collection('product_stock_transactions').create({
        product_name: productName,
        quantity: -qtyProduced,
        movement_type: 'delete',
        title: 'حذف أمر تصنيع',
        notes: `تم حذف أمر التصنيع وإخراج كمية ${qtyProduced} من المخزن`,
        actor_name: getCurrentActorName(),
        source_type: 'production_order_delete',
        source_id: order.id,
        product_stock_id: matchingProductStocks[0]?.id || '',
        movement_at: await getServerNowTimestamp(),
        balance_after: updatedStock,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_orders'] });
      queryClient.invalidateQueries({ queryKey: ['khamat_moashe'] });
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      queryClient.invalidateQueries({ queryKey: ['invoices_logs_products_stock_history'] });
      toast.success('تم حذف أمر التصنيع وإرجاع الخامات بنجاح!');
      setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
    },
    onError: (error) => {
      console.error("خطأ أثناء الحذف:", error);
      toast.error('حدث خطأ أثناء الحذف: ' + (error.message || 'فشل الحذف'));
      setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
    }
  });

  const uniqueProductNames = Array.from(
    new Map(
      allRecipes
        .map(item => {
          const productNameValue = normalizeProductName(item.product_name || item.name || item.product);
          return [productNameValue, productNameValue];
        })
        .filter(([key]) => key)
    ).values()
  );

  const currentRecipe = allRecipes.filter(r => normalizeProductName(r.product_name || r.name || r.product) === normalizeProductName(selectedProduct));
  const bagWeightKg = getRecipeBagWeightKg(currentRecipe);
  const bagCountValue = Number(bagCount);
  const hasValidBagCount = bagCount !== '' && Number.isSafeInteger(bagCountValue) && bagCountValue > 0;
  const totalProductionKg = hasValidBagCount && bagWeightKg !== null
    ? bagCountValue * bagWeightKg
    : 0;
  const productionTons = Number.isFinite(totalProductionKg)
    ? roundQuantity(totalProductionKg / 1000)
    : 0;
  const hasValidProductionAmount = bagWeightKg !== null &&
    hasValidBagCount &&
    Number.isFinite(totalProductionKg) &&
    productionTons > 0;

  const hasMissingRecipeMaterials = currentRecipe.some((item) => {
    const matId = item.raw_material_id || item.material_id;
    return !materials.some((material) => material.id === matId);
  });

  const calculatedTotalCost = hasMissingRecipeMaterials || !hasValidProductionAmount ? null : currentRecipe.reduce((sum, item) => {
    const matId = item.raw_material_id || item.material_id;
    const matInfo = materials.find(m => m.id === matId);
    const matPrice = matInfo ? Number(matInfo.price || 0) : 0;
    const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
    const totalQtyNeeded = qtyPerUnit * productionTons;
    return sum + (matPrice * totalQtyNeeded);
  }, 0);

  const handleExecuteProduction = (e) => {
    e.preventDefault();

    if (!selectedProduct) {
      toast.error('اختر المنتج أولاً.');
      return;
    }

    if (currentRecipe.length === 0) {
      toast.error('هذا المنتج ليس له تركيبة مسجلة!');
      return;
    }

    const recipeBagWeightKg = getRecipeBagWeightKg(currentRecipe);
    if (recipeBagWeightKg === null) {
      toast.error('لا يمكن تنفيذ الأمر: وزن الشيكارة غير مسجل أو غير صالح أو غير موحّد في سطور تركيبة المنتج.');
      return;
    }

    const normalizedBagCount = Number(bagCount);
    if (bagCount === '' || !Number.isSafeInteger(normalizedBagCount) || normalizedBagCount <= 0) {
      toast.error('أدخل عدد الشكاير كعدد صحيح موجب بدون كسور.');
      return;
    }

    const totalKgToProduce = normalizedBagCount * recipeBagWeightKg;
    const qtyToProduce = roundQuantity(totalKgToProduce / 1000);
    if (!Number.isFinite(totalKgToProduce) || !Number.isFinite(qtyToProduce) || qtyToProduce <= 0) {
      toast.error('تعذر حساب كمية التصنيع من عدد الشكاير ووزنها.');
      return;
    }

    for (const item of currentRecipe) {
      const matId = item.raw_material_id || item.material_id;
      const matInfo = materials.find(m => m.id === matId);
      if (!matInfo) {
        toast.error(`الخامة ذات المعرّف "${matId || 'غير موجود'}" غير مسجلة في مخزن الخامات. راجع تركيبة المنتج.`);
        return;
      }
    }

    const hasShortage = currentRecipe.some((item) => {
      const matId = item.raw_material_id || item.material_id;
      const matInfo = materials.find(m => m.id === matId);
      const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
      const availableStock = Number(matInfo?.stock ?? matInfo?.quantity ?? 0);
      return availableStock < qtyPerUnit * qtyToProduce;
    });

    setConfirmModal({
      isOpen: true,
      title: 'تأكيد إصدار أمر التصنيع',
      message: `هل أنت متأكد من إنتاج ${normalizedBagCount} شيكارة × ${formatQuantity(recipeBagWeightKg)} كجم = ${formatQuantity(totalKgToProduce)} كجم (${formatQuantity(qtyToProduce)} طن) من المنتج "${selectedProduct}"؟ سيتم خصم الخامات وتحديث المخزن فوراً.${hasShortage ? ' قد يصبح رصيد بعض الخامات بالسالب، وستظل ربحية المنتج غير محتسبة حتى تسجيل فاتورة الشراء وتسوية العجز.' : ''}`,
      onConfirm: () => executeProductionMutation.mutate({
        bagCount: normalizedBagCount,
        bagWeightKg: recipeBagWeightKg,
        currentRecipe,
      })
    });
  };

  const handleDeleteOrder = (order) => {
    setConfirmModal({
      isOpen: true,
      title: 'تأكيد الحذف والإرجاع',
      message: `هل تريد حقاً حذف أمر التصنيع للمنتج "${order.product_name}"؟ سيتم إرجاع الخامات وخصم المنتجات من المخزن.`,
      onConfirm: () => deleteProductionMutation.mutate(order)
    });
  };

  const filteredOrders = productionOrders.filter(item => {
    const nameMatches = item.product_name?.toLowerCase().includes(searchTerm.toLowerCase());
    const createdDate = getCairoDateKey(item.created);
    const matchesStart = !startDate || createdDate >= startDate;
    const matchesEnd = !endDate || createdDate <= endDate;
    return nameMatches && matchesStart && matchesEnd;
  });

  // حساب إجمالي الكمية المصنعة بناءً على الأوامر المفلترة حالياً
  const totalProducedQty = filteredOrders.reduce((sum, order) => addQuantities(sum, order.batch_quantity), 0);
  
  // حساب يومية العمال (إجمالي الكمية المصنعة × 75)
  const workerDailyPay = totalProducedQty * 75;

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8 relative" dir="rtl">
      <Toaster position="top-center" reverseOrder={false} />
      {materialsLoadFailed && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
          تعذر تحميل سجل الخامات من PocketBase؛ لن يمكن التحقق من مكونات أوامر التصنيع. تحقق من اتصال قاعدة البيانات.
        </div>
      )}

      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-gray-100 space-y-4">
            <h3 className="text-lg font-black text-gray-800 flex items-center gap-2">
              ⚠️ {confirmModal.title}
            </h3>
            <p className="text-sm text-gray-600 leading-relaxed">
              {confirmModal.message}
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null })}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={executeProductionMutation.isPending || deleteProductionMutation.isPending}
                onClick={confirmModal.onConfirm}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition shadow-md disabled:opacity-50"
              >
                {executeProductionMutation.isPending || deleteProductionMutation.isPending ? 'جاري التنفيذ...' : 'تأكيد ومتابعة'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="border-b pb-4 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-black text-gray-800">🏭 أوامر التصنيع وحساب الخامات</h1>
          <p className="text-sm text-gray-500">إدارة أوامر التصنيع، الخصم، والإضافة للمخازن بطريقة احترافية</p>
        </div>
      </div>

      <div className="space-y-8">
        
        <div className="w-4/5 mx-auto bg-white p-6 shadow-xl rounded-2xl border border-gray-100 space-y-6">
          <h2 className="text-lg font-bold text-gray-800 border-b pb-2">⚙️ إصدار أمر تصنيع جديد</h2>

          <form onSubmit={handleExecuteProduction} className="space-y-4">
            <div>
              <label className="text-xs font-bold text-gray-600 block mb-1">اختر المنتج</label>
              <select 
                value={selectedProduct}
                onChange={(e) => {
                  setSelectedProduct(e.target.value);
                  setBagCount('');
                }}
                className="w-full border border-gray-300 p-2.5 rounded-xl text-black bg-gray-50 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                required
              >
                <option value="">-- اضغط لاختيار المنتج --</option>
                {uniqueProductNames.map((prod, idx) => (
                  <option key={idx} value={prod}>{prod}</option>
                ))}
              </select>
            </div>

            {selectedProduct && (
              <div>
                <label className="text-xs font-bold text-gray-600 block mb-1">وزن الشيكارة الخاص بالمنتج</label>
                {bagWeightKg !== null ? (
                  <input
                    type="text"
                    readOnly
                    value={`${formatQuantity(bagWeightKg)} كجم`}
                    className="w-full border border-gray-300 p-2.5 rounded-xl text-black bg-gray-100 text-sm"
                  />
                ) : (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-800">
                    لا يمكن تنفيذ الأمر: وزن الشيكارة غير مسجل أو غير صالح أو غير موحّد في سطور تركيبة المنتج. راجع وزن المنتج في صفحة المنتجات والتركيبات.
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-gray-600 block mb-1">عدد الشكاير</label>
              <input
                type="number"
                placeholder="مثال: 5"
                value={bagCount}
                onChange={(e) => setBagCount(e.target.value)}
                className="w-full border border-gray-300 p-2.5 rounded-xl text-black bg-gray-50 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                step="1"
                min="1"
                required
              />
              {bagCount !== '' && !hasValidBagCount && (
                <p className="mt-1 text-[11px] font-bold text-red-700">عدد الشكاير يجب أن يكون عددًا صحيحًا موجبًا بدون كسور.</p>
              )}
            </div>

            {selectedProduct && currentRecipe.length > 0 && (
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 space-y-3 dark:bg-slate-800/80 dark:border-slate-700">
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-2 text-xs font-bold text-blue-800">
                  {hasValidProductionAmount
                    ? `${formatQuantity(bagCountValue)} شيكارة × ${formatQuantity(bagWeightKg)} كجم = ${formatQuantity(totalProductionKg)} كجم = ${formatQuantity(productionTons)} طن`
                    : bagWeightKg === null
                      ? 'لا يمكن حساب كمية الإنتاج قبل تسجيل وزن شيكارة صحيح وموحّد.'
                      : 'أدخل عددًا صحيحًا موجبًا من الشكاير لعرض كمية الإنتاج واحتياج الخامات.'}
                </div>
                <div className="flex justify-between items-center text-xs border-b pb-2">
                  <span className="font-bold text-gray-700 dark:text-slate-400">إجمالي التكلفة المتوقعة:</span>
                  <span className="font-black text-emerald-600 dark:text-emerald-300 text-sm tabular-nums">
                    {calculatedTotalCost === null
                      ? hasMissingRecipeMaterials
                        ? 'غير متاح: توجد خامة غير مسجلة'
                        : bagWeightKg === null
                          ? 'غير متاح: وزن الشيكارة غير صالح'
                          : 'أدخل عددًا صحيحًا لحساب التكلفة'
                      : `${calculatedTotalCost.toLocaleString()} ج.م`}
                  </span>
                </div>

                {hasValidProductionAmount ? (
                  <>
                    <span className="text-xs font-bold text-gray-700 dark:text-slate-400 block">📦 تفاصيل الخامات التي سيتم خصمها:</span>
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {currentRecipe.map((item, idx) => {
                        const matId = item.raw_material_id || item.material_id;
                        const matInfo = materials.find(m => m.id === matId);
                        const qtyPerUnit = Number(item.quantity_needed || item.quantity || 0);
                        const totalNeeded = qtyPerUnit * productionTons;
                        const available = Number(matInfo?.stock ?? matInfo?.quantity ?? 0);
                        const shortage = Math.max(0, totalNeeded - available);

                        return (
                          <div key={idx} className="flex justify-between items-center text-xs bg-white p-2 rounded border dark:bg-slate-900 dark:border-slate-800">
                            <span className={`font-bold ${matInfo ? 'text-gray-800 dark:text-slate-100' : 'text-red-700 dark:text-red-300'}`}>
                              {matInfo?.name || `خامة غير مسجلة (معرّف: ${matId || 'غير موجود'})`}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className={`font-bold tabular-nums ${shortage === 0 ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                المطلوب: {formatQuantity(totalNeeded)}
                              </span>
                              <span className="text-gray-400 text-[10px] tabular-nums">(المخزن: {formatQuantity(available)})</span>
                              {shortage > 0 && (
                                <span className="font-bold text-amber-700 dark:text-amber-300 text-[10px] tabular-nums">(عجز: {formatQuantity(shortage)})</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </div>
            )}

            <button
              type="submit"
              disabled={executeProductionMutation.isPending}
              className="w-full p-3 rounded-xl font-bold transition text-sm shadow-lg bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {executeProductionMutation.isPending ? 'جاري التنفيذ...' : '🚀 تنفيذ أمر التصنيع وتحديث المخازن'}
            </button>
          </form>
        </div>

        <div className="w-4/5 mx-auto bg-white shadow-xl rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="p-4 bg-gray-50 border-b flex flex-col gap-3 md:flex-row md:justify-between md:items-center">
            <div className="flex items-center gap-4 flex-wrap">
              <h2 className="text-lg font-bold text-gray-800">📋 سجل أوامر التصنيع</h2>
              
              {/* بطاقة عرض إجمالي الكمية المصنعة */}
              <div className="bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl text-xs flex items-center gap-2 dark:bg-slate-800/80 dark:border-slate-700">
                <span className="text-emerald-700 dark:text-slate-400 font-bold">إجمالي الكمية:</span>
                <span className="font-black text-emerald-800 dark:text-emerald-300 text-sm tabular-nums">{totalProducedQty.toLocaleString()} طن</span>
              </div>

              {/* بطاقة عرض يومية العمال الجديدة */}
              <div className="bg-amber-50 border border-amber-200 px-3 py-1 rounded-xl text-xs flex items-center gap-2 dark:bg-slate-800/80 dark:border-slate-700">
                <span className="text-amber-700 dark:text-slate-400 font-bold">👷 يومية العمال:</span>
                <span className="font-black text-amber-800 dark:text-amber-300 text-sm tabular-nums">{Math.round(workerDailyPay).toLocaleString()} ج.م</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="border border-gray-300 px-2 py-1.5 rounded-xl text-xs text-black bg-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="border border-gray-300 px-2 py-1.5 rounded-xl text-xs text-black bg-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => { setStartDate(''); setEndDate(''); }}
                className="bg-gray-900 text-white px-3 py-1.5 rounded-xl text-[11px] font-bold"
              >
                كل الفترات
              </button>
              <input
                type="text"
                placeholder="🔍 بحث بالاسم..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="border border-gray-300 px-3 py-1.5 rounded-xl text-xs text-black bg-white outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="p-4 space-y-3 max-h-175 overflow-y-auto divide-y">
            {loadingOrders ? (
              <div className="p-12 text-center text-blue-600 text-sm font-bold">جاري تحميل أوامر التصنيع...</div>
            ) : filteredOrders.length === 0 ? (
              <div className="p-12 text-center text-gray-400 text-sm">لا توجد أوامر تصنيع مسجلة.</div>
            ) : (
              filteredOrders.map((order, index) => (
                <div key={order.id || index} className="pt-3 first:pt-0 flex justify-between items-center">
                  <div>
                    <h3 className="text-base font-black text-gray-900">{order.product_name}</h3>
                    <span className="text-xs text-gray-500">الحالة: <strong className="text-emerald-600">{order.status || 'مكتمل'}</strong></span>
                    <span className="block text-xs text-blue-700 mt-1">
                      📅 تاريخ ووقت الأمر: {formatProductionOrderDateTime(order.created)}
                    </span>
                    <span className="block text-[10px] text-gray-400 mt-1">بواسطة: {order.actor_name || 'غير معروف'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="bg-blue-50 border px-3 py-1.5 rounded-xl text-center">
                      <span className="text-[10px] text-blue-600 block">الكمية المصنعة</span>
                      <span className="font-bold text-blue-700 text-sm">{formatQuantity(order.batch_quantity || 0)} طن</span>
                      {Number.isSafeInteger(Number(order.bag_count)) &&
                        Number(order.bag_count) > 0 &&
                        Number.isFinite(Number(order.bag_weight_kg)) &&
                        Number(order.bag_weight_kg) > 0 && (
                          <span className="mt-1 block text-[10px] font-bold text-blue-600">
                            {Number(order.bag_count).toLocaleString('ar-EG')} شيكارة × {formatQuantity(order.bag_weight_kg)} كجم
                          </span>
                        )}
                    </div>
                    <div className="bg-amber-50 border px-3 py-1.5 rounded-xl text-center">
                      <span className="text-[10px] text-amber-700 block">التكلفة</span>
                      <span className="font-bold text-amber-800 text-sm">{Number(order.total_cost || 0).toLocaleString()} ج.م</span>
                    </div>
                    <button
                      onClick={() => handleDeleteOrder(order)}
                      disabled={deleteProductionMutation.isPending}
                      className="border p-2.5 rounded-xl transition text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 border-red-200"
                      title="حذف الأمر"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

      </div>
    </div>
  );
}