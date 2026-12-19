'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { pb } from '../../lib/pocketbase';
import { archiveAndDeleteRecord } from '../../lib/deleted-records';
import { moveManyToTrash } from '../../lib/moveToTrash';
import { addQuantities, formatQuantity, roundQuantity } from '../../lib/quantity';
import toast, { Toaster } from 'react-hot-toast';

const getConsistentBagWeightKg = (productRecipes) => {
  if (!productRecipes.length) return null;
  const bagWeightKg = Number(productRecipes[0].bag_weight_kg);
  if (!Number.isFinite(bagWeightKg) || bagWeightKg <= 0) return null;
  return productRecipes.every((recipe) => Number(recipe.bag_weight_kg) === bagWeightKg)
    ? bagWeightKg
    : null;
};

const getBagCountInfo = (stockTons, bagWeightKg) => {
  if (!Number.isFinite(bagWeightKg) || bagWeightKg <= 0) {
    return { status: 'missing_weight', bagCount: null, rawBagCount: null };
  }
  const rawBagCount = (Number(stockTons) * 1000) / bagWeightKg;
  if (!Number.isFinite(rawBagCount)) {
    return { status: 'invalid_stock', bagCount: null, rawBagCount: null };
  }
  const roundedBagCount = Math.round(rawBagCount);
  const isWholeBagCount = rawBagCount >= 0 && Math.abs(rawBagCount - roundedBagCount) <= 1e-9;
  return {
    status: isWholeBagCount ? 'valid' : 'non_integer',
    bagCount: isWholeBagCount ? roundedBagCount : null,
    rawBagCount,
  };
};

const getRecordedBagCount = (value) => {
  const bagCount = Number(value);
  return Number.isSafeInteger(bagCount) && bagCount > 0 ? bagCount : null;
};

const getValidBagWeightKg = (value) => {
  const bagWeightKg = Number(value);
  return Number.isFinite(bagWeightKg) && bagWeightKg > 0 ? bagWeightKg : null;
};

const getHistoryQuantityDisplay = (quantityTons, bagWeightKg, recordedBagCount = null, showSign = false) => {
  const numericTons = Number(quantityTons);
  const safeTons = Number.isFinite(numericTons) ? numericTons : 0;
  const tonLabel = showSign
    ? `${safeTons < 0 ? '-' : '+'} ${formatQuantity(Math.abs(safeTons))} طن`
    : `${formatQuantity(safeTons)} طن`;
  if (safeTons < 0 && !showSign) return { bagLabel: null, tonLabel };

  const sign = showSign ? (safeTons < 0 ? '-' : '+') : '';
  const savedBagCount = getRecordedBagCount(recordedBagCount);
  if (savedBagCount !== null) {
    return { bagLabel: `${sign}${savedBagCount.toLocaleString()} شكاير`, tonLabel };
  }

  const countInfo = getBagCountInfo(Math.abs(safeTons), getValidBagWeightKg(bagWeightKg));
  if (countInfo.status === 'missing_weight' || countInfo.status === 'invalid_stock') {
    return { bagLabel: null, tonLabel };
  }

  const bagCount = countInfo.status === 'valid' ? countInfo.bagCount : countInfo.rawBagCount;
  return {
    bagLabel: `${sign}${formatQuantity(bagCount)} شكاير${countInfo.status === 'non_integer' ? ' ⚠️' : ''}`,
    tonLabel,
  };
};

export default function ProductionStockPage() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [adjustmentModal, setAdjustmentModal] = useState({ isOpen: false, product: null });
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('');
  const [editStockModal, setEditStockModal] = useState({ isOpen: false, product: null });
  const [editStockQuantity, setEditStockQuantity] = useState('');
  const [deleteConfirmModal, setDeleteConfirmModal] = useState({ isOpen: false, title: '', message: '', onConfirm: null });
  const [historyModal, setHistoryModal] = useState({ isOpen: false, product: null });
  const [salesModal, setSalesModal] = useState({ isOpen: false, product: null });
  const [historyEditModal, setHistoryEditModal] = useState({ isOpen: false, item: null, product: null });
  const [historyEditQuantity, setHistoryEditQuantity] = useState('');
  const [historyStartDate, setHistoryStartDate] = useState('');
  const [historyEndDate, setHistoryEndDate] = useState('');
  const [salesSearchTerm, setSalesSearchTerm] = useState('');
  const [salesStartDate, setSalesStartDate] = useState('');
  const [salesEndDate, setSalesEndDate] = useState('');
  const [salesModalStartDate, setSalesModalStartDate] = useState('');
  const [salesModalEndDate, setSalesModalEndDate] = useState('');

  // جلب مخزن المنتجات الجاهزة مع تفعيل التحديث التلقائي عند الرجوع للصفحة
  const { data: productsStock = [], isLoading, refetch } = useQuery({
    queryKey: ['products_stock'],
    queryFn: async () => {
      return await pb.collection('products_stock').getFullList({ 
        sort: '-created', 
        requestKey: null 
      }).catch(() => []);
    },
    initialData: [],
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  const { data: materials = [] } = useQuery({
    queryKey: ['khamat_moashe'],
    queryFn: () => pb.collection('khamat_moashe').getFullList().catch(() => []),
  });

  const { data: recipes = [] } = useQuery({
    queryKey: ['products_recipes'],
    queryFn: () => pb.collection('products_recipes').getFullList().catch(() => []),
  });

  const { data: productionOrders = [] } = useQuery({
    queryKey: ['production_orders_products_stock'],
    queryFn: () => pb.collection('production_orders').getFullList().catch(() => []),
  });

  const { data: stockTransactions = [] } = useQuery({
    queryKey: ['product_stock_transactions'],
    queryFn: () => pb.collection('product_stock_transactions').getFullList().catch(() => []),
  });

  const { data: salesInvoices = [] } = useQuery({
    queryKey: ['sales_invoices_products_stock'],
    queryFn: () => pb.collection('sales_invoices').getFullList({ sort: '-created' }).catch(() => []),
  });

  // تجهيز وتنظيف البيانات المأخوذة من جدول الـ Stock (مع دعم حقول التكلفة)
  const normalizeProductName = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

  const getLedgerStockForProduct = (productName, productId) => {
    const targetName = normalizeProductName(productName);
    const ledgerStock = stockTransactions
      .filter((transaction) => {
        const nameMatches = normalizeProductName(transaction.product_name) === targetName;
        const idMatches = String(transaction.product_stock_id || '').trim() === String(productId || '').trim();
        const sourceMatches = String(transaction.source_id || '').trim() === String(productId || '').trim();
        const legacyMatch = !transaction.product_stock_id && nameMatches;
        return nameMatches || idMatches || sourceMatches || legacyMatch;
      })
      .reduce((sum, transaction) => addQuantities(sum, transaction.quantity), 0);

    return Number.isFinite(ledgerStock) ? ledgerStock : 0;
  };

  const inventoryList = productsStock.map(item => {
    const productName = item.product_name || item.name || 'منتج بدون اسم';
    const stockFromLedger = getLedgerStockForProduct(productName, item.id);
    const stock = roundQuantity(stockFromLedger !== 0 || stockTransactions.some((transaction) => {
      const sameName = normalizeProductName(transaction.product_name) === normalizeProductName(productName);
      const sameId = String(transaction.product_stock_id || '').trim() === String(item.id || '').trim();
      return sameName || sameId;
    }) ? stockFromLedger : Number(item.stock ?? productionOrders
      .filter(order => (order.product_name || order.name) === productName)
      .reduce((sum, order) => addQuantities(sum, order.batch_quantity || order.quantity), 0)));
    const productRecipes = recipes.filter(recipe => (recipe.product_name || recipe.name) === productName);
    const bagWeightKg = getConsistentBagWeightKg(productRecipes);
    const bagCountInfo = getBagCountInfo(stock, bagWeightKg);
    const recipeUnitCost = productRecipes.reduce((sum, recipe) => {
      const materialId = recipe.raw_material_id || recipe.material_id;
      const material = materials.find(record => record.id === materialId);
      const quantity = Number(recipe.quantity_needed || recipe.quantity || 0);
      return sum + Number(material?.price || 0) * quantity;
    }, 0) + Number(productRecipes[0]?.other_cost || 0);
    const hasStoredTotalCost = item.total_cost !== undefined && item.total_cost !== null;
    const totalCost = hasStoredTotalCost ? Number(item.total_cost) : recipeUnitCost * stock;

    return {
      id: item.id,
      product_name: productName,
      stock,
      bagWeightKg,
      bagCountInfo,
      unit_cost: stock > 0 ? totalCost / stock : recipeUnitCost,
      total_cost: totalCost,
    };
  });

  // تصفية المنتجات بناءً على البحث بالاسم
  const filteredOrders = inventoryList.filter(item =>
    String(item.product_name || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const salesSummary = inventoryList
    .map((product) => {
      const normalizeName = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const productName = normalizeName(product.product_name);
      const productSales = salesInvoices.flatMap((invoice) => {
        const invoiceDate = String(invoice.created || '').slice(0, 10);
        if (salesStartDate && invoiceDate < salesStartDate) return [];
        if (salesEndDate && invoiceDate > salesEndDate) return [];

        return (Array.isArray(invoice.items) ? invoice.items : [])
          .filter((item) => normalizeName(item.name || item.product_name) === productName)
          .map((item) => ({
            quantity: roundQuantity(item.qty || 0),
            bagCount: getRecordedBagCount(item.bag_count),
            total: Number(item.price || 0) * Number(item.qty || 0),
          }));
      });

      const recordedBagCount = productSales.reduce((sum, sale) => sum + (sale.bagCount || 0), 0);
      const salesWithoutBagCount = productSales.filter((sale) => sale.bagCount == null).length;
      return {
        ...product,
        salesCount: productSales.length,
        soldQuantity: productSales.reduce((sum, sale) => addQuantities(sum, sale.quantity), 0),
        salesTotal: productSales.reduce((sum, sale) => sum + sale.total, 0),
        recordedBagCount,
        salesWithoutBagCount,
      };
    })
    .filter((product) => String(product.product_name || '').toLowerCase().includes(salesSearchTerm.toLowerCase().trim()));

  const salesSummaryQuantity = salesSummary.reduce((sum, product) => addQuantities(sum, product.soldQuantity), 0);
  const salesSummaryTotal = salesSummary.reduce((sum, product) => sum + product.salesTotal, 0);
  const salesSummaryRecordedBagCount = salesSummary.reduce((sum, product) => sum + product.recordedBagCount, 0);
  const salesSummaryWithoutBagCount = salesSummary.reduce((sum, product) => sum + product.salesWithoutBagCount, 0);

  const getMovementTimestamp = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  };

  const formatMovementDate = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(date);
  };

  const getStockMovementCustomer = (transaction, product) => {
    if (transaction.customer_name || transaction.client_name) {
      return transaction.customer_name || transaction.client_name;
    }

    const linkedInvoice = salesInvoices.find((invoice) => invoice.id === transaction.source_id);
    if (linkedInvoice?.customer_name) return linkedInvoice.customer_name;

    if (transaction.movement_type !== 'sale' && !String(transaction.title || '').includes('فاتورة بيع')) {
      return '';
    }

    const normalizeName = (value) => String(value || '').replace(/\s+/g, '').trim().toLowerCase();
    const productName = normalizeName(product.product_name);
    const movementTimestamp = getMovementTimestamp(transaction.movement_at || transaction.created);
    const movementDay = String(transaction.movement_at || transaction.created || '').slice(0, 10);
    const movementQuantity = Math.abs(Number(transaction.quantity || 0));
    const matchingInvoices = salesInvoices.filter((invoice) => (
      String(invoice.created || invoice.date || '').slice(0, 10) === movementDay &&
      (Array.isArray(invoice.items) ? invoice.items : []).some((item) => (
        normalizeName(item.name || item.product_name) === productName &&
        Number(item.qty || 0) === movementQuantity
      ))
    ));

    matchingInvoices.sort((first, second) => (
      Math.abs(getMovementTimestamp(first.created || first.date) - movementTimestamp) -
      Math.abs(getMovementTimestamp(second.created || second.date) - movementTimestamp)
    ));

    return matchingInvoices[0]?.customer_name || '';
  };

  const getProductLedgerRows = (product) => {
    const normalizeName = (value) => String(value || '').replace(/\s+/g, '').trim().toLowerCase();
    const productKey = normalizeName(product.product_name);

    const relevantTransactions = stockTransactions.filter((transaction) => {
      const transactionProductName = normalizeName(transaction.product_name || transaction.source_id || '');
      const sameProductName = transactionProductName === productKey;
      const sameStockId = transaction.product_stock_id === product.id;
      const sameSourceId = String(transaction.source_id || '').trim() === String(product.id || '').trim();
      const productionMatch = transaction.source_type === 'production_order' && normalizeName(transaction.source_id || '') === productKey;
      const legacyMatch = !transaction.product_stock_id && new Date(transaction.created || 0) >= new Date(product.created || 0);
      return sameProductName || sameStockId || sameSourceId || productionMatch || legacyMatch;
    });

    return relevantTransactions
      .map((transaction) => ({
        id: transaction.id,
        date: transaction.movement_at || transaction.updated || transaction.created,
        type: Number(transaction.quantity || 0) >= 0 ? 'إضافة' : 'سحب',
        title: transaction.title || 'حركة مخزن منتجات',
        quantity: roundQuantity(transaction.quantity || 0),
        bagCount: getRecordedBagCount(transaction.bag_count),
        bagWeightKg: getValidBagWeightKg(transaction.bag_weight_kg),
        customerName: getStockMovementCustomer(transaction, product),
        actor: transaction.actor_name || 'غير معروف',
        notes: transaction.notes || '-',
        editable: ['adjustment', 'stock_edit'].includes(transaction.movement_type),
        sourceId: transaction.id,
      }))
      .sort((first, second) => {
        const timeDifference = getMovementTimestamp(first.date) - getMovementTimestamp(second.date);
        return timeDifference || String(first.id).localeCompare(String(second.id));
      })
      .reduce((rows, item, index, allItems) => {
        const previousBalance = index === 0 ? 0 : rows[index - 1]?.balance ?? 0;
        rows.push({
          ...item,
          balance: addQuantities(previousBalance, item.quantity),
        });
        return rows;
      }, []);
  };

  const getProductHistory = (product) => {
    const allRows = getProductLedgerRows(product);
    return allRows.filter((item) => {
      const itemDate = String(item.date || '').slice(0, 10);
      return (!historyStartDate || itemDate >= historyStartDate) && (!historyEndDate || itemDate <= historyEndDate);
    });
  };

  const getProductHistorySummary = (product) => {
    const allRows = getProductLedgerRows(product);
    const startDateMs = historyStartDate ? new Date(`${historyStartDate}T00:00:00`).getTime() : null;
    const endDateMs = historyEndDate ? new Date(`${historyEndDate}T23:59:59`).getTime() : null;

    const filteredRows = allRows.filter((item) => {
      const itemTime = getMovementTimestamp(item.date);
      return (!startDateMs || itemTime >= startDateMs) && (!endDateMs || itemTime <= endDateMs);
    });

    const openingRows = allRows.filter((item) => {
      const itemTime = getMovementTimestamp(item.date);
      return startDateMs ? itemTime < startDateMs : false;
    });

    const openingBalance = openingRows.length ? openingRows[openingRows.length - 1].balance : 0;
    const additions = filteredRows.reduce((sum, item) => addQuantities(sum, Number(item.quantity || 0) > 0 ? item.quantity : 0), 0);
    const withdrawals = filteredRows.reduce((sum, item) => addQuantities(sum, Number(item.quantity || 0) < 0 ? Math.abs(item.quantity) : 0), 0);
    const currentBalance = (!historyStartDate && !historyEndDate)
      ? (allRows.length ? allRows[allRows.length - 1].balance : 0)
      : addQuantities(addQuantities(openingBalance, additions), -withdrawals);

    return {
      openingBalance,
      additions,
      withdrawals,
      currentBalance,
    };
  };

  const getProductSales = (product) => {
    const normalizeName = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const productName = normalizeName(product.product_name);

    return salesInvoices
      .filter((invoice) => {
        const invoiceDate = String(invoice.created || '').slice(0, 10);
        return (!salesModalStartDate || invoiceDate >= salesModalStartDate)
          && (!salesModalEndDate || invoiceDate <= salesModalEndDate);
      })
      .flatMap((invoice) => (Array.isArray(invoice.items) ? invoice.items : [])
        .filter((item) => normalizeName(item.name || item.product_name) === productName)
        .map((item, index) => ({
          id: `${invoice.id}-${index}`,
          invoiceNumber: invoice.invoice_number || invoice.id.slice(-6),
          customer: invoice.customer_name || 'عميل فوري',
          quantity: Number(item.qty || 0),
          bagCount: getRecordedBagCount(item.bag_count),
          bagWeightKg: getValidBagWeightKg(item.bag_weight_kg),
          unitPrice: Number(item.price || 0),
          total: Number(item.price || 0) * Number(item.qty || 0),
          date: invoice.created,
          paymentType: invoice.payment_type === 'credit' ? 'آجل' : 'كاش',
        })))
      .sort((first, second) => new Date(second.date || 0) - new Date(first.date || 0));
  };

  const adjustmentMutation = useMutation({
    mutationFn: async () => {
      const product = adjustmentModal.product;
      if (!product) throw new Error('اختر المنتج أولاً');
      const bagWeightKg = getValidBagWeightKg(product.bagWeightKg);
      let quantity;
      if (bagWeightKg !== null) {
        const bagCount = Number(adjustmentQuantity);
        if (adjustmentQuantity === '' || !Number.isSafeInteger(bagCount) || bagCount === 0) {
          throw new Error('أدخل عدد شكاير صحيحًا غير صفري؛ استخدم السالب للخصم والموجب للإضافة.');
        }
        quantity = roundQuantity((bagCount * bagWeightKg) / 1000);
        if (quantity === 0) throw new Error('وزن الشكاير أقل من دقة المخزون الحالية (0.001 طن).');
      } else {
        quantity = roundQuantity(adjustmentQuantity);
        if (!Number.isFinite(quantity) || quantity === 0) throw new Error('أدخل كمية تسوية صحيحة لا تقل عن 0.001 طن');
      }

      const newStock = addQuantities(product.stock, quantity);
      if (newStock < 0) throw new Error('لا يمكن أن تكون كمية المخزون أقل من صفر');

      const updatedProduct = await pb.collection('products_stock').update(product.id, {
        stock: newStock,
        total_cost: product.unit_cost * newStock,
        actor_name: pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم',
      });
      await pb.collection('product_stock_transactions').create({
        product_name: product.product_name,
        quantity,
        movement_type: 'adjustment',
        title: 'تسوية مخزن المنتجات',
        notes: `تسوية كمية المخزن: ${quantity > 0 ? '+' : ''}${quantity}`,
        actor_name: pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم',
        source_type: 'stock_adjustment',
        source_id: product.id,
        product_stock_id: product.id,
        movement_at: new Date().toISOString(),
        balance_after: newStock,
      });
      return updatedProduct;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      setAdjustmentModal({ isOpen: false, product: null });
      setAdjustmentQuantity('');
      toast.success('تم تنفيذ تسوية مخزن المنتجات بنجاح!');
    },
    onError: (error) => toast.error(error.message || 'فشل تنفيذ التسوية'),
  });

  const editStockMutation = useMutation({
    mutationFn: async () => {
      const product = editStockModal.product;
      if (!product) throw new Error('اختر المنتج أولاً');
      const bagWeightKg = getValidBagWeightKg(product.bagWeightKg);
      let nextStock;
      if (bagWeightKg !== null) {
        const bagCount = Number(editStockQuantity);
        if (editStockQuantity === '' || !Number.isSafeInteger(bagCount) || bagCount < 0) {
          throw new Error('أدخل عدد شكاير صحيحًا يساوي صفرًا أو أكثر.');
        }
        nextStock = roundQuantity((bagCount * bagWeightKg) / 1000);
        if (bagCount > 0 && nextStock === 0) throw new Error('وزن الشكاير أقل من دقة المخزون الحالية (0.001 طن).');
      } else {
        nextStock = roundQuantity(editStockQuantity);
      }
      if (!product || !Number.isFinite(nextStock) || nextStock < 0) {
        throw new Error('أدخل كمية صحيحة لا تقل عن صفر');
      }

      const previousStock = roundQuantity(product.stock || 0);
      const updatedProduct = await pb.collection('products_stock').update(product.id, {
        stock: nextStock,
        total_cost: product.unit_cost * nextStock,
        actor_name: pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم',
      });
      await pb.collection('product_stock_transactions').create({
        product_name: product.product_name,
        quantity: addQuantities(nextStock, -previousStock),
        movement_type: 'stock_edit',
        title: 'تعديل الكمية الحالية',
        notes: `تم تعديل الكمية من ${previousStock} إلى ${nextStock}`,
        actor_name: pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم',
        source_type: 'stock_edit',
        source_id: product.id,
        product_stock_id: product.id,
        movement_at: new Date().toISOString(),
        balance_after: nextStock,
      });
      return updatedProduct;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      setEditStockModal({ isOpen: false, product: null });
      setEditStockQuantity('');
      toast.success('تم تعديل كمية المنتج الحالية بنجاح!');
    },
    onError: (error) => toast.error(error.message || 'فشل تعديل كمية المنتج'),
  });

  const deleteProductMutation = useMutation({
    mutationFn: async (product) => {
      await pb.collection('product_stock_transactions').create({
        product_name: product.product_name,
        quantity: -roundQuantity(product.stock || 0),
        movement_type: 'delete',
        title: 'حذف المنتج من المخزن',
        notes: `تم حذف المنتج وإخراج رصيد ${product.stock || 0} من المخزن`,
        actor_name: pb.authStore.model?.name || pb.authStore.model?.email || 'مستخدم',
        source_type: 'product_delete',
        source_id: product.id,
        product_stock_id: product.id,
        movement_at: new Date().toISOString(),
        balance_after: 0,
      });
      const deleted = await archiveAndDeleteRecord('products_stock', product.id, product.product_name, { allowNonAdmin: true });
      queryClient.setQueryData(['products_stock'], (records = []) => records.filter((record) => record.id !== product.id));
      return deleted;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      setHistoryModal({ isOpen: false, product: null });
      toast.success('تم حذف المنتج من مخزن المنتجات!');
    },
    onError: (error) => toast.error(error?.data?.message || error.message || 'فشل حذف المنتج'),
  });

  const editHistoryMutation = useMutation({
    mutationFn: async () => {
      const item = historyEditModal.item;
      const product = historyEditModal.product;
      const nextQuantity = roundQuantity(historyEditQuantity);
      if (!item || !product || !Number.isFinite(nextQuantity) || nextQuantity === 0) {
        throw new Error('أدخل كمية صحيحة غير صفرية');
      }

      const transaction = await pb.collection('product_stock_transactions').getOne(item.sourceId);
      const delta = addQuantities(nextQuantity, -Number(transaction.quantity || 0));
      const nextStock = addQuantities(product.stock || 0, delta);
      if (nextStock < 0) throw new Error('لا يمكن أن تصبح كمية المخزن أقل من صفر');

      await pb.collection('products_stock').update(product.id, {
        stock: nextStock,
        total_cost: product.unit_cost * nextStock,
      });
      await pb.collection('product_stock_transactions').update(item.sourceId, {
        quantity: nextQuantity,
        notes: `تم تعديل حركة المخزن إلى كمية ${nextQuantity > 0 ? '+' : ''}${nextQuantity}`,
        balance_after: addQuantities(transaction.balance_after || 0, delta),
      });

      const normalizeName = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const relatedTransactions = (await pb.collection('product_stock_transactions').getFullList())
        .filter((record) => record.product_stock_id === product.id || (
          !record.product_stock_id && normalizeName(record.product_name) === normalizeName(product.product_name)
        ))
        .sort((first, second) => {
          const firstDate = new Date(first.movement_at || first.updated || first.created || 0).getTime();
          const secondDate = new Date(second.movement_at || second.updated || second.created || 0).getTime();
          return firstDate - secondDate || String(first.id).localeCompare(String(second.id));
        });
      let targetFound = false;
      for (const record of relatedTransactions) {
        if (record.id === item.sourceId) {
          targetFound = true;
          continue;
        }
        if (targetFound) {
          await pb.collection('product_stock_transactions').update(record.id, {
            balance_after: addQuantities(record.balance_after || 0, delta),
          });
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      setHistoryEditModal({ isOpen: false, item: null, product: null });
      setHistoryEditQuantity('');
      toast.success('تم تعديل كمية حركة المخزن بنجاح!');
    },
    onError: (error) => toast.error(error.message || 'فشل تعديل حركة المخزن'),
  });

  const deleteHistoryMutation = useMutation({
    mutationFn: async (item) => {
      const product = historyModal.product;
      if (!product) throw new Error('لم يتم اختيار منتج');
      const nextStock = addQuantities(product.stock || 0, -Number(item.quantity || 0));
      if (nextStock < 0) throw new Error('لا يمكن أن تصبح كمية المخزن أقل من صفر');

      await pb.collection('products_stock').update(product.id, {
        stock: nextStock,
        total_cost: product.unit_cost * nextStock,
      });
      await archiveAndDeleteRecord('product_stock_transactions', item.sourceId, item.title || 'حركة مخزون', { allowNonAdmin: true });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      toast.success('تم حذف حركة المخزن وتحديث الكمية!');
    },
    onError: (error) => toast.error(error.message || 'فشل حذف حركة المخزن'),
  });

  const deleteAllHistoryMutation = useMutation({
    mutationFn: async ({ bulkConfirmed = false } = {}) => {
      const product = historyModal.product;
      if (!product) throw new Error('لم يتم اختيار منتج');

      const historyItems = stockTransactions.filter((transaction) => (
        transaction.product_stock_id === product.id || (
          !transaction.product_stock_id
          && String(transaction.product_name || '').trim() === String(product.product_name || '').trim()
          && new Date(transaction.created || 0) >= new Date(product.created || 0)
        )
      ));

      await moveManyToTrash(
        pb,
        'product_stock_transactions',
        historyItems.map((transaction) => transaction.id),
        {
          displayName: 'حركة مخزون',
          deleteReason: 'حذف يدوي لجميع حركات المنتج',
          source: 'manual_user_bulk_confirm',
          bulkConfirmed,
        },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      setHistoryModal({ isOpen: false, product: null });
      toast.success('تم حذف سجل حركات المنتج بالكامل.');
    },
    onError: (error) => toast.error(error.message || 'فشل حذف سجل المنتج'),
  });

  function handleAdjustmentSubmit(event) {
    event.preventDefault();
    adjustmentMutation.mutate();
  }

  // حساب الإجماليات للمنتجات المصفاة
  const totalQuantity = filteredOrders.reduce((sum, item) => addQuantities(sum, item.stock), 0);
  const totalCostSum = filteredOrders.reduce((sum, item) => sum + item.total_cost, 0);
  const totalBagCount = filteredOrders.reduce((sum, item) => (
    sum + (item.bagCountInfo.status === 'valid' ? item.bagCountInfo.bagCount : 0)
  ), 0);
  const productsWithoutBagCount = filteredOrders.filter((item) => item.bagCountInfo.status !== 'valid').length;
  const historySummary = historyModal.product ? getProductHistorySummary(historyModal.product) : null;
  const historyOpeningDisplay = historySummary
    ? getHistoryQuantityDisplay(historySummary.openingBalance, historyModal.product.bagWeightKg)
    : null;
  const historyAdditionsDisplay = historySummary
    ? getHistoryQuantityDisplay(historySummary.additions, historyModal.product.bagWeightKg)
    : null;
  const historyWithdrawalsDisplay = historySummary
    ? getHistoryQuantityDisplay(historySummary.withdrawals, historyModal.product.bagWeightKg)
    : null;
  const historyCurrentDisplay = historySummary
    ? getHistoryQuantityDisplay(historySummary.currentBalance, historyModal.product.bagWeightKg)
    : null;
  const adjustmentUsesBags = getValidBagWeightKg(adjustmentModal.product?.bagWeightKg) !== null;
  const adjustmentCurrentDisplay = adjustmentModal.product
    ? getHistoryQuantityDisplay(adjustmentModal.product.stock, adjustmentModal.product.bagWeightKg)
    : null;
  const adjustmentBagCount = Number(adjustmentQuantity);
  const adjustmentBagCountValid = adjustmentQuantity !== '' &&
    Number.isSafeInteger(adjustmentBagCount) &&
    adjustmentBagCount !== 0;
  const editStockUsesBags = getValidBagWeightKg(editStockModal.product?.bagWeightKg) !== null;
  const editStockCurrentDisplay = editStockModal.product
    ? getHistoryQuantityDisplay(editStockModal.product.stock, editStockModal.product.bagWeightKg)
    : null;
  const editStockBagCount = Number(editStockQuantity);
  const editStockBagCountValid = editStockQuantity !== '' &&
    Number.isSafeInteger(editStockBagCount) &&
    editStockBagCount >= 0;

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-8" dir="rtl">
      <Toaster position="top-center" reverseOrder={false} />

      {adjustmentModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form onSubmit={handleAdjustmentSubmit} className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-lg font-black text-gray-800">⚖️ تسوية كمية المخزن</h2>
              <button type="button" onClick={() => setAdjustmentModal({ isOpen: false, product: null })} className="text-gray-400 hover:text-gray-700 text-xl">✕</button>
            </div>
            <select
              required
              value={adjustmentModal.product?.id || ''}
              onChange={(event) => {
                setAdjustmentModal({
                  ...adjustmentModal,
                  product: inventoryList.find((item) => item.id === event.target.value) || null,
                });
                setAdjustmentQuantity('');
              }}
              className="w-full border border-gray-200 p-3 rounded-xl text-sm bg-white text-black"
            >
              <option value="">-- اختر المنتج --</option>
              {inventoryList.map((item) => (
                <option key={item.id} value={item.id}>{item.product_name} (الرصيد: {formatQuantity(item.stock)})</option>
              ))}
            </select>
            <p className="text-sm font-bold text-gray-700">{adjustmentModal.product?.product_name}</p>
            {adjustmentModal.product && adjustmentCurrentDisplay && (
              <p className="text-xs text-gray-500">
                الرصيد الحالي:{' '}
                {adjustmentCurrentDisplay.bagLabel
                  ? `${adjustmentCurrentDisplay.bagLabel} (${adjustmentCurrentDisplay.tonLabel})`
                  : adjustmentCurrentDisplay.tonLabel}
              </p>
            )}
            {adjustmentUsesBags && (
              <p className="text-xs font-bold text-gray-600">
                وزن الشيكارة: {formatQuantity(adjustmentModal.product.bagWeightKg)} كجم
              </p>
            )}
            {adjustmentModal.product && (
              <label className="block text-xs font-bold text-gray-700">
                {adjustmentUsesBags ? 'عدد الشكاير (+ للإضافة، - للخصم)' : 'كمية التسوية بالطن (+ / -)'}
                <input
                  required
                  type="number"
                  step={adjustmentUsesBags ? '1' : '0.001'}
                  value={adjustmentQuantity}
                  onChange={(event) => setAdjustmentQuantity(event.target.value)}
                  placeholder={adjustmentUsesBags ? 'عدد صحيح موجب أو سالب' : 'كمية التسوية بالطن'}
                  className="mt-1 w-full border border-amber-200 p-3 rounded-xl text-sm bg-white text-black"
                />
              </label>
            )}
            {adjustmentModal.product && adjustmentUsesBags && adjustmentBagCountValid && (
              <p className="text-[11px] font-bold text-emerald-700">
                {adjustmentBagCount} × {formatQuantity(adjustmentModal.product.bagWeightKg)} كجم ={' '}
                {formatQuantity(adjustmentBagCount * adjustmentModal.product.bagWeightKg)} كجم ={' '}
                {formatQuantity(roundQuantity((adjustmentBagCount * adjustmentModal.product.bagWeightKg) / 1000))} طن
              </p>
            )}
            {adjustmentModal.product && !adjustmentUsesBags && (
              <p className="text-[11px] font-bold text-amber-700">وزن الشيكارة غير مسجل أو غير موحّد؛ أدخل التسوية بالطن.</p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setAdjustmentModal({ isOpen: false, product: null })} className="flex-1 bg-gray-100 text-gray-700 p-3 rounded-xl text-sm font-bold">إلغاء</button>
              <button type="submit" disabled={adjustmentMutation.isPending} className="flex-1 bg-amber-600 hover:bg-amber-700 text-white p-3 rounded-xl text-sm font-bold disabled:opacity-50">
                {adjustmentMutation.isPending ? 'جاري التنفيذ...' : 'حفظ التسوية'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editStockModal.isOpen && editStockModal.product && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              editStockMutation.mutate();
            }}
            className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
          >
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-lg font-black text-gray-800">تعديل الكمية الحالية</h2>
              <button type="button" onClick={() => setEditStockModal({ isOpen: false, product: null })} className="text-gray-400 hover:text-gray-700 text-xl">✕</button>
            </div>
            <p className="text-sm font-bold text-gray-700">{editStockModal.product.product_name}</p>
            <p className="text-xs text-gray-500">
              الكمية الحالية:{' '}
              {editStockCurrentDisplay.bagLabel
                ? `${editStockCurrentDisplay.bagLabel} (${editStockCurrentDisplay.tonLabel})`
                : editStockCurrentDisplay.tonLabel}
            </p>
            {editStockUsesBags && (
              <p className="text-xs font-bold text-gray-600">
                وزن الشيكارة: {formatQuantity(editStockModal.product.bagWeightKg)} كجم
              </p>
            )}
            <label className="block text-xs font-bold text-gray-700">
              {editStockUsesBags ? 'عدد الشكاير الموجود' : 'الكمية الجديدة بالطن'}
              <input
                type="number"
                min="0"
                step={editStockUsesBags ? '1' : '0.001'}
                value={editStockQuantity}
                onChange={(event) => setEditStockQuantity(event.target.value)}
                className="mt-1 w-full border border-gray-200 p-3 rounded-xl text-sm bg-white text-black"
                required
              />
            </label>
            {editStockUsesBags && editStockBagCountValid && (
              <p className="text-[11px] font-bold text-emerald-700">
                {editStockBagCount} × {formatQuantity(editStockModal.product.bagWeightKg)} كجم ={' '}
                {formatQuantity(editStockBagCount * editStockModal.product.bagWeightKg)} كجم ={' '}
                {formatQuantity(roundQuantity((editStockBagCount * editStockModal.product.bagWeightKg) / 1000))} طن
              </p>
            )}
            {!editStockUsesBags && (
              <p className="text-[11px] font-bold text-amber-700">وزن الشيكارة غير مسجل أو غير موحّد؛ أدخل الكمية بالطن.</p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditStockModal({ isOpen: false, product: null })} className="flex-1 bg-gray-100 text-gray-700 p-3 rounded-xl text-sm font-bold">إلغاء</button>
              <button type="submit" disabled={editStockMutation.isPending} className="flex-1 bg-amber-600 hover:bg-amber-700 text-white p-3 rounded-xl text-sm font-bold">حفظ الكمية</button>
            </div>
          </form>
        </div>
      )}

      <div className="border-b pb-4 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-black text-gray-800">📋 مخزن المنتجات المصنعة</h1>
          <p className="text-sm text-gray-500">متابعة الكميات المتوفرة في المخزن والتكاليف بشكل دقيق وثابت</p>
        </div>
        <button 
          onClick={() => refetch()}
          className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
        >
          🔄 تحديث البيانات
        </button>
      </div>

      <div className="flex justify-start">
        <button
          type="button"
          onClick={() => {
            setAdjustmentQuantity('');
            setAdjustmentModal({ isOpen: true, product: null });
          }}
          disabled={!filteredOrders.length}
          className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition disabled:opacity-50"
        >
          ⚖️ تسويه الكميه اللى ف المخزن
        </button>
      </div>

      {/* بطاقات الإجماليات (الكمية والتكلفة) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400">إجمالي الكميات المتوفرة</p>
            <h3 className="text-xl font-black text-emerald-700 mt-1">{formatQuantity(totalQuantity)} طن </h3>
            <p className="mt-1 text-sm font-bold text-blue-700">إجمالي الشكاير: {totalBagCount.toLocaleString()}</p>
            {productsWithoutBagCount > 0 && (
              <p className="mt-1 text-[10px] font-bold text-amber-700">
                لم تُحتسب شكاير {productsWithoutBagCount} منتج: وزن غير محدد أو رصيد لا يطابق عددًا صحيحًا.
              </p>
            )}
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl font-bold">📦</div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400">إجمالي قيمة التكلفة</p>
            <h3 className="text-xl font-black text-gray-800 mt-1">{totalCostSum.toLocaleString()} ج.م</h3>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl font-bold">💰</div>
        </div>
      </div>

      {/* جدول المخزون مع البحث */}
      <div className="bg-white shadow-xl rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
        <div className="p-4 bg-gray-50 border-b flex flex-col sm:flex-row justify-between items-center gap-4">
          <h2 className="text-lg font-bold text-gray-800">رصيد المنتجات الجاهزة</h2>
          <input
            type="text"
            placeholder="🔍 بحث باسم المنتج..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="border border-gray-300 px-3 py-2 rounded-xl text-xs text-black bg-white w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="p-4">
          {isLoading ? (
            <div className="p-12 text-center text-blue-600 text-sm font-bold">جاري تحميل المخزن...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-12 text-center text-gray-400 text-sm">لا توجد منتجات مطابقة للبحث أو مسجلة في المخزن حتى الآن.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b text-xs text-gray-500 bg-gray-50">
                    <th className="p-3 font-bold">اسم المنتج</th>
                    <th className="p-3 font-bold">الكمية المتوفرة بالمخزن</th>
                    <th className="p-3 font-bold">عدد الشكاير</th>
                    <th className="p-3 font-bold">تكلفة الوحدة</th>
                    <th className="p-3 font-bold">إجمالي التكلفة</th>
                    <th className="p-3 font-bold">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-sm">
                  {filteredOrders.map((item) => (
                    <tr key={item.id} className="hover:bg-gray-50/50 transition">
                      <td className="p-3 font-black text-gray-900">{item.product_name}</td>
                      <td className="p-3 font-bold text-emerald-700">{formatQuantity(item.stock)}</td>
                      <td className="p-3 font-bold text-blue-700">
                        {item.bagCountInfo.status === 'valid' ? (
                          <>
                            {item.bagCountInfo.bagCount.toLocaleString()} شيكارة
                            <span className="mt-1 block text-[10px] font-normal text-gray-500">
                              وزن الشيكارة: {formatQuantity(item.bagWeightKg)} كجم
                            </span>
                          </>
                        ) : item.bagCountInfo.status === 'non_integer' ? (
                          <>
                            {formatQuantity(item.bagCountInfo.rawBagCount)} شيكارة (غير صحيح)
                            <span className="mt-1 block text-[10px] font-bold text-red-600">
                              الرصيد لا يساوي عددًا صحيحًا من الشكاير
                            </span>
                          </>
                        ) : (
                          <>
                            غير محدد
                            <span className="mt-1 block text-[10px] font-bold text-amber-700">
                              {item.bagCountInfo.status === 'missing_weight'
                                ? 'وزن الشيكارة مفقود أو غير صالح أو غير موحّد'
                                : 'رصيد المخزون غير صالح لحساب الشكاير'}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="p-3 font-bold text-amber-700">{item.unit_cost.toLocaleString('ar-EG', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ج.م</td>
                      <td className="p-3 font-bold text-gray-700">{item.total_cost.toLocaleString()} ج.م</td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryStartDate('');
                              setHistoryEndDate('');
                              setHistoryModal({ isOpen: true, product: item });
                            }}
                            className="bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-100 px-3 py-1 rounded-xl transition"
                          >
                            عرض السجل
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSalesModalStartDate('');
                              setSalesModalEndDate('');
                              setSalesModal({ isOpen: true, product: item });
                            }}
                            className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-100 px-3 py-1 rounded-xl transition"
                          >
                            قائمة المبيعات
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditStockModal({ isOpen: true, product: item });
                              setEditStockQuantity(item.bagWeightKg == null
                                ? String(item.stock)
                                : item.bagCountInfo.status === 'valid'
                                  ? String(item.bagCountInfo.bagCount)
                                  : '');
                            }}
                            className="bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-100 px-3 py-1 rounded-xl transition"
                          >
                            تعديل الكمية
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmModal({
                              isOpen: true,
                              title: 'حذف المنتج من المخزن',
                              message: `هل تريد حذف المنتج ${item.product_name} بالكامل من المخزن؟`,
                              onConfirm: () => deleteProductMutation.mutate(item),
                            })}
                            className="bg-red-50 text-red-600 hover:bg-red-100 border border-red-100 px-3 py-1 rounded-xl transition"
                          >
                            حذف
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white shadow-xl rounded-2xl border border-gray-100 overflow-hidden">
        <div className="p-4 bg-emerald-50 border-b border-emerald-100">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-black text-gray-800">📊 إجمالي مبيعات المنتجات</h2>
              <p className="text-xs text-gray-500 mt-1">تقرير مجمع للمبيعات حسب المنتج خلال الفترة المحددة</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full lg:w-auto">
              <input
                type="search"
                value={salesSearchTerm}
                onChange={(event) => setSalesSearchTerm(event.target.value)}
                placeholder="بحث باسم المنتج..."
                className="border border-gray-200 bg-white p-2.5 rounded-xl text-xs font-bold outline-none"
              />
              <input
                type="date"
                value={salesStartDate}
                onChange={(event) => setSalesStartDate(event.target.value)}
                className="border border-gray-200 bg-white p-2.5 rounded-xl text-xs font-bold outline-none"
              />
              <input
                type="date"
                value={salesEndDate}
                onChange={(event) => setSalesEndDate(event.target.value)}
                className="border border-gray-200 bg-white p-2.5 rounded-xl text-xs font-bold outline-none"
              />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 border-b border-gray-100">
          <div className="rounded-xl bg-gray-50 p-3 text-xs font-bold text-gray-600">المنتجات الظاهرة: <span className="text-gray-900">{salesSummary.length}</span></div>
          <div className="rounded-xl bg-blue-50 p-3 text-xs font-bold text-blue-700">إجمالي الكمية المباعة: <span className="font-black">{formatQuantity(salesSummaryQuantity)}</span></div>
          <div className="rounded-xl bg-indigo-50 p-3 text-xs font-bold text-indigo-700">
            الشكاير المسجلة: <span className="font-black">{salesSummaryRecordedBagCount.toLocaleString()}</span>
            {salesSummaryWithoutBagCount > 0 && (
              <span className="mt-1 block text-[10px] text-amber-700">
                {salesSummaryWithoutBagCount} صنف مبيع قديم بلا عدد شكاير مسجل
              </span>
            )}
          </div>
        </div>
        <div className="overflow-x-auto p-4">
          <table className="w-full text-right text-xs">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="p-3">المنتج</th>
                <th className="p-3">عدد الفواتير</th>
                <th className="p-3">إجمالي الكمية المباعة</th>
                <th className="p-3">عدد الشكاير المسجل</th>
                {/* <th className="p-3">إجمالي المبيعات</th> */}
                <th className="p-3">الرصيد الحالي</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {salesSummary.map((product) => (
                <tr key={product.id} className="hover:bg-gray-50">
                  <td className="p-3 font-black text-gray-900">{product.product_name}</td>
                  <td className="p-3 font-bold text-blue-700">{product.salesCount.toLocaleString()}</td>
                  <td className="p-3 font-black text-red-700">{formatQuantity(product.soldQuantity)}</td>
                  <td className="p-3 font-bold text-indigo-700">
                    {product.salesCount === 0 ? '—' : product.recordedBagCount > 0 ? (
                      <>
                        {product.recordedBagCount.toLocaleString()} شيكارة
                        {product.salesWithoutBagCount > 0 && (
                          <span className="mt-1 block text-[10px] font-bold text-amber-700">
                            {product.salesWithoutBagCount} بيع قديم بلا عدد مسجل
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-amber-700">غير محدد - لا يوجد عدد محفوظ بالفواتير القديمة</span>
                    )}
                  </td>
                  {/* <td className="p-3 font-black text-emerald-700">{product.salesTotal.toLocaleString()} ج.م</td> */}
                  <td className="p-3 font-bold text-indigo-700">{formatQuantity(product.stock)}</td>
                </tr>
              ))}
              {!salesSummary.length && (
                <tr><td colSpan="5" className="p-8 text-center text-gray-400">لا توجد منتجات مطابقة للبحث أو الفترة المحددة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {historyModal.isOpen && historyModal.product && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl p-6 w-[90vw] h-[90vh] max-w-6xl shadow-2xl flex flex-col gap-4">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h2 className="text-lg font-black text-gray-800">📜 سجل حركة المنتج: {historyModal.product.product_name}</h2>
                <p className="text-xs text-gray-500 mt-1">الرصيد الحالي: <span className="font-black text-emerald-700">{formatQuantity(historyModal.product.stock)} طن</span></p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmModal({
                    isOpen: true,
                    title: 'حذف سجل المنتج بالكامل',
                    message: 'هل تريد حذف كل حركات هذا المنتج من السجل؟ لن تتغير كمية المخزون الحالية.',
                    onConfirm: () => deleteAllHistoryMutation.mutate({ bulkConfirmed: true }),
                  })}
                  disabled={deleteAllHistoryMutation.isPending}
                  className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  حذف السجل كله
                </button>
                <button type="button" onClick={() => setHistoryModal({ isOpen: false, product: null })} className="text-gray-400 hover:text-gray-700 text-xl">✕</button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[10px] font-bold text-slate-700">رصيد أول المدة</p>
                <p className="mt-1 text-base font-black text-slate-700">{historyOpeningDisplay.bagLabel || historyOpeningDisplay.tonLabel}</p>
                {historyOpeningDisplay.bagLabel && <p className="text-[10px] text-slate-500">{historyOpeningDisplay.tonLabel}</p>}
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[10px] font-bold text-emerald-700">إجمالي الإيداعات</p>
                <p className="mt-1 text-base font-black text-emerald-700">{historyAdditionsDisplay.bagLabel || historyAdditionsDisplay.tonLabel}</p>
                {historyAdditionsDisplay.bagLabel && <p className="text-[10px] text-emerald-700/70">{historyAdditionsDisplay.tonLabel}</p>}
              </div>
              <div className="rounded-2xl border border-red-200 bg-red-50 p-3">
                <p className="text-[10px] font-bold text-red-700">إجمالي المسحوبات</p>
                <p className="mt-1 text-base font-black text-red-700">{historyWithdrawalsDisplay.bagLabel || historyWithdrawalsDisplay.tonLabel}</p>
                {historyWithdrawalsDisplay.bagLabel && <p className="text-[10px] text-red-700/70">{historyWithdrawalsDisplay.tonLabel}</p>}
              </div>
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3">
                <p className="text-[10px] font-bold text-blue-700">الرصيد الحالي</p>
                <p className="mt-1 text-base font-black text-blue-700">{historyCurrentDisplay.bagLabel || historyCurrentDisplay.tonLabel}</p>
                {historyCurrentDisplay.bagLabel && <p className="text-[10px] text-blue-700/70">{historyCurrentDisplay.tonLabel}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-700">
                من تاريخ
                <input type="date" value={historyStartDate} onChange={(event) => setHistoryStartDate(event.target.value)} className="mt-1 w-full border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold" />
              </label>
              <label className="text-xs font-bold text-gray-700">
                إلى تاريخ
                <input type="date" value={historyEndDate} onChange={(event) => setHistoryEndDate(event.target.value)} className="mt-1 w-full border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold" />
              </label>
            </div>
            <div className="overflow-auto border border-gray-100 rounded-xl flex-1">
              <table className="w-full text-right text-xs">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">نوع الحركة</th>
                    <th className="p-3">البيان</th>
                    <th className="p-3">العميل</th>
                    <th className="p-3">الكمية (طن / شكاير)</th>
                    <th className="p-3">رصيد المخزن بعد الحركة</th>
                    <th className="p-3">بواسطة</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {getProductHistory(historyModal.product).length ? getProductHistory(historyModal.product).map(item => {
                    const displayWeight = item.bagWeightKg || historyModal.product.bagWeightKg;
                    const movementDisplay = getHistoryQuantityDisplay(item.quantity, displayWeight, item.bagCount, true);
                    const balanceDisplay = getHistoryQuantityDisplay(item.balance, displayWeight);
                    return (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="p-3 text-gray-600">{formatMovementDate(item.date)}</td>
                        <td className={`p-3 font-black ${item.quantity >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{item.type}</td>
                        <td className="p-3 font-bold text-blue-700">{item.title}<div className="text-[10px] text-gray-500 mt-1">{item.notes}</div></td>
                        <td className="p-3 font-bold text-violet-700">{item.customerName || '—'}</td>
                        <td className={`p-3 font-black ${item.quantity >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {movementDisplay.bagLabel ? (
                            <>
                              {movementDisplay.bagLabel}
                              <span className="mt-1 block text-[10px] font-normal text-gray-500">{movementDisplay.tonLabel}</span>
                            </>
                          ) : movementDisplay.tonLabel}
                        </td>
                        <td className="p-3 font-black text-indigo-700">
                          {balanceDisplay.bagLabel ? (
                            <>
                              {balanceDisplay.bagLabel}
                              <span className="mt-1 block text-[10px] font-normal text-gray-500">{balanceDisplay.tonLabel}</span>
                            </>
                          ) : balanceDisplay.tonLabel}
                        </td>
                        <td className="p-3 font-bold text-gray-700">
                          <div>{item.actor}</div>
                          <div className="flex gap-2 mt-2 whitespace-nowrap">
                            {item.editable && (
                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryEditModal({ isOpen: true, item, product: historyModal.product });
                                  setHistoryEditQuantity(String(item.quantity));
                                }}
                                className="text-amber-700 hover:text-amber-900 font-bold"
                              >
                                تعديل الكمية
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteConfirmModal({
                                  isOpen: true,
                                  title: 'حذف حركة المخزن',
                                  message: 'هل تريد حذف هذه الحركة وتحديث كمية المنتج؟',
                                  onConfirm: () => deleteHistoryMutation.mutate(item),
                                });
                              }}
                              className="text-red-700 hover:text-red-900 font-bold"
                            >
                              حذف السجل
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }) : <tr><td colSpan="7" className="p-8 text-center text-gray-400">لا توجد حركات مسجلة لهذا المنتج.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setHistoryModal({ isOpen: false, product: null })} className="bg-gray-900 text-white px-5 py-2 rounded-xl text-xs font-bold">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {salesModal.isOpen && salesModal.product && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl p-6 max-w-5xl w-full max-h-[88vh] shadow-2xl flex flex-col gap-4">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h2 className="text-lg font-black text-gray-800">🧾 قائمة مبيعات: {salesModal.product.product_name}</h2>
                <p className="text-xs text-gray-500 mt-1">عدد مرات البيع: <span className="font-black text-emerald-700">{getProductSales(salesModal.product).length}</span></p>
              </div>
              <button type="button" onClick={() => setSalesModal({ isOpen: false, product: null })} className="text-gray-400 hover:text-gray-700 text-xl">✕</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-700">
                من تاريخ
                <input
                  type="date"
                  value={salesModalStartDate}
                  onChange={(event) => setSalesModalStartDate(event.target.value)}
                  className="mt-1 w-full border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold"
                />
              </label>
              <label className="text-xs font-bold text-gray-700">
                إلى تاريخ
                <input
                  type="date"
                  value={salesModalEndDate}
                  onChange={(event) => setSalesModalEndDate(event.target.value)}
                  className="mt-1 w-full border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold"
                />
              </label>
            </div>
            <div className="overflow-auto border border-gray-100 rounded-xl">
              <table className="w-full text-right text-xs">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="p-3">رقم الفاتورة</th>
                    <th className="p-3">العميل</th>
                    <th className="p-3">الكمية</th>
                    <th className="p-3">سعر الوحدة</th>
                    <th className="p-3">إجمالي المنتج</th>
                    <th className="p-3">طريقة الدفع</th>
                    <th className="p-3">تاريخ البيع</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {getProductSales(salesModal.product).map((sale) => (
                    <tr key={sale.id} className="hover:bg-gray-50">
                      <td className="p-3 font-bold text-blue-700">{sale.invoiceNumber}</td>
                      <td className="p-3 font-bold text-gray-800">{sale.customer}</td>
                      <td className="p-3 font-black text-red-700">
                        {sale.bagCount != null ? (
                          <>
                            {sale.bagCount} شيكارة
                            {sale.bagWeightKg != null && (
                              <span className="mt-1 block text-[10px] font-normal text-gray-500">
                                {formatQuantity(sale.bagWeightKg)} كجم للشيكارة
                              </span>
                            )}
                          </>
                        ) : `${formatQuantity(sale.quantity)} طن`}
                      </td>
                      <td className="p-3 text-gray-600">{sale.unitPrice.toLocaleString()} ج.م</td>
                      <td className="p-3 font-black text-emerald-700">{sale.total.toLocaleString()} ج.م</td>
                      <td className="p-3">{sale.paymentType}</td>
                      <td className="p-3 text-gray-600">{sale.date ? formatMovementDate(sale.date) : '-'}</td>
                    </tr>
                  ))}
                  {!getProductSales(salesModal.product).length && (
                    <tr><td colSpan="7" className="p-8 text-center text-gray-400">لا توجد مبيعات مسجلة لهذا المنتج.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setSalesModal({ isOpen: false, product: null })} className="bg-gray-900 text-white px-5 py-2 rounded-xl text-xs font-bold">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {historyEditModal.isOpen && historyEditModal.item && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              editHistoryMutation.mutate();
            }}
            className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4"
          >
            <h2 className="text-lg font-black text-gray-800">تعديل كمية حركة المخزن</h2>
            <p className="text-xs text-gray-500">{historyEditModal.product?.product_name}</p>
            <input
              type="number"
              step="0.001"
              value={historyEditQuantity}
              onChange={(event) => setHistoryEditQuantity(event.target.value)}
              className="w-full border border-gray-200 p-3 rounded-xl text-sm text-black"
              required
            />
            <div className="flex gap-3">
              <button type="button" onClick={() => setHistoryEditModal({ isOpen: false, item: null, product: null })} className="flex-1 bg-gray-100 text-gray-700 p-3 rounded-xl text-sm font-bold">إلغاء</button>
              <button type="submit" disabled={editHistoryMutation.isPending} className="flex-1 bg-amber-600 text-white p-3 rounded-xl text-sm font-bold">حفظ التعديل</button>
            </div>
          </form>
        </div>
      )}

      {deleteConfirmModal.isOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center">
            <h2 className="text-lg font-black text-gray-800">{deleteConfirmModal.title}</h2>
            <p className="text-sm text-gray-600">{deleteConfirmModal.message}</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setDeleteConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null })} className="flex-1 bg-gray-100 text-gray-700 p-3 rounded-xl text-sm font-bold">إلغاء</button>
              <button
                type="button"
                onClick={() => {
                  const confirmAction = deleteConfirmModal.onConfirm;
                  setDeleteConfirmModal({ isOpen: false, title: '', message: '', onConfirm: null });
                  confirmAction?.();
                }}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white p-3 rounded-xl text-sm font-bold"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}