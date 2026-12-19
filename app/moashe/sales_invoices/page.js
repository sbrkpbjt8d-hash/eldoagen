'use client';
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { pb } from '../../lib/pocketbase';
import { addQuantities, formatQuantity, roundQuantity } from '../../lib/quantity';
import { archiveAndDeleteRecord } from '../../lib/deleted-records';
import { useReactToPrint } from 'react-to-print';
const currentUserName = localStorage.getItem('userName') || 'مسؤول النظام';
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const getRecipeBagWeightKg = (recipe) => {
  if (!recipe.length) return null;
  const bagWeightKg = Number(recipe[0].bag_weight_kg);
  if (!Number.isFinite(bagWeightKg) || bagWeightKg <= 0) return null;
  return recipe.every((item) => Number(item.bag_weight_kg) === bagWeightKg) ? bagWeightKg : null;
};
const hasValidBagDetails = (item) => (
  Number.isSafeInteger(Number(item.bag_count)) &&
  Number(item.bag_count) > 0 &&
  Number.isFinite(Number(item.bag_weight_kg)) &&
  Number(item.bag_weight_kg) > 0
);

export default function SalesInvoicesPage() {
  const queryClient = useQueryClient();
  
  const [customerType, setCustomerType] = useState('walk-in');
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('عميل فوري');
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);
  const [materialSearch, setMaterialSearch] = useState('');
  const [materialDropdownOpen, setMaterialDropdownOpen] = useState(false);
  const [discountAmount, setDiscountAmount] = useState('');
  
  // إضافة حالة نوع الدفع (كاش / آجل)
  const [paymentType, setPaymentType] = useState('cash'); // 'cash' or 'credit'

  const [searchTerm, setSearchTerm] = useState('');
  
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // فلاتر سجل الحركات (للحذف والتعديل فقط)
  const [logSearchTerm, setLogSearchTerm] = useState('');
  const [logStartDate, setLogStartDate] = useState('');
  const [logEndDate, setLogEndDate] = useState('');

  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [oldInvoiceItems, setOldInvoiceItems] = useState([]);
  const [oldInvoiceData, setOldInvoiceData] = useState(null);

  const [viewInvoiceModal, setViewInvoiceModal] = useState({ show: false, invoice: null });
  const [viewLogModal, setViewLogModal] = useState({ show: false, log: null });
  const [isSalesHistoryExpanded, setIsSalesHistoryExpanded] = useState(false);
  const invoicePrintRef = useRef(null);
  const salesHistoryPrintRef = useRef(null);
  const printInvoice = useReactToPrint({ contentRef: invoicePrintRef, documentTitle: 'فاتورة بيع' });
  const printSalesHistory = useReactToPrint({ contentRef: salesHistoryPrintRef, documentTitle: 'سجل فواتير المبيعات' });

  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [confirmModal, setConfirmModal] = useState({ show: false, title: '', message: '', onConfirm: null });

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast(prev => ({ ...prev, show: false }));
    }, 4500);
  };

  const normalizeCustomerName = (value = '') =>
    String(value)
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const { data: materials = [] } = useQuery({
    queryKey: ['khamat_moashe'],
    queryFn: async () => {
      return await pb.collection('khamat_moashe').getFullList().catch(() => []);
    },
  });

  const { data: productsStock = [] } = useQuery({
    queryKey: ['products_stock'],
    queryFn: async () => {
      return await pb.collection('products_stock').getFullList().catch(() => []);
    },
  });

  const { data: allRecipes = [] } = useQuery({
    queryKey: ['products_recipes'],
    queryFn: async () => {
      return await pb.collection('products_recipes').getFullList({ sort: '-created' }).catch(() => []);
    },
  });

  const { data: clientsList = [] } = useQuery({
    queryKey: ['clientsList'],
    queryFn: async () => {
      return await pb.collection('clientsmoashe').getFullList().catch(() => []);
    },
  });

  const { data: salesAgents = [] } = useQuery({
    queryKey: ['sales_agents'],
    queryFn: async () => {
      return await pb.collection('sales_agents').getFullList({ sort: '-created' }).catch(() => []);
    },
  });

  const customers = clientsList;
  const selectedCustomerName = customers.find(customer => customer.id === selectedCustomer)?.name || '';
  const factoryAgent = salesAgents.find((agent) => normalizeCustomerName(agent.name) === 'المصنع');
  const selectedRegisteredAgent = customers.find((customer) => customer.id === selectedCustomer);
  const customerAgent = selectedRegisteredAgent
    ? salesAgents.find((agent) => agent.id === selectedRegisteredAgent.sales_agent_id)
      || salesAgents.find((agent) => normalizeCustomerName(agent.name) === normalizeCustomerName(selectedRegisteredAgent.sales_agent_name))
    : null;
  const selectedCustomerAgentName = customerAgent?.name || selectedRegisteredAgent?.sales_agent_name || '';
  const assignedSalesAgent = customerType === 'walk-in' ? factoryAgent : customerAgent;
  const invoiceSalesAgent = assignedSalesAgent
    || (editingInvoiceId
      ? salesAgents.find((agent) => agent.id === oldInvoiceData?.sales_agent_id
        || normalizeCustomerName(agent.name) === normalizeCustomerName(oldInvoiceData?.sales_agent_name))
      : null);
  const invoiceSalesAgentId = invoiceSalesAgent?.id
    || (customerType === 'registered' ? selectedRegisteredAgent?.sales_agent_id : '')
    || (editingInvoiceId ? oldInvoiceData?.sales_agent_id : '')
    || '';
  const invoiceSalesAgentName = invoiceSalesAgent?.name
    || (customerType === 'registered' ? selectedRegisteredAgent?.sales_agent_name : '')
    || (editingInvoiceId ? oldInvoiceData?.sales_agent_name : '')
    || '';
  const invoiceSalesAgentRegion = invoiceSalesAgent?.region
    || (customerType === 'registered' ? selectedRegisteredAgent?.sales_agent_region : '')
    || (editingInvoiceId ? oldInvoiceData?.sales_agent_region : '')
    || '';

  const filteredCustomers = customers.filter(customer => String(customer.name || '').toLowerCase().includes(customerSearch.toLowerCase().trim()));

  const { data: salesInvoices = [], isLoading: loadingInvoices } = useQuery({
    queryKey: ['sales_invoices'],
    queryFn: async () => {
      return await pb.collection('sales_invoices').getFullList({ sort: '-created' }).catch(() => []);
    },
  });

  const { data: invoiceLogs = [], isLoading: loadingLogs } = useQuery({
    queryKey: ['invoices_logs'],
    queryFn: async () => {
      return await pb.collection('invoices_logs').getFullList({ sort: '-created' }).catch(() => []);
    },
  });

  const uniqueProductsMap = {};
  allRecipes.forEach(item => {
    const name = item.product_name || item.name;
    if (name && !uniqueProductsMap[name]) {
      const productRecipes = allRecipes.filter(recipe => (recipe.product_name || recipe.name) === name);
      const creditPrice = Number(item.selling_price ?? item.sellingPrice ?? item.price ?? 0);
      const storedCashPrice = Number(item.cash_price);
      uniqueProductsMap[name] = {
        cashPrice: Number.isFinite(storedCashPrice) && storedCashPrice > 0 ? storedCashPrice : creditPrice,
        creditPrice,
        bagWeightKg: getRecipeBagWeightKg(productRecipes),
      };
    }
  });
  const uniqueProductsList = Object.keys(uniqueProductsMap);
  const getProductPrice = (productName, type = paymentType) => {
    const prices = uniqueProductsMap[productName];
    if (!prices) return 0;
    return type === 'cash' ? prices.cashPrice : prices.creditPrice;
  };
  const filteredProducts = uniqueProductsList.filter((name) =>
    name.toLowerCase().includes(productSearch.trim().toLowerCase())
  );

  const uniqueMaterialsMap = materials.reduce((result, material) => {
    const name = material.name || material.material_name || material.title;
    if (name && !result[name]) {
      result[name] = {
        id: material.id,
        price: Number(material.selling_price || material.sellingPrice || material.price || 0),
        stock: Number(material.stock ?? material.quantity ?? 0),
      };
    }
    return result;
  }, {});
  const uniqueMaterialsList = Object.keys(uniqueMaterialsMap);
  const filteredMaterials = uniqueMaterialsList.filter((name) =>
    name.toLowerCase().includes(materialSearch.trim().toLowerCase())
  );

  const getNextInvoiceNumber = () => {
    const existingNumbers = [
      ...salesInvoices.map((invoice) => invoice.invoice_number),
    ]
      .map((value) => String(value || '').trim())
      .filter((value) => /^\d+$/.test(value))
      .map(Number);

    return String(Math.max(0, ...existingNumbers) + 1);
  };

  function handleAddProduct(productName) {
    if (!productName) return;
    const prices = uniqueProductsMap[productName];
    const price = getProductPrice(productName);
    const existing = selectedProducts.find((item) => (
      item.name === productName && item.itemType !== 'material' && item.bag_count != null
    ));

    if (existing) {
      const storedWeight = Number(existing.bag_weight_kg);
      const bagWeightKg = Number.isFinite(storedWeight) && storedWeight > 0
        ? storedWeight
        : prices?.bagWeightKg;
      if (bagWeightKg == null) {
        showToast(`وزن الشيكارة للمنتج "${productName}" غير مسجل أو غير موحّد.`, 'error');
        return;
      }

      const currentCount = Number(existing.bag_count);
      const nextCount = Number.isSafeInteger(currentCount) && currentCount > 0 ? currentCount + 1 : 1;
      setSelectedProducts((items) => items.map((item) => (
        item === existing
          ? {
            ...item,
            bag_count: nextCount,
            bag_weight_kg: bagWeightKg,
            qty: roundQuantity((nextCount * bagWeightKg) / 1000),
          }
          : item
      )));
      return;
    }

    const bagWeightKg = prices?.bagWeightKg ?? null;
    const legacyLineExists = editingInvoiceId && selectedProducts.some((item) => (
      item.name === productName && item.itemType !== 'material' && item.bag_count == null
    ));
    const itemKey = legacyLineExists ? `product:${productName}:bags` : `product:${productName}`;
    setSelectedProducts((items) => [
      ...items,
      {
        name: productName,
        price,
        qty: bagWeightKg === null ? 0 : roundQuantity(bagWeightKg / 1000),
        bag_count: bagWeightKg === null ? '' : 1,
        bag_weight_kg: bagWeightKg,
        note: '',
        itemKey,
      },
    ]);
    if (bagWeightKg === null) {
      showToast(`لا يمكن بيع "${productName}": وزن الشيكارة غير مسجل أو غير صالح أو غير موحّد.`, 'error');
    }
  }

  function handlePaymentTypeChange(nextPaymentType) {
    setPaymentType(nextPaymentType);
    setSelectedProducts((items) => items.map((item) => {
      if (item.itemType === 'material') return item;
      const prices = uniqueProductsMap[item.name];
      if (!prices) return item;
      return {
        ...item,
        price: nextPaymentType === 'cash' ? prices.cashPrice : prices.creditPrice,
      };
    }));
  }

  function handleAddMaterial(materialName) {
    if (!materialName) return;
    const material = uniqueMaterialsMap[materialName];
    const itemKey = `material:${material.id}`;
    const existing = selectedProducts.find((item) => item.itemKey === itemKey);

    if (existing) {
      setSelectedProducts(selectedProducts.map((item) => (
        item.itemKey === itemKey ? { ...item, qty: item.qty + 1 } : item
      )));
      return;
    }

    setSelectedProducts([
      ...selectedProducts,
      {
        name: materialName,
        price: material.price,
        qty: 1,
        itemType: 'material',
        materialId: material.id,
        note: '',
        itemKey,
      },
    ]);
  }

 function handleQtyChange(productName, qty) {
  const val = parseFloat(qty);
  setSelectedProducts(selectedProducts.map(p => 
    (p.itemKey || p.name) === productName ? { ...p, qty: isNaN(val) || val < 0 ? 0 : val } : p
  ));
}

  function handleBagCountChange(itemKey, bagCount) {
    const countValue = Number(bagCount);
    setSelectedProducts((items) => items.map((item) => {
      if ((item.itemKey || item.name) !== itemKey) return item;
      const bagWeightKg = Number(item.bag_weight_kg);
      const hasValidCount = bagCount !== '' && Number.isSafeInteger(countValue) && countValue > 0;
      const hasValidWeight = Number.isFinite(bagWeightKg) && bagWeightKg > 0;
      return {
        ...item,
        bag_count: bagCount,
        qty: hasValidCount && hasValidWeight
          ? roundQuantity((countValue * bagWeightKg) / 1000)
          : 0,
      };
    }));
  }

  function handlePriceChange(itemKey, price) {
    const val = parseFloat(price);
    setSelectedProducts(selectedProducts.map((item) => (
      (item.itemKey || item.name) === itemKey
        ? { ...item, price: isNaN(val) || val < 0 ? 0 : val }
        : item
    )));
  }

  function handleItemNoteChange(itemKey, note) {
    setSelectedProducts(selectedProducts.map((item) => (
      (item.itemKey || item.name) === itemKey ? { ...item, note } : item
    )));
  }

  function handleRemoveProduct(productName) {
    setSelectedProducts(selectedProducts.filter((p) => (p.itemKey || p.name) !== productName));
  }

  const updateMaterialStock = async (materialId, quantityChange) => {
    const material = await pb.collection('khamat_moashe').getOne(materialId).catch(() => null);
    if (!material) return;
    const currentStock = Number(material.stock ?? material.quantity ?? 0);
    await pb.collection('khamat_moashe').update(materialId, {
      stock: currentStock + quantityChange,
    });
  };

  const normalizeProductName = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

  const updateFinishedProductStock = async (productName, quantityChange, movement = {}) => {
    const stockRecords = await pb.collection('products_stock').getFullList({ requestKey: null });
    const normalizedName = normalizeProductName(productName);
    let stockRecord = stockRecords.find(record => normalizeProductName(record.product_name || record.name) === normalizedName);

    const normalizedChange = roundQuantity(quantityChange);
    const currentStock = roundQuantity(stockRecord?.stock || 0);
    const nextStock = addQuantities(currentStock, normalizedChange);
    if (stockRecord) {
      await pb.collection('products_stock').update(stockRecord.id, {
        stock: nextStock,
      });
    } else {
      stockRecord = await pb.collection('products_stock').create({
        product_name: productName,
        stock: nextStock,
        total_cost: 0,
        actor_name: currentUserName,
      });
    }

    await pb.collection('product_stock_transactions').create({
      product_name: stockRecord.product_name || stockRecord.name || productName,
      quantity: normalizedChange,
      movement_type: movement.type || (quantityChange < 0 ? 'sale' : 'return'),
      title: movement.title || (quantityChange < 0 ? 'سحب من فاتورة بيع' : 'إضافة للمخزن'),
      notes: movement.notes || '-',
      actor_name: currentUserName,
      customer_name: movement.customerName || '',
      source_type: movement.sourceType || 'sales_invoice',
      source_id: movement.sourceId || '',
      product_stock_id: stockRecord.id,
      movement_at: new Date().toISOString(),
      balance_after: nextStock,
    });
  };

  const subTotal = roundMoney(selectedProducts.reduce((sum, p) => sum + (Number(p.price || 0) * Number(p.qty || 0)), 0));
  const discount = roundMoney(discountAmount);
  const netTotal = roundMoney(Math.max(0, subTotal - discount));

  const saveInvoiceMutation = useMutation({
    mutationFn: async () => {
      const invoiceCustomerName = customerType === 'walk-in'
        ? (walkInName.trim() || 'عميل فوري')
        : (customers.find(c => c.id === selectedCustomer)?.name || 'عميل مسجل');
      const invoiceItems = selectedProducts.map((item) => {
        if (item.itemType === 'material' || item.bag_count == null) return item;
        const bagCount = Number(item.bag_count);
        const bagWeightKg = Number(item.bag_weight_kg);
        return {
          ...item,
          bag_count: bagCount,
          bag_weight_kg: bagWeightKg,
          qty: roundQuantity((bagCount * bagWeightKg) / 1000),
        };
      });

      if (editingInvoiceId && oldInvoiceItems.length > 0) {
        for (const oldProd of oldInvoiceItems) {
          if (oldProd.itemType === 'material' && oldProd.materialId) {
            await updateMaterialStock(oldProd.materialId, Number(oldProd.qty || 0));
            continue;
          }
          await updateFinishedProductStock(oldProd.name, Number(oldProd.qty || 0), {
            type: 'invoice_edit',
            title: 'تعديل فاتورة بيع - إرجاع القديم',
            sourceId: editingInvoiceId,
            customerName: oldInvoiceData?.customer_name || invoiceCustomerName,
          });
        }

        if (oldInvoiceData?.payment_type === 'credit' && oldInvoiceData?.customer_type === 'registered') {
          const oldCustId = customers.find(c => normalizeCustomerName(c.name) === normalizeCustomerName(oldInvoiceData.customer_name))?.id;
          if (oldCustId) {
            const custRecord = await pb.collection('clientsmoashe').getOne(oldCustId).catch(() => null);
            if (!custRecord) throw new Error('تعذر قراءة رصيد العميل القديم');
            const currentDebt = Number(custRecord.balance || custRecord.debt || custRecord.total_debt || 0);
            const oldAmount = Number(oldInvoiceData.total_amount || 0);
            await pb.collection('clientsmoashe').update(oldCustId, {
              balance: roundMoney(Math.max(0, currentDebt - oldAmount))
            }).catch(() => {});
          }
        }
      }

      for (const prod of selectedProducts) {
        if (prod.itemType === 'material' && prod.materialId) {
          await updateMaterialStock(prod.materialId, -Number(prod.qty || 0));
          continue;
        }
        await updateFinishedProductStock(prod.name, -Number(prod.qty || 0), {
          type: 'sale',
          title: 'فاتورة بيع - سحب من المخزن',
          sourceId: editingInvoiceId || 'new-sale',
          customerName: invoiceCustomerName,
        });
      }

      const customerName = invoiceCustomerName;

      let matchedCustomerById = null;
      if (customerType === 'registered' && selectedCustomer) {
        matchedCustomerById = await pb.collection('clientsmoashe').getOne(selectedCustomer).catch(() => null);
      }

      const currentCustomer = matchedCustomerById || clientsList.find(c => {
        if (!c?.name || !customerName) return false;
        return normalizeCustomerName(c.name) === normalizeCustomerName(customerName);
      });

      const previousBalance = currentCustomer
        ? Number(currentCustomer.balance ?? currentCustomer.debt ?? currentCustomer.total_debt ?? 0)
        : 0;

      const invoiceData = {
        customer_name: customerName,
        customer_id: customerType === 'registered' ? selectedCustomer : '',
        customer_type: customerType,
        sales_agent_id: invoiceSalesAgentId,
        sales_agent_name: invoiceSalesAgentName,
        sales_agent_region: invoiceSalesAgentRegion,
        items: invoiceItems,
        sub_total: subTotal,
        discount,
        total_amount: netTotal,
        payment_type: paymentType,
        actor_name: currentUserName,
        status: 'مكتملة',
        previous_balance: previousBalance
      };

      let savedInvoice;
      if (editingInvoiceId) {
        savedInvoice = await pb.collection('sales_invoices').update(editingInvoiceId, invoiceData);
        
        const invDiscountOld = oldInvoiceData?.discount !== undefined ? oldInvoiceData.discount : (oldInvoiceData?.discount_amount || 0);

        await pb.collection('invoices_logs').create({
          action_type: 'تعديل',
          actor_name: currentUserName,
          invoice_number: savedInvoice.invoice_number || editingInvoiceId.slice(-6),
          details: JSON.stringify({
            customer_name: customerName,
            customer_type: customerType,
            payment_type: paymentType,
            old_data: {
              customer_name: oldInvoiceData?.customer_name || 'غير متوفر',
              payment_type: oldInvoiceData?.payment_type || 'cash',
              items: oldInvoiceItems,
              sub_total: oldInvoiceData?.sub_total || 0,
              discount: invDiscountOld,
              total_amount: oldInvoiceData?.total_amount || 0
            },
            new_data: {
              customer_name: customerName,
              payment_type: paymentType,
              items: invoiceItems,
              sub_total: subTotal,
              discount: discount,
              total_amount: netTotal
            },
            message: `تم تعديل الفاتورة للعميل: ${customerName} (${paymentType === 'credit' ? 'آجل' : 'كاش'}) | الإجمالي السابق: ${oldInvoiceData?.total_amount || 0} ج.م ➔ الإجمالي الجديد: ${netTotal} ج.م`
          })
        }).catch(() => {});

      } else {
        invoiceData.invoice_number = getNextInvoiceNumber();
        savedInvoice = await pb.collection('sales_invoices').create(invoiceData);
      }

      if (paymentType === 'credit' && customerType === 'registered' && selectedCustomer) {
        const custRecord = await pb.collection('clientsmoashe').getOne(selectedCustomer).catch(() => null);
        if (custRecord) {
          const currentDebt = Number(custRecord.balance || custRecord.debt || custRecord.total_debt || 0);
          await pb.collection('clientsmoashe').update(selectedCustomer, {
            balance: roundMoney(currentDebt + netTotal)
          }).catch(async () => {
            await pb.collection('clientsmoashe').update(selectedCustomer, {
              debt: roundMoney(currentDebt + netTotal)
            }).catch(() => {});
          });
        }
      }

      if (!editingInvoiceId && paymentType === 'cash' && netTotal > 0) {
        const treasuryRecords = await pb.collection('treasury').getFullList().catch(() => []);
        const treasury = treasuryRecords[0];
        const newBalance = roundMoney(Number(treasury?.balance || 0) + netTotal);
        if (treasury) {
          await pb.collection('treasury').update(treasury.id, { balance: newBalance });
        } else {
          await pb.collection('treasury').create({ balance: newBalance, opening_balance: 0 });
        }
        await pb.collection('treasury_transactions').create({
          type: 'sale',
          amount: netTotal,
          title: `فاتورة بيع: ${customerName}`,
          notes: `تحصيل نقدي من العميل: ${customerName}`,
          actor_name: currentUserName,
          date: new Date().toISOString(),
        });
      }

      return savedInvoice;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales_invoices'] });
      queryClient.invalidateQueries({ queryKey: ['khamat_moashe'] });
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['clientsList'] });
      queryClient.invalidateQueries({ queryKey: ['clientsmoashe'] });
      queryClient.invalidateQueries({ queryKey: ['treasury'] });
      queryClient.invalidateQueries({ queryKey: ['invoices_logs'] });
      showToast(editingInvoiceId ? '✨ تم تعديل الفاتورة وتحديث المخازن وسجل التعديلات بنجاح!' : `🚀 تم إصدار الفاتورة (${paymentType === 'credit' ? 'آجل وتسجيلها على العميل' : 'كاش'}) بنجاح!`);
      resetForm();
    },
    onError: (error) => {
      console.error("خطأ أثناء الحفظ:", error);
      showToast('❌ حدث خطأ: ' + (error.message || JSON.stringify(error)), 'error');
    }
  });

const deleteInvoiceMutation = useMutation({
    mutationFn: async (invoice) => {
      const itemsList = Array.isArray(invoice.items) ? invoice.items : [];
      const returnedQuantities = getReturnedQuantities(invoice);
      const itemsToRestore = itemsList.map((item) => ({
        ...item,
        qty: Math.max(0, Number(item.qty || 0) - Number(returnedQuantities[getReturnItemKey(item)] || 0)),
      })).filter(item => item.qty > 0);
      
      for (const prod of itemsToRestore) {
        if (prod.itemType === 'material' && prod.materialId) {
          await updateMaterialStock(prod.materialId, Number(prod.qty || 0));
          continue;
        }
        await updateFinishedProductStock(prod.name, Number(prod.qty || 0), {
          type: 'return',
          title: 'حذف فاتورة بيع - إرجاع للمخزن',
          sourceId: invoice.id,
          customerName: invoice.customer_name || 'عميل غير معروف',
        });
      }

      // التعديل هنا: دعمنا اللغة الإنجليزية والعربية لأنواع الدفع الآجل
      if (invoice.payment_type === 'credit' || invoice.payment_type === 'آجل' || invoice.payment_type === 'اجل') {
        const matchedCustomerId = invoice.customer_id || customers.find(c => normalizeCustomerName(c.name) === normalizeCustomerName(invoice.customer_name))?.id || (await pb.collection('clientsmoashe').getFullList({ requestKey: null }).catch(() => [])).find(c => normalizeCustomerName(c.name) === normalizeCustomerName(invoice.customer_name))?.id;
        if (!matchedCustomerId) throw new Error('تعذر تحديد العميل المرتبط بالفاتورة المحذوفة');

        const freshCustomer = await pb.collection('clientsmoashe').getOne(matchedCustomerId);
        const currentDebt = Number(freshCustomer.balance ?? freshCustomer.debt ?? freshCustomer.total_debt ?? 0);
        const originalSubtotal = Number(invoice.sub_total || 0) || itemsList.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0);
        const remainingSubtotal = itemsToRestore.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0);
        const invoiceRatio = originalSubtotal > 0 ? Number(invoice.total_amount || 0) / originalSubtotal : 1;
        const remainingAmount = Number((remainingSubtotal * invoiceRatio).toFixed(6));
        const newDebt = roundMoney(Math.max(0, currentDebt - remainingAmount));

        // التحديث الديناميكي لأي حقل مديونية موجود في الجدول لضمان نجاح العملية
        const updateData = {};
        if ('balance' in freshCustomer) updateData.balance = newDebt;
        if ('debt' in freshCustomer) updateData.debt = newDebt;
        if ('total_debt' in freshCustomer) updateData.total_debt = newDebt;

        await pb.collection('clientsmoashe').update(matchedCustomerId, updateData);
      }

      const deletedRes = await archiveAndDeleteRecord(
        'sales_invoices',
        invoice.id,
        invoice.invoice_number || invoice.customer_name || invoice.id,
        { allowNonAdmin: true },
      );

      const invDiscount = invoice.discount !== undefined ? invoice.discount : (invoice.discount_amount || 0);

      await pb.collection('invoices_logs').create({
        action_type: 'حذف',
        actor_name: currentUserName,
        invoice_number: invoice.invoice_number || invoice.id.slice(-6),
        details: JSON.stringify({
          customer_name: invoice.customer_name,
          customer_type: invoice.customer_type,
          payment_type: invoice.payment_type || 'cash',
          items: itemsToRestore,
          sub_total: invoice.sub_total || 0,
          discount: invDiscount,
          total_amount: invoice.total_amount || 0,
          message: `تم حذف الفاتورة الخاصة بالعميل: ${invoice.customer_name} بقيمة: ${invoice.total_amount} ج.م وتم استرجاع الكميات المتبقية للمخزن وتعديل المديونية.`
        })
      }).catch(() => {});

      return deletedRes;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales_invoices'] });
      queryClient.invalidateQueries({ queryKey: ['khamat_moashe'] });
      queryClient.invalidateQueries({ queryKey: ['products_stock'] });
      queryClient.invalidateQueries({ queryKey: ['product_stock_transactions'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['clientsmoashe'] });
      queryClient.invalidateQueries({ queryKey: ['invoices_logs'] });
      showToast('🗑️ تم حذف الفاتورة واسترجاع المخزون وتحديث حساب العميل وتسجيل حركة الحذف بنجاح.');
    },
    onError: (error) => {
      showToast('❌ فشل الحذف: ' + error.message, 'error');
    }
  });














  const getReturnItemKey = (item) => item.itemType === 'material'
    ? `material:${item.materialId}`
    : `product:${item.name}`;

  const getReturnedQuantities = (invoice) => {
    const invoiceNumber = invoice.invoice_number || invoice.id.slice(-6);
    return invoiceLogs
      .filter((log) => log.action_type === 'مرتجع' && log.invoice_number === invoiceNumber)
      .reduce((quantities, log) => {
        try {
          const details = JSON.parse(log.details || '{}');
          (details.items || []).forEach((item) => {
            const key = getReturnItemKey(item);
            quantities[key] = (quantities[key] || 0) + Number(item.qty || 0);
          });
        } catch {
          return quantities;
        }
        return quantities;
      }, {});
  };

  const isInvoiceFullyReturned = (invoice) => {
    if (invoice.status === 'مرتجع') return true;
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const returnedQuantities = getReturnedQuantities(invoice);
    return items.length > 0 && items.every((item) => (
      Number(returnedQuantities[getReturnItemKey(item)] || 0) >= Number(item.qty || 0) - 0.000000001
    ));
  };

  function handleEditClick(invoice) {
    setEditingInvoiceId(invoice.id);
    setOldInvoiceItems(invoice.items || []);
    setOldInvoiceData(invoice);
    setCustomerType(invoice.customer_type || 'walk-in');
    setPaymentType(invoice.payment_type || 'cash');
    if (invoice.customer_type === 'registered') {
      const matchedCustomer = customers.find(c => c.name === invoice.customer_name);
      setSelectedCustomer(matchedCustomer ? matchedCustomer.id : '');
      setCustomerSearch(matchedCustomer?.name || invoice.customer_name || '');
      setWalkInName('عميل فوري');
    } else {
      setWalkInName(invoice.customer_name || 'عميل فوري');
      setSelectedCustomer('');
      setCustomerSearch('');
    }
    setSelectedProducts(invoice.items || []);
    const invDiscount = invoice.discount !== undefined ? invoice.discount : (invoice.discount_amount || 0);
    setDiscountAmount(invDiscount ? invDiscount.toString() : '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetForm() {
    setEditingInvoiceId(null);
    setOldInvoiceItems([]);
    setOldInvoiceData(null);
    setSelectedProducts([]);
    setCustomerType('walk-in');
    setWalkInName('عميل فوري');
    setSelectedCustomer('');
    setCustomerSearch('');
    setCustomerDropdownOpen(false);
    setDiscountAmount('');
    setPaymentType('cash');
  }

  function handleSaveInvoice(e) {
    e.preventDefault();
    if (selectedProducts.length === 0) {
      showToast('⚠️ الرجاء إضافة منتج واحد على الأقل!', 'error');
      return;
    }
    if (customerType === 'registered' && !selectedCustomer) {
      showToast('⚠️ الرجاء اختيار العميل من القائمة!', 'error');
      return;
    }
    if (!invoiceSalesAgentId) {
      showToast(customerType === 'walk-in'
        ? '⚠️ لم يتم العثور على مندوب "المصنع" لإسناد البيع الفوري إليه.'
        : '⚠️ العميل المحدد ليس له مندوب مسجل بعد.', 'error');
      return;
    }
    if (paymentType === 'credit' && customerType === 'walk-in') {
      showToast('⚠️ البيع الآجل مخصص للعملاء المسجلين فقط لضمان تسجيل المديونية!', 'error');
      return;
    }

    for (const prod of selectedProducts) {
      if (prod.itemType === 'material') {
        const material = materials.find((item) => item.id === prod.materialId);
        if (!material) {
          showToast(`⚠️ الخامة "${prod.name}" غير موجودة في المخزون.`, 'error');
          return;
        }
        continue;
      }
    }

    for (const prod of selectedProducts) {
      if (prod.itemType === 'material') continue;
      const prodRecipe = allRecipes.filter(r => (r.product_name || r.name) === prod.name);
      if (prodRecipe.length === 0) {
        showToast(`⚠️ المنتج "${prod.name}" ليس له تركيبة/وصفة مسجلة، لا يمكن إتمام البيع!`, 'error');
        return;
      }

      const isLegacyTonItem = editingInvoiceId && prod.bag_count == null;
      if (isLegacyTonItem) continue;

      if (getRecipeBagWeightKg(prodRecipe) === null) {
        showToast(`لا يمكن حفظ الفاتورة: وزن شيكارة المنتج "${prod.name}" مفقود أو غير صالح أو غير موحّد في سطور التركيبة.`, 'error');
        return;
      }

      const bagCount = Number(prod.bag_count);
      const bagWeightKg = Number(prod.bag_weight_kg);
      if (!Number.isSafeInteger(bagCount) || bagCount <= 0) {
        showToast(`أدخل عدد شكاير صحيحًا وموجبًا للمنتج "${prod.name}".`, 'error');
        return;
      }
      if (!Number.isFinite(bagWeightKg) || bagWeightKg <= 0) {
        showToast(`وزن الشيكارة للمنتج "${prod.name}" غير صالح. حدّث بيانات المنتج أولًا.`, 'error');
        return;
      }

      const expectedQuantity = roundQuantity((bagCount * bagWeightKg) / 1000);
      if (!Number.isFinite(Number(prod.qty)) || Number(prod.qty) <= 0 || roundQuantity(prod.qty) !== expectedQuantity) {
        showToast(`كمية الطن للمنتج "${prod.name}" غير متوافقة مع عدد الشكاير ووزنها. أعد إدخال العدد.`, 'error');
        return;
      }
    }

    const title = editingInvoiceId ? 'تأكيد تعديل الفاتورة' : 'تأكيد إصدار الفاتورة';
    const invoiceActionMessage = editingInvoiceId
      ? `هل تريد حفظ التعديلات على الفاتورة (${paymentType === 'credit' ? 'آجل' : 'كاش'}) بالقيمة (${netTotal.toLocaleString()} ج.م) وتحديث المخازن وحساب العميل؟`
      : `هل أنت متأكد من حفظ الفاتورة (${paymentType === 'credit' ? 'آجل وتسجيل مديونية على العميل' : 'كاش'}) بقيمة صافية (${netTotal.toLocaleString()} ج.م)؟`;
    const bagItemsSummary = selectedProducts
      .filter((item) => item.itemType !== 'material' && hasValidBagDetails(item))
      .map((item) => {
        const totalKg = Number(item.bag_count) * Number(item.bag_weight_kg);
        const quantityTons = Number(item.qty);
        const unitPrice = Number(item.price || 0);
        return `${item.name}: ${item.bag_count} × ${formatQuantity(item.bag_weight_kg)} كجم = ${formatQuantity(totalKg)} كجم = ${formatQuantity(quantityTons)} طن؛ ${unitPrice.toLocaleString()} ج.م/طن × ${formatQuantity(quantityTons)} طن = ${roundMoney(unitPrice * quantityTons).toLocaleString()} ج.م`;
      })
      .join('\n');
    const message = bagItemsSummary ? `${invoiceActionMessage}\n\n${bagItemsSummary}` : invoiceActionMessage;

    setConfirmModal({
      show: true,
      title,
      message,
      onConfirm: () => {
        setConfirmModal({ show: false });
        saveInvoiceMutation.mutate();
      }
    });
  }

  const filteredInvoices = salesInvoices.filter(inv => {
    const matchesName = inv.customer_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        inv.invoice_number?.toLowerCase().includes(searchTerm.toLowerCase());
    
    if (!matchesName) return false;

    if (startDate || endDate) {
      const invDate = new Date(inv.created).toISOString().split('T')[0];
      if (startDate && invDate < startDate) return false;
      if (endDate && invDate > endDate) return false;
    }

    return true;
  });

  const filteredLogs = invoiceLogs.filter(log => {
    const matchesLog = log.invoice_number?.toLowerCase().includes(logSearchTerm.toLowerCase()) ||
                       log.action_type?.toLowerCase().includes(logSearchTerm.toLowerCase()) ||
                       log.details?.toLowerCase().includes(logSearchTerm.toLowerCase());

    if (!matchesLog) return false;

    if (logStartDate || logEndDate) {
      const logDate = new Date(log.created).toISOString().split('T')[0];
      if (logStartDate && logDate < logStartDate) return false;
      if (logEndDate && logDate > logEndDate) return false;
    }

    return true;
  });

  const totalSalesAmount = filteredInvoices.reduce((sum, inv) => sum + Number(inv.total_amount || 0), 0);
  const totalDiscountsAmount = filteredInvoices.reduce((sum, inv) => {
    const invDiscount = inv.discount !== undefined ? inv.discount : (inv.discount_amount || 0);
    return sum + Number(invDiscount || 0);
  }, 0);

  const parseLogDetails = (detailsStr) => {
    try {
      const parsed = JSON.parse(detailsStr);
      return parsed;
    } catch {
      return { message: detailsStr, items: [] };
    }
  };

  const getInvoicePreviousBalance = (invoice) => {
    if (invoice.previous_balance !== undefined && invoice.previous_balance !== null) {
      return Number(invoice.previous_balance || 0);
    }

    const customer = clientsList.find((client) => (
      client?.name && invoice?.customer_name &&
      normalizeCustomerName(client.name) === normalizeCustomerName(invoice.customer_name)
    ));
    const currentBalance = Number(customer?.balance ?? customer?.debt ?? customer?.total_debt ?? 0);
    const invoiceDate = new Date(invoice.created || 0).getTime();
    const debtFromInvoiceAndLater = salesInvoices
      .filter((sale) => (
        sale.customer_name === invoice.customer_name &&
        ['credit', 'آجل', 'اجل'].includes(sale.payment_type) &&
        new Date(sale.created || 0).getTime() >= invoiceDate
      ))
      .reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);

    return Math.max(0, currentBalance - debtFromInvoiceAndLater);
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8 relative" dir="rtl">
      
      {toast.show && (
        <div className={`fixed top-5 left-5 z-50 px-5 py-3 rounded-2xl shadow-2xl text-white font-bold text-sm flex items-center gap-3 transition-all animate-bounce ${
          toast.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'
        }`}>
          <span>{toast.message}</span>
        </div>
      )}

      {confirmModal.show && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center">
            <h3 className="text-lg font-black text-gray-900">{confirmModal.title}</h3>
            <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line max-h-[60vh] overflow-y-auto">{confirmModal.message}</p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                onClick={confirmModal.onConfirm}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-2xl font-bold text-xs shadow-md transition"
              >
                تأكيد
              </button>
              <button
                onClick={() => setConfirmModal({ show: false })}
                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-2xl font-bold text-xs transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {viewInvoiceModal.show && viewInvoiceModal.invoice && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div ref={invoicePrintRef} className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-6 border border-gray-100 animate-in fade-in zoom-in max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-lg font-black text-gray-900">📄 تفاصيل الفاتورة: {viewInvoiceModal.invoice.invoice_number || viewInvoiceModal.invoice.id.slice(-6)}</h3>
              <button 
                onClick={() => setViewInvoiceModal({ show: false, invoice: null })}
                className="text-gray-400 hover:text-gray-700 font-bold text-base bg-gray-100 w-8 h-8 rounded-full flex items-center justify-center transition"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between bg-gray-50 p-3 rounded-2xl">
                <span className="text-gray-500">اسم العميل:</span>
                <span className="font-bold text-gray-800">{viewInvoiceModal.invoice.customer_name}</span>
              </div>
              <div className="flex justify-between bg-gray-50 p-3 rounded-2xl">
                <span className="text-gray-500">نوع العميل:</span>
                <span className="font-bold text-gray-800">{viewInvoiceModal.invoice.customer_type === 'walk-in' ? 'عميل فوري' : 'عميل مسجل'}</span>
              </div>
              {(() => {
                const modalPreviousBalance = getInvoicePreviousBalance(viewInvoiceModal.invoice);

                return (
                  <div className="space-y-2">
                    <div className="flex justify-between bg-red-50 p-3 rounded-2xl border border-red-200">
                      <span className="text-red-600 font-bold">💳 الحساب السابق:</span>
                      <span className="font-bold text-red-700">{modalPreviousBalance.toLocaleString()} ج.م</span>
                    </div>
                    <div className="flex justify-between bg-amber-50 p-3 rounded-2xl border border-amber-200">
                      <span className="text-amber-700 font-bold">📊 إجمالي المديونية:</span>
                      <span className="font-bold text-amber-800">{roundMoney(modalPreviousBalance + Number(viewInvoiceModal.invoice.total_amount || 0)).toLocaleString()} ج.م</span>
                    </div>
                  </div>
                );
              })()}
              <div className="flex justify-between bg-gray-50 p-3 rounded-2xl">
                <span className="text-gray-500">طريقة الدفع:</span>
                <span className={`font-bold px-2 py-0.5 rounded-lg text-white ${viewInvoiceModal.invoice.payment_type === 'credit' ? 'bg-amber-600' : 'bg-emerald-600'}`}>
                  {viewInvoiceModal.invoice.payment_type === 'credit' ? '⏳ آجل (على الحساب)' : '💵 كاش'}
                </span>
              </div>
              <div className="flex justify-between bg-gray-50 p-3 rounded-2xl">
                <span className="text-gray-500">تاريخ الإصدار:</span>
                <span className="font-bold text-gray-800">{new Date(viewInvoiceModal.invoice.created).toLocaleString('ar-EG')}</span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-black text-gray-700 mb-2">المنتجات المطلوبة:</h4>
              <div className="border border-gray-200 rounded-2xl overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-gray-100 text-gray-600">
                    <tr>
                      <th className="p-2.5">المنتج</th>
                      <th className="p-2.5">السعر</th>
                      <th className="p-2.5">الكمية / الشكاير</th>
                      <th className="p-2.5">ملاحظة</th>
                      <th className="p-2.5">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {Array.isArray(viewInvoiceModal.invoice.items) && viewInvoiceModal.invoice.items.map((it, i) => {
                      const quantity = Number(it.qty || 0);
                      const price = Number(it.price || 0);
                      const safeQuantity = Number.isFinite(quantity) ? quantity : 0;
                      const safePrice = Number.isFinite(price) ? price : 0;
                      const hasBagDetails = hasValidBagDetails(it);
                      const quantityText = hasBagDetails
                        ? `${it.bag_count} × ${formatQuantity(it.bag_weight_kg)} كجم = ${formatQuantity(Number(it.bag_count) * Number(it.bag_weight_kg))} كجم = ${formatQuantity(safeQuantity)} طن`
                        : it.itemType === 'material'
                          ? formatQuantity(safeQuantity)
                          : `${formatQuantity(safeQuantity)} طن`;
                      return (
                        <tr key={i}>
                          <td className="p-2.5 font-bold text-gray-800">{it.name}</td>
                          <td className="p-2.5 text-gray-600">
                            {safePrice.toLocaleString()} {it.itemType === 'material' ? 'ج.م/وحدة' : 'ج.م/طن'}
                          </td>
                          <td className="p-2.5 text-gray-600 font-bold">{quantityText}</td>
                          <td className="p-2.5 text-gray-500">{it.note || '-'}</td>
                          <td className="p-2.5 font-bold text-emerald-600">{roundMoney(safePrice * safeQuantity).toLocaleString()} ج.م</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-gray-50 p-4 rounded-2xl space-y-2 text-xs border border-gray-200/60">
              <div className="flex justify-between text-gray-600">
                <span>إجمالي المنتجات:</span>
                <span className="font-bold">{roundMoney(viewInvoiceModal.invoice.sub_total || 0).toLocaleString()} ج.م</span>
              </div>
              {Number(viewInvoiceModal.invoice.discount !== undefined ? viewInvoiceModal.invoice.discount : (viewInvoiceModal.invoice.discount_amount || 0)) > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>الخصم المطبق:</span>
                  <span className="font-bold">- {roundMoney(viewInvoiceModal.invoice.discount !== undefined ? viewInvoiceModal.invoice.discount : (viewInvoiceModal.invoice.discount_amount || 0)).toLocaleString()} ج.م</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t text-emerald-800 font-black text-sm">
                <span>الصافي النهائي:</span>
                <span>{roundMoney(viewInvoiceModal.invoice.total_amount || 0).toLocaleString()} ج.م</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={printInvoice}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md transition"
              >
                🖨️ طباعة الفاتورة
              </button>
              <button
                onClick={() => setViewInvoiceModal({ show: false, invoice: null })}
                className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold text-xs rounded-xl transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {viewLogModal.show && viewLogModal.log && (() => {
        const detailsData = parseLogDetails(viewLogModal.log.details);
        const isEditAction = viewLogModal.log.action_type === 'تعديل';

        return (
          <div className="fixed inset-0 bg-black/65 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-6 max-w-2xl w-full shadow-2xl space-y-6 border border-gray-100 animate-in fade-in zoom-in max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center border-b pb-3">
                <h3 className="text-lg font-black text-gray-900">
                  📋 تفاصيل السجل ({viewLogModal.log.action_type}) - فاتورة: {viewLogModal.log.invoice_number}
                </h3>
                <button 
                  onClick={() => setViewLogModal({ show: false, log: null })}
                  className="text-gray-400 hover:text-gray-700 font-bold text-base bg-gray-100 w-8 h-8 rounded-full flex items-center justify-center transition"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between bg-gray-50 p-3 rounded-2xl">
                  <span className="text-gray-500">نوع الحركة:</span>
                  <span className={`font-bold px-2.5 py-1 rounded-xl text-white ${
                    viewLogModal.log.action_type === 'حذف' ? 'bg-red-500' : 'bg-amber-500'
                  }`}>
                    {viewLogModal.log.action_type}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold text-gray-400">عدد فواتير البيع</p>
        <h2 className="mt-1 text-xl font-black text-blue-600">
          {loadingInvoices ? 'جاري التحميل...' : `${salesInvoices.length} فاتورة`}
        </h2>
      </div>

      {/* قسم إنشاء أو تعديل الفاتورة */}
      <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-100 space-y-6">
        <div className="flex justify-between items-center border-b pb-4">
          <h2 className="text-xl font-black text-gray-800">
            {editingInvoiceId ? '✏️ تعديل فاتورة بيع' : '🧾 إصدار فاتورة بيع جديدة'}
          </h2>
          {editingInvoiceId && (
            <button
              onClick={resetForm}
              className="px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition"
            >
              إلغاء التعديل
            </button>
          )}
        </div>

        <form onSubmit={handleSaveInvoice} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2">نوع العميل:</label>
              <select
                value={customerType}
                onChange={(e) => {
                  setCustomerType(e.target.value);
                  if (e.target.value === 'walk-in') {
                    setSelectedCustomer('');
                    setCustomerSearch('');
                    setCustomerDropdownOpen(false);
                  } else {
                    setWalkInName('عميل فوري');
                  }
                }}
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="walk-in">عميل فوري</option>
                <option value="registered">عميل مسجل</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2">المندوب:</label>
              <select
                value={invoiceSalesAgentId}
                disabled
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">-- اختر المندوب --</option>
                {salesAgents.map((agent) => (
                  <option key={agent.id} value={agent.id}>{agent.name}</option>
                ))}
              </select>
            </div>

            {customerType === 'walk-in' ? (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-2">اسم العميل الفوري:</label>
                <input
                  type="text"
                  value={walkInName}
                  onChange={(e) => setWalkInName(e.target.value)}
                  placeholder="عميل فوري"
                  className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-2">اختر العميل المسجل:</label>
                <div className="relative">
                  <input
                    type="text"
                    value={customerDropdownOpen ? customerSearch : selectedCustomerName}
                    onFocus={() => { setCustomerSearch(''); setCustomerDropdownOpen(true); }}
                    onChange={(e) => { setCustomerSearch(e.target.value); setSelectedCustomer(''); setCustomerDropdownOpen(true); }}
                    placeholder="ابحث عن اسم العميل..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {customerDropdownOpen && (
                    <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl">
                      {filteredCustomers.length ? filteredCustomers.map(customer => (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() => { setSelectedCustomer(customer.id); setCustomerSearch(customer.name || ''); setCustomerDropdownOpen(false); }}
                          className="block w-full px-4 py-2.5 text-right text-xs font-bold hover:bg-emerald-50"
                        >
                          <span className="block">{customer.name}</span>
                          <span className="block text-[10px] font-normal text-emerald-700">المندوب: {customer.sales_agent_name || salesAgents.find((agent) => agent.id === customer.sales_agent_id)?.name || 'غير محدد'}</span>
                        </button>
                      )) : <p className="p-3 text-xs text-gray-400">لا يوجد عميل بهذا الاسم.</p>}
                    </div>
                  )}
                </div>
                {selectedCustomer && (
                  <p className="mt-1 text-[10px] font-bold text-emerald-700">المندوب المسؤول: {selectedCustomerAgentName || 'غير محدد'}</p>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2">طريقة الدفع:</label>
              <select
                value={paymentType}
                onChange={(e) => handlePaymentTypeChange(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="cash">💵 كاش (نقدي)</option>
                <option value="credit">⏳ آجل (على الحساب)</option>
              </select>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block text-xs font-bold text-gray-700">إضافة أصناف للفاتورة:</label>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="relative">
                <label className="mb-1 block text-[10px] font-bold text-emerald-800">المنتجات</label>
                <input
                  type="search"
                  value={productSearch}
                  onFocus={() => setProductDropdownOpen(true)}
                  onChange={(event) => {
                    setProductSearch(event.target.value);
                    setProductDropdownOpen(true);
                  }}
                  placeholder="ابحث عن اسم المنتج..."
                  className="w-full rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {productDropdownOpen && (
                  <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-emerald-200 bg-white shadow-xl">
                    {filteredProducts.length ? filteredProducts.map((productName) => (
                      <button
                        key={productName}
                        type="button"
                        onClick={() => {
                          handleAddProduct(productName);
                          setProductSearch('');
                          setProductDropdownOpen(false);
                        }}
                        className="block w-full px-4 py-2.5 text-right text-xs font-bold text-gray-800 hover:bg-emerald-50"
                      >
                        {productName}
                        <span className="font-normal text-emerald-700">
                          {' '}({getProductPrice(productName).toLocaleString()} ج.م/طن
                          {' · وزن الشيكارة: '}
                          {uniqueProductsMap[productName]?.bagWeightKg == null
                            ? 'غير مسجل أو غير موحّد'
                            : `${formatQuantity(uniqueProductsMap[productName].bagWeightKg)} كجم`})
                        </span>
                      </button>
                    )) : <p className="p-3 text-xs text-gray-400">لا يوجد منتج بهذا الاسم.</p>}
                  </div>
                )}
              </div>
              <div className="relative">
                <label className="mb-1 block text-[10px] font-bold text-amber-800">الخامات</label>
                <input
                  type="search"
                  value={materialSearch}
                  onFocus={() => setMaterialDropdownOpen(true)}
                  onChange={(event) => {
                    setMaterialSearch(event.target.value);
                    setMaterialDropdownOpen(true);
                  }}
                  placeholder="ابحث عن اسم الخامة..."
                  className="w-full rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-800 outline-none focus:ring-2 focus:ring-amber-500"
                />
                {materialDropdownOpen && (
                  <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-amber-200 bg-white shadow-xl">
                    {filteredMaterials.length ? filteredMaterials.map((materialName) => {
                      const material = uniqueMaterialsMap[materialName];
                      return (
                        <button
                          key={material.id}
                          type="button"
                          onClick={() => {
                            handleAddMaterial(materialName);
                            setMaterialSearch('');
                            setMaterialDropdownOpen(false);
                          }}
                          className="block w-full px-4 py-2.5 text-right text-xs font-bold text-gray-800 hover:bg-amber-50"
                        >
                          {materialName} <span className="font-normal text-amber-700">({material.price} ج.م - متاح {material.stock})</span>
                        </button>
                      );
                    }) : <p className="p-3 text-xs text-gray-400">لا توجد خامة بهذا الاسم.</p>}
                  </div>
                )}
              </div>
            </div>
          </div>

          {selectedProducts.length > 0 && (
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <table className="w-full text-right text-xs">
                <thead className="bg-gray-100 text-gray-600">
                  <tr>
                    <th className="p-3">المنتج</th>
                    <th className="p-3">{paymentType === 'cash' ? 'سعر الكاش' : 'سعر الآجل'}</th>
                    <th className="p-3">عدد الشكاير / الكمية</th>
                    <th className="p-3">ملاحظة</th>
                    <th className="p-3">الإجمالي</th>
                    <th className="p-3 text-center">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {selectedProducts.map((p, index) => {
                    const itemKey = p.itemKey || p.name;
                    const isLegacyTonItem = editingInvoiceId && p.itemType !== 'material' && p.bag_count == null;
                    const isBagProduct = p.itemType !== 'material' && !isLegacyTonItem;
                    const hasValidWeight = Number.isFinite(Number(p.bag_weight_kg)) && Number(p.bag_weight_kg) > 0;
                    const hasValidBagCount = Number.isSafeInteger(Number(p.bag_count)) && Number(p.bag_count) > 0;
                    const lineTotal = roundMoney(Number(p.price || 0) * Number(p.qty || 0));
                    return (
                    <tr key={itemKey || index}>
                      <td className="p-3 font-bold text-gray-800">
                        {p.itemType === 'material' ? 'خامة: ' : 'منتج: '}{p.name}
                        {isBagProduct && (
                          <span className={`mt-1 block text-[10px] ${hasValidWeight ? 'font-normal text-gray-500' : 'font-bold text-red-600'}`}>
                            {hasValidWeight
                              ? `وزن الشيكارة: ${formatQuantity(p.bag_weight_kg)} كجم`
                              : 'وزن الشيكارة غير مسجل أو غير صالح أو غير موحّد'}
                          </span>
                        )}
                        {isLegacyTonItem && (
                          <span className="mt-1 block text-[10px] font-normal text-gray-500">فاتورة قديمة - الكمية بالطن</span>
                        )}
                      </td>
                      <td className="p-3 text-gray-600">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={p.price ?? ''}
                          onChange={(e) => handlePriceChange(itemKey, e.target.value)}
                          className="w-24 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1 text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <span className="mt-1 block text-center text-[10px] text-gray-500">
                          {p.itemType === 'material' ? 'ج.م/وحدة' : 'ج.م/طن'}
                        </span>
                      </td>
                      <td className="p-3">
                        {isBagProduct ? (
                          <>
                            <input
                              type="number"
                              step="1"
                              min="1"
                              value={p.bag_count ?? ''}
                              onChange={(e) => handleBagCountChange(itemKey, e.target.value)}
                              aria-label={`عدد شكاير ${p.name}`}
                              className="w-20 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1 text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            {hasValidBagCount && hasValidWeight ? (
                              <span className="mt-1 block text-[10px] leading-relaxed text-gray-600">
                                {p.bag_count} × {formatQuantity(p.bag_weight_kg)} كجم = {formatQuantity(Number(p.bag_count) * Number(p.bag_weight_kg))} كجم = {formatQuantity(p.qty)} طن
                              </span>
                            ) : (
                              <span className="mt-1 block text-[10px] text-red-600">
                                {hasValidWeight ? 'أدخل عدد شكاير صحيحًا وموجبًا' : 'لا يمكن حساب كمية الطن قبل تسجيل وزن صالح'}
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <input
                              type="number"
                              step={p.itemType === 'material' ? 'any' : '0.001'}
                              min={p.itemType === 'material' ? '0.0001' : '0.001'}
                              value={p.qty}
                              onChange={(e) => handleQtyChange(itemKey, e.target.value)}
                              className="w-20 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1 text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            {isLegacyTonItem && <span className="mr-1 text-[10px] text-gray-500">طن</span>}
                          </>
                        )}
                      </td>
                      <td className="p-3">
                        <input
                          type="text"
                          value={p.note || ''}
                          onChange={(e) => handleItemNoteChange(itemKey, e.target.value)}
                          placeholder="اكتب ملاحظة..."
                          className="w-36 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="p-3 font-bold text-emerald-600">
                        {lineTotal.toLocaleString()} ج.م
                        {isBagProduct && hasValidBagCount && hasValidWeight && (
                          <span className="mt-1 block text-[10px] font-normal text-gray-500">
                            سعر الطن × {formatQuantity(p.qty)} طن
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveProduct(itemKey)}
                          className="text-red-500 hover:text-red-700 font-bold bg-red-50 w-7 h-7 rounded-xl flex items-center justify-center mx-auto transition"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2">مبلغ الخصم (إن وجد):</label>
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
              
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                placeholder="0"
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="bg-gray-50 p-4 rounded-2xl border border-gray-200/60 space-y-1 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>الإجمالي الفرعي:</span>
                <span className="font-bold">{subTotal.toLocaleString()} ج.م</span>
              </div>
              <div className="flex justify-between text-red-600">
                <span>الخصم:</span>
                <span className="font-bold">- {discount.toLocaleString()} ج.م</span>
              </div>
              <div className="flex justify-between pt-2 border-t text-emerald-800 font-black text-sm">
                <span>الصافي النهائي:</span>
                <span>{netTotal.toLocaleString()} ج.م</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saveInvoiceMutation.isPending}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-2xl shadow-lg transition flex items-center gap-2"
            >
              {saveInvoiceMutation.isPending ? 'جاري الحفظ...' : (editingInvoiceId ? '💾 حفظ تعديلات الفاتورة' : '🚀 إصدار وحفظ الفاتورة')}
            </button>
          </div>
        </form>
      </div>

      {/* قسم عرض سجل الفواتير */}
      <div ref={salesHistoryPrintRef} className={`sales-history-print-area bg-white p-6 rounded-3xl shadow-xl border border-gray-100 space-y-6 ${isSalesHistoryExpanded ? 'sales-history-expanded fixed inset-0 z-40 overflow-auto rounded-none' : ''}`}>
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-b pb-4">
          <h2 className="text-xl font-black text-gray-800">📋 سجل فواتير المبيعات</h2>
          <div className="flex flex-wrap gap-2 items-center w-full md:w-auto">
            <div className="flex flex-wrap gap-3 w-full md:w-auto print:hidden">
            <input
              type="text"
              placeholder="بحث برقم الفاتورة أو العميل..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            </div>
            {isSalesHistoryExpanded && (
              <button type="button" onClick={printSalesHistory} className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-bold print:hidden">
                🖨️ طباعة السجل
              </button>
            )}
            <button type="button" onClick={() => setIsSalesHistoryExpanded((expanded) => !expanded)} className="bg-gray-900 text-white px-4 py-2 rounded-xl text-xs font-bold print:hidden">
              {isSalesHistoryExpanded ? 'إغلاق السجل' : 'عرض السجل'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-100 flex justify-between items-center">
            <span className="text-emerald-700 font-bold text-xs">إجمالي المبيعات المحققة:</span>
            <span className="text-emerald-900 font-black text-base">{totalSalesAmount.toLocaleString()} ج.م</span>
          </div> */}
          <div className="bg-red-50 p-4 rounded-2xl border border-red-100 flex justify-between items-center">
            <span className="text-red-700 font-bold text-xs">إجمالي الخصومات الممنوحة:</span>
            <span className="text-red-900 font-black text-base">{totalDiscountsAmount.toLocaleString()} ج.م</span>
          </div>
        </div>

        {loadingInvoices ? (
          <p className="text-center text-xs text-gray-500 py-6">جاري تحميل الفواتير...</p>
        ) : filteredInvoices.length === 0 ? (
          <p className="text-center text-xs text-gray-500 py-6">لا توجد فواتير مطابقة للبحث.</p>
        ) : (
          <div className="border border-gray-200 rounded-2xl overflow-hidden">
            <table className="w-full text-right text-xs">
              <thead className="bg-gray-100 text-gray-600">
                <tr>
                  <th className="p-3">رقم الفاتورة</th>
                  <th className="p-3">اسم العميل</th>
                  <th className="p-3">الحساب السابق</th>
                  <th className="p-3">إجمالي المديونية</th>
                  <th className="p-3">الإجمالي الفرعي</th>
                  <th className="p-3">الخصم</th>
                  <th className="p-3">الصافي النهائي</th>
                  <th className="p-3">طريقة الدفع</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3 text-center print:hidden">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredInvoices.map((inv) => {
                  const isReturned = isInvoiceFullyReturned(inv);
                  const isPartiallyReturned = inv.status === 'مرتجع جزئي';
                  const isClosed = isReturned || isPartiallyReturned;
                  const invDiscount = roundMoney(inv.discount !== undefined ? inv.discount : (inv.discount_amount || 0));
                  const invSubTotal = (inv.sub_total !== undefined && inv.sub_total !== null && inv.sub_total !== 0) 
                    ? roundMoney(inv.sub_total) 
                    : roundMoney(Array.isArray(inv.items) ? inv.items.reduce((s, item) => s + (Number(item.price || 0) * Number(item.qty || 0)), 0) : 0);

                  const previousBalance = getInvoicePreviousBalance(inv);
                  const totalDebt = roundMoney(previousBalance + Number(inv.total_amount || 0));

                  return (
                    <tr key={inv.id} className="hover:bg-gray-50/50 transition">
                      <td className="p-3 font-bold text-gray-800">{inv.invoice_number || inv.id.slice(-6)}</td>
                      <td className="p-3 text-gray-700">{inv.customer_name}</td>
                      <td className={`p-3 font-bold ${previousBalance > 0 ? 'text-red-600 dark:text-red-300' : 'text-emerald-600 dark:text-emerald-300'}`}>
                        {previousBalance > 0 ? '💳 ' + previousBalance.toLocaleString() + ' جنيه' : 'نظيف'}
                      </td>
                      <td className="p-3 font-bold text-amber-700">{totalDebt.toLocaleString()} جنيه</td>
                      <td className="p-3 text-gray-600">{invSubTotal.toLocaleString()} ج.م</td>
                      <td className="p-3 font-bold text-red-600">
                        {invDiscount > 0 ? `- ${invDiscount.toLocaleString()} ج.م` : '0 ج.م'}
                      </td>
                      <td className="p-3 font-bold text-emerald-600">{roundMoney(inv.total_amount || 0).toLocaleString()} ج.م</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-xl text-white text-[10px] ${isReturned || isPartiallyReturned ? 'bg-red-600' : inv.payment_type === 'credit' ? 'bg-amber-600' : 'bg-emerald-600'}`}>
                          {isReturned ? 'مرتجع' : isPartiallyReturned ? 'مرتجع جزئي' : inv.payment_type === 'credit' ? 'آجل' : 'كاش'}
                        </span>
                      </td>
                      <td className="p-3 text-gray-500">{new Date(inv.created).toLocaleDateString('ar-EG')}</td>
                      <td className="p-3 text-center space-x-2 space-x-reverse print:hidden">
                        <button
                          onClick={() => setViewInvoiceModal({ show: true, invoice: inv })}
                          className="px-2.5 py-1 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-xl font-bold transition"
                        >
                          عرض
                        </button>
                        <button
                          onClick={() => handleEditClick(inv)}
                          disabled={isClosed}
                          className="px-2.5 py-1 bg-amber-50 text-amber-600 hover:bg-amber-100 rounded-xl font-bold transition"
                        >
                          تعديل
                        </button>
                        <button
                          disabled={isClosed}
                          onClick={() => {
                            setConfirmModal({
                              show: true,
                              title: 'تأكيد الحذف',
                              message: `هل أنت متأكد من حذف فاتورة العميل (${inv.customer_name})؟`,
                              onConfirm: () => {
                                setConfirmModal({ show: false });
                                deleteInvoiceMutation.mutate(inv);
                              }
                            });
                          }}
                          className="px-2.5 py-1 bg-red-50 text-red-600 hover:bg-red-100 rounded-xl font-bold transition disabled:opacity-50"
                        >
                          حذف
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* قسم سجل التعديلات والحذف
      <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-100 space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-b pb-4">
          <h2 className="text-xl font-black text-gray-800">📜 سجل الحركات (التعديل والحذف)</h2>
          <div className="flex flex-wrap gap-3 w-full md:w-auto">
            <input
              type="text"
              placeholder="بحث في السجل..."
              value={logSearchTerm}
              onChange={(e) => setLogSearchTerm(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="date"
              value={logStartDate}
              onChange={(e) => setLogStartDate(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="date"
              value={logEndDate}
              onChange={(e) => setLogEndDate(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-2xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {loadingLogs ? (
          <p className="text-center text-xs text-gray-500 py-6">جاري تحميل السجلات...</p>
        ) : filteredLogs.length === 0 ? (
          <p className="text-center text-xs text-gray-500 py-6">لا توجد سجلات مطابقة.</p>
        ) : (
          <div className="border border-gray-200 rounded-2xl overflow-hidden">
            <table className="w-full text-right text-xs">
              <thead className="bg-gray-100 text-gray-600">
                <tr>
                  <th className="p-3">نوع الحركة</th>
                  <th className="p-3">رقم الفاتورة</th>
                  <th className="p-3">المستخدم</th>
                  <th className="p-3">التفاصيل</th>
                  <th className="p-3">التاريخ والوقت</th>
                  <th className="p-3 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredLogs.map((log) => {
                  const detailsData = parseLogDetails(log.details);
                  return (
                    <tr key={log.id} className="hover:bg-gray-50/50 transition">
                      <td className="p-3">
                        <span className={`px-2.5 py-1 rounded-xl text-white font-bold text-[10px] ${
                          log.action_type === 'حذف' ? 'bg-red-500' : 'bg-amber-500'
                        }`}>
                          {log.action_type}
                        </span>
                      </td>
                      <td className="p-3 font-bold text-gray-800">{log.invoice_number}</td>
                      <td className="p-3 text-gray-600">{log.actor_name}</td>
                      <td className="p-3 text-gray-700 max-w-xs truncate">{detailsData.message || log.details}</td>
                      <td className="p-3 text-gray-500">{new Date(log.created).toLocaleString('ar-EG')}</td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => setViewLogModal({ show: true, log })}
                          className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold transition"
                        >
                          عرض
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div> */}

    </div>
  );
}





