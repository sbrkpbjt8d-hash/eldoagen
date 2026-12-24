'use client';
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { pb } from '../../lib/pocketbase';
import { archiveAndDeleteRecord } from '../../lib/deleted-records';
import { moveToTrash } from '../../lib/moveToTrash';
import { useReactToPrint } from 'react-to-print';
import { isSupplierSettlement } from '../../lib/supplier-transactions';

const EGYPT_TIME_ZONE = 'Africa/Cairo';
const EGYPT_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: EGYPT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const EGYPT_DATE_DISPLAY_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  timeZone: EGYPT_TIME_ZONE,
  dateStyle: 'short',
});
const EGYPT_TIME_DISPLAY_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  timeZone: EGYPT_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
});
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const getEgyptDateKey = (value) => {
  const dateValue = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return dateValue;

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return dateValue.slice(0, 10);

  const parts = EGYPT_DATE_FORMATTER.formatToParts(date);
  const dateParts = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};
const formatEgyptDateTime = (value, created) => {
  const dateValue = String(value || created || '').trim();
  if (!dateValue) return 'غير متاح';

  const dateOnlyMatch = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]00:00:00(?:\.0+)?(?:Z|\+00:00)?)?$/);
  if (dateOnlyMatch) {
    const dateOnly = new Date(Date.UTC(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
      12,
    ));
    const formattedDate = EGYPT_DATE_DISPLAY_FORMATTER.format(dateOnly);
    const createdDate = new Date(String(created || ''));
    return Number.isNaN(createdDate.getTime())
      ? formattedDate
      : `${formattedDate}، ${EGYPT_TIME_DISPLAY_FORMATTER.format(createdDate)}`;
  }

  const date = new Date(dateValue);
  return Number.isNaN(date.getTime())
    ? dateValue
    : date.toLocaleString('ar-EG', { timeZone: EGYPT_TIME_ZONE });
};

export default function TreasuryPage() {
  const queryClient = useQueryClient();

  const [openingBalanceInput, setOpeningBalanceInput] = useState('');
  const [depositBankId, setDepositBankId] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNotes, setDepositNotes] = useState('');
  const [cashDepositFormOpen, setCashDepositFormOpen] = useState(false);
  const [cashDepositAmount, setCashDepositAmount] = useState('');
  const [cashDepositDescription, setCashDepositDescription] = useState('');
  const [cashWithdrawalFormOpen, setCashWithdrawalFormOpen] = useState(false);
  const [cashWithdrawalAmount, setCashWithdrawalAmount] = useState('');
  const [cashWithdrawalReason, setCashWithdrawalReason] = useState('');
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [confirmation, setConfirmation] = useState(null);

  // حالات فلترة السجل بالتاريخ
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState('all');
  const [movementDirectionFilter, setMovementDirectionFilter] = useState('all');
  const [descriptionFilter, setDescriptionFilter] = useState('');
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(false);
  const historyPrintRef = useRef(null);
  const printHistory = useReactToPrint({
    contentRef: historyPrintRef,
    documentTitle: 'سجل الخزنة',
  });

  const currentUser = pb.authStore.model;
  const isAdmin = currentUser?.role === 'admin' || currentUser?.isAdmin === true || currentUser?.email === 'mohamedfrf@icloud.com'; 

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast(prev => ({ ...prev, show: false }));
    }, 4500);
  };

  const requestConfirmation = (message) => new Promise((resolve) => {
    setConfirmation({ message, resolve });
  });

  const closeConfirmation = (value) => {
    confirmation?.resolve(value);
    setConfirmation(null);
  };

  // 1. جلب بيانات الخزنة (للرصيد الافتتاحي فقط)
  const treasuryRecordsQuery = useQuery({
    queryKey: ['treasury'],
    queryFn: () => pb.collection('treasury').getFullList({ sort: '-updated,-created' }),
  });
  const treasuryRecords = treasuryRecordsQuery.data || [];
  const sortedTreasuryRecords = [...treasuryRecords].sort((a, b) => new Date(b.updated || b.created || 0) - new Date(a.updated || a.created || 0));
  const treasury = sortedTreasuryRecords.find((record) => Object.prototype.hasOwnProperty.call(record, 'opening_balance')) || sortedTreasuryRecords[0] || null;
  const hasTreasuryOpeningRecord = treasuryRecords.some((record) => Object.prototype.hasOwnProperty.call(record, 'opening_balance'));
  const openingBalance = hasTreasuryOpeningRecord && treasury ? Number(treasury.opening_balance || 0) : 0;
  const effectiveOpeningBalance = openingBalance;

  const banksQuery = useQuery({
    queryKey: ['banks'],
    queryFn: () => pb.collection('banks').getFullList({ sort: 'name' }),
  });
  const banks = banksQuery.data || [];

  // 2. جلب المصروفات
  const expensesQuery = useQuery({
    queryKey: ['expenses'],
    queryFn: () => pb.collection('expenses').getFullList({
        sort: '-created',
        expand: 'category_id',
      }),
  });
  const expenses = expensesQuery.data || [];

  // 3. جلب جدول العملاء (clientsmoashe) بالكامل
  const { data: clientsList = [] } = useQuery({
    queryKey: ['clientsmoashe'],
    queryFn: async () => {
      return await pb.collection('clientsmoashe').getFullList().catch(() => []);
    },
  });

  // 4. جلب حركات العملاء النقدية الفعلية
  const clientTransactionsQuery = useQuery({
    queryKey: ['client_transactions_treasury'],
    queryFn: () => pb.collection('client_transactions').getFullList({
        filter: '(destination = "treasury" || destination = "خزنة" || destination = "كاش" || destination = "") && type != "opening_balance" && type != "opening"',
        expand: 'client_id',
      }),
  });
  const clientTransactions = clientTransactionsQuery.data || [];

  // 5. جلب حركات الموردين النقدية
  const supplierTransactionsQuery = useQuery({
    queryKey: ['supplier_transactions_treasury'],
    queryFn: () => pb.collection('supplier_transactions').getFullList({
        filter: '(destination = "treasury" || destination = "خزنة" || destination = "كاش" || destination = "") && type != "opening_balance" && type != "opening"',
        expand: 'supplier_id',
      }),
  });
  const supplierTransactions = supplierTransactionsQuery.data || [];

  // 6. جلب فواتير البيع
  const salesInvoicesQuery = useQuery({
    queryKey: ['sales_invoices_treasury'],
    queryFn: () => pb.collection('sales_invoices').getFullList(),
  });
  const salesInvoices = salesInvoicesQuery.data || [];

  const treasuryTransactionsQuery = useQuery({
    queryKey: ['treasury_transactions_treasury'],
    queryFn: () => pb.collection('treasury_transactions').getFullList(),
  });
  const treasuryTransactions = treasuryTransactionsQuery.data || [];

  const treasuryDataQueries = [
    treasuryRecordsQuery,
    expensesQuery,
    clientTransactionsQuery,
    supplierTransactionsQuery,
    salesInvoicesQuery,
    treasuryTransactionsQuery,
  ];
  const isTreasuryDataPending = treasuryDataQueries.some((query) => query.isPending);
  const hasTreasuryDataError = treasuryDataQueries.some((query) => query.isError);
  const ensureTreasuryDataReady = () => {
    if (isTreasuryDataPending) throw new Error('انتظر حتى يكتمل تحميل بيانات الخزنة قبل تنفيذ العملية.');
    if (hasTreasuryDataError) throw new Error('تعذر تحميل بعض بيانات الحركات؛ لم يتم تنفيذ العملية لتجنب رصيد غير صحيح.');
  };
  const ensureBanksDataReady = () => {
    if (banksQuery.isPending || banksQuery.isFetching) throw new Error('انتظر حتى يكتمل تحميل بيانات البنوك قبل تنفيذ العملية.');
    if (banksQuery.isError || !banksQuery.data) throw new Error('تعذر تحميل بيانات البنوك؛ لم يتم تنفيذ العملية.');
  };
  const treasuryBalanceQueryKeys = [
    ['treasury'],
    ['expenses'],
    ['client_transactions_treasury'],
    ['supplier_transactions_treasury'],
    ['sales_invoices_treasury'],
    ['treasury_transactions_treasury'],
  ];
  const serializeRecords = (records) => JSON.stringify(
    (records || [])
      .map((record) => [record.id, record])
      .sort(([leftId], [rightId]) => String(leftId).localeCompare(String(rightId)))
  );
  const ensureLatestBalanceSnapshot = async ({ includeBanks = false } = {}) => {
    ensureTreasuryDataReady();
    if (includeBanks) ensureBanksDataReady();

    const queryKeys = includeBanks
      ? [...treasuryBalanceQueryKeys, ['banks']]
      : treasuryBalanceQueryKeys;
    const previousSnapshots = queryKeys.map((queryKey) => ({
      queryKey,
      snapshot: serializeRecords(queryClient.getQueryData(queryKey)),
    }));

    try {
      await Promise.all(queryKeys.map((queryKey) => queryClient.refetchQueries(
        { queryKey, exact: true },
        { throwOnError: true },
      )));
    } catch (error) {
      throw new Error(`تعذر التحقق من أحدث بيانات الخزنة؛ لم يتم تنفيذ العملية. ${error.message || ''}`.trim());
    }

    const hasChanged = previousSnapshots.some(({ queryKey, snapshot }) => (
      serializeRecords(queryClient.getQueryData(queryKey)) !== snapshot
    ));
    if (hasChanged) {
      throw new Error('تغيرت بيانات الخزنة منذ تحميلها؛ أُوقفت العملية. حدّث الصفحة ثم أعد المحاولة.');
    }
  };
  const withBestEffortRollback = async (operation) => {
    const rollbackSteps = [];
    try {
      return await operation((rollback) => rollbackSteps.push(rollback));
    } catch (error) {
      const rollbackErrors = [];
      for (const rollback of rollbackSteps.reverse()) {
        try {
          await rollback();
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError.message || String(rollbackError));
        }
      }

      if (rollbackErrors.length) {
        throw new Error(`${error.message || String(error)} فشل التراجع عن بعض التغييرات: ${rollbackErrors.join('; ')}`);
      }
      throw error;
    }
  };
  const updateWithRollback = async (collectionName, record, fields, registerRollback) => {
    const previousRecord = await pb.collection(collectionName).getOne(record.id);
    if (serializeRecords([previousRecord]) !== serializeRecords([record])) {
      throw new Error('تغير الرصيد قبل حفظ العملية؛ أُوقفت الكتابة لتجنب استبدال قيمة أحدث.');
    }
    registerRollback(() => pb.collection(collectionName).update(
      previousRecord.id,
      Object.fromEntries(Object.keys(fields).map((field) => [field, previousRecord[field]])),
    ));
    return await pb.collection(collectionName).update(record.id, fields);
  };
  const createWithRollback = async (collectionName, fields, registerRollback) => {
    const record = await pb.collection(collectionName).create(fields);
    registerRollback(() => moveToTrash(pb, collectionName, record.id, {
      displayName: record.title || record.notes || 'حركة خزنة',
      deleteReason: 'تراجع تلقائي بعد فشل عملية الخزنة',
      source: 'automatic_rollback',
      bulkConfirmed: true,
    }));
    return record;
  };
  const createTreasuryTransactionWithServerDate = async (fields, registerRollback) => {
    return await createWithRollback('treasury_transactions', {
      ...fields,
      date: new Date().toISOString(),
    }, registerRollback);
  };

  // Mutation لحفظ الرصيد الافتتاحي
  const saveOpeningBalanceMutation = useMutation({
    mutationFn: async () => withBestEffortRollback(async (registerRollback) => {
      ensureTreasuryDataReady();
      if (!isAdmin) {
        throw new Error('عذراً، غير مسموح لك بتعديل الرصيد الافتتاحي. هذه الصلاحية للأدمن فقط.');
      }

      const val = parseFloat(openingBalanceInput);
      if (isNaN(val)) throw new Error('الرصيد الافتتاحي غير صالح');
      await ensureLatestBalanceSnapshot();

      if (treasury) {
        return await updateWithRollback('treasury', treasury, {
          opening_balance: val,
          balance: roundMoney(currentBalance - openingBalance + val),
        }, registerRollback);
      }
      return await createWithRollback('treasury', {
        opening_balance: val,
        balance: roundMoney(currentBalance - openingBalance + val),
      }, registerRollback);
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['treasury'] });
      showToast('✨ تم حفظ الرصيد الافتتاحي بنجاح!');
    },
    onError: (err) => showToast('❌ خطأ: ' + err.message, 'error'),
  });

  // Mutation لحذف حركة وإرجاع تأثيرها على الأرصدة المرتبطة
  const deleteTransactionMutation = useMutation({
    mutationFn: async ({ id, collectionName, signedAmount }) => withBestEffortRollback(async (registerRollback) => {
      ensureTreasuryDataReady();
      const transaction = collectionName === 'treasury_transactions'
        ? await pb.collection(collectionName).getOne(id)
        : null;
      const movementType = String(transaction?.movement_type || '').toLowerCase();
      const isBankTransferToTreasury = movementType === 'bank_transfer' && String(transaction?.title || '').includes('إلى الخزنة');
      await ensureLatestBalanceSnapshot({
        includeBanks: movementType === 'bank_deposit' || isBankTransferToTreasury,
      });

      if (collectionName === 'treasury_transactions') {
        if (movementType === 'bank_deposit') {
          const bank = banks.find(item => item.id === transaction.bank_id);
          if (!bank) throw new Error('تعذر العثور على البنك المرتبط بالحركة؛ لم يتم حذفها.');
          await updateWithRollback('banks', bank, {
            balance: Math.max(0, Number(bank.balance || 0) - Number(transaction.amount || 0)),
          }, registerRollback);
          if (treasury?.id) {
            await updateWithRollback('treasury', treasury, {
              balance: roundMoney(currentBalance + Number(transaction.amount || 0)),
            }, registerRollback);
          }
        }
        if (isBankTransferToTreasury) {
          const bank = banks.find(item => item.id === transaction.bank_id);
          if (!bank) throw new Error('تعذر العثور على البنك المرتبط بالحركة؛ لم يتم حذفها.');
          await updateWithRollback('banks', bank, {
            balance: roundMoney(Number(bank.balance || 0) + Number(transaction.amount || 0)),
          }, registerRollback);
          if (treasury?.id) {
            await updateWithRollback('treasury', treasury, {
              balance: roundMoney(currentBalance - Number(transaction.amount || 0)),
            }, registerRollback);
          }
        }
        if (movementType === 'cash_deposit' && treasury?.id) {
          await updateWithRollback('treasury', treasury, {
            balance: roundMoney(currentBalance - Number(transaction.amount || 0)),
          }, registerRollback);
        }
        if (
          treasury?.id &&
          Number.isFinite(Number(signedAmount)) &&
          movementType !== 'bank_deposit' &&
          movementType !== 'cash_deposit' &&
          !isBankTransferToTreasury
        ) {
          await updateWithRollback('treasury', treasury, {
            balance: roundMoney(currentBalance - Number(signedAmount)),
          }, registerRollback);
        }
      } else if (treasury?.id && Number.isFinite(Number(signedAmount))) {
        await updateWithRollback('treasury', treasury, {
          balance: roundMoney(currentBalance - Number(signedAmount)),
        }, registerRollback);
      }
      return await archiveAndDeleteRecord(collectionName, id, undefined, { allowNonAdmin: true });
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses'] }),
        queryClient.invalidateQueries({ queryKey: ['client_transactions_treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['supplier_transactions_treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['sales_invoices_treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury_transactions_treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['banks'] }),
      ]);
      showToast('🗑️ تم حذف الحركة بنجاح وتحديث الرصيد!');
    },
    onError: (err) => showToast('❌ فشل الحذف: ' + err.message, 'error'),
  });

  const depositToBankMutation = useMutation({
    mutationFn: async () => withBestEffortRollback(async (registerRollback) => {
      ensureTreasuryDataReady();
      ensureBanksDataReady();
      const amount = Number(depositAmount);
      const bank = banks.find(item => item.id === depositBankId);

      if (!bank) throw new Error('اختر البنك المراد الإيداع فيه.');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('اكتب مبلغ إيداع صحيح.');
      if (amount > currentBalance) throw new Error('مبلغ الإيداع أكبر من رصيد الخزنة.');
      await ensureLatestBalanceSnapshot({ includeBanks: true });

      const actorName = currentUser?.name || currentUser?.email || 'مستخدم النظام';
      const treasuryTargetBalance = roundMoney(currentBalance - amount);
      if (treasury?.id) {
        await updateWithRollback('treasury', treasury, { balance: treasuryTargetBalance }, registerRollback);
      } else {
        await createWithRollback('treasury', {
          opening_balance: 0,
          balance: treasuryTargetBalance,
        }, registerRollback);
      }
      await updateWithRollback('banks', bank, {
        balance: roundMoney(Number(bank.balance || 0) + amount),
        actor_name: actorName,
      }, registerRollback);
      return await createTreasuryTransactionWithServerDate({
        type: 'purchase',
        movement_type: 'bank_deposit',
        source_type: 'treasury',
        bank_id: bank.id,
        amount,
        title: `إيداع من الخزنة إلى البنك: ${bank.name}`,
        notes: depositNotes.trim() || 'إيداع بنكي',
        actor_name: actorName,
      }, registerRollback);
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['banks'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury_transactions_treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury_transactions_banks'] }),
      ]);
      setDepositBankId('');
      setDepositAmount('');
      setDepositNotes('');
      showToast('تم الإيداع وتحديث رصيد الخزنة والبنك وتسجيل الحركة.');
    },
    onError: (err) => showToast('❌ فشل الإيداع: ' + err.message, 'error'),
  });

  const cashDepositMutation = useMutation({
    mutationFn: async () => withBestEffortRollback(async (registerRollback) => {
      ensureTreasuryDataReady();
      const amount = Number(cashDepositAmount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('اكتب مبلغ إيداع صحيح.');
      if (!cashDepositDescription.trim()) throw new Error('اكتب وصف الإيداع.');
      await ensureLatestBalanceSnapshot();

      const actorName = currentUser?.name || currentUser?.email || 'مستخدم النظام';
      const treasuryTargetBalance = roundMoney(currentBalance + amount);
      if (treasury?.id) {
        await updateWithRollback('treasury', treasury, {
          balance: treasuryTargetBalance,
        }, registerRollback);
      } else {
        await createWithRollback('treasury', {
          opening_balance: 0,
          balance: treasuryTargetBalance,
        }, registerRollback);
      }

      return await createTreasuryTransactionWithServerDate({
        type: 'purchase',
        movement_type: 'cash_deposit',
        source_type: 'treasury',
        amount,
        title: cashDepositDescription.trim(),
        notes: cashDepositDescription.trim(),
        actor_name: actorName,
      }, registerRollback);
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury_transactions_treasury'] }),
      ]);
      setCashDepositAmount('');
      setCashDepositDescription('');
      setCashDepositFormOpen(false);
      showToast('تم تسجيل الإيداع وتحديث رصيد الخزنة.');
    },
    onError: (err) => showToast('❌ فشل تسجيل الإيداع: ' + err.message, 'error'),
  });

  const cashWithdrawalMutation = useMutation({
    mutationFn: async () => withBestEffortRollback(async (registerRollback) => {
      ensureTreasuryDataReady();
      const amount = Number(cashWithdrawalAmount);
      const reason = cashWithdrawalReason.trim();
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('اكتب مبلغ سحب صحيح.');
      if (!reason) throw new Error('اكتب سبب السحب.');
      await ensureLatestBalanceSnapshot();

      const actorName = currentUser?.name || currentUser?.email || 'مستخدم النظام';
      const treasuryTargetBalance = roundMoney(currentBalance - amount);
      const transaction = await createTreasuryTransactionWithServerDate({
        type: 'purchase',
        movement_type: 'cash_withdrawal',
        source_type: 'treasury',
        amount,
        title: 'سحب نقدي من الخزنة',
        notes: reason,
        actor_name: actorName,
      }, registerRollback);

      if (treasury?.id) {
        await updateWithRollback('treasury', treasury, { balance: treasuryTargetBalance }, registerRollback);
      } else {
        await createWithRollback('treasury', { opening_balance: 0, balance: treasuryTargetBalance }, registerRollback);
      }

      return transaction;
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['treasury'] }),
        queryClient.invalidateQueries({ queryKey: ['treasury_transactions_treasury'] }),
      ]);
      setCashWithdrawalAmount('');
      setCashWithdrawalReason('');
      setCashWithdrawalFormOpen(false);
      showToast('تم تسجيل السحب وتحديث رصيد الخزنة.');
    },
    onError: (err) => showToast('❌ فشل تسجيل السحب: ' + err.message, 'error'),
  });

  const isAnyActionPending = saveOpeningBalanceMutation.isPending
    || deleteTransactionMutation.isPending
    || depositToBankMutation.isPending
    || cashDepositMutation.isPending
    || cashWithdrawalMutation.isPending;

  // تصفية المصروفات
  const formattedExpenses = expenses
    .filter(exp => {
      if (exp.payment_source === 'client') return false;
      const itemBankId = String(exp.bank_id || '').trim().toLowerCase();
      const itemBank = String(exp.bank || '').trim().toLowerCase();
      const itemNotes = String(exp.notes || '').toLowerCase();
      const categoryName = String(exp.expand?.category_id?.name || '').toLowerCase();

      const isBankExpense = itemBankId !== '' && itemBankId !== 'null' && itemBankId !== 'treasury' && itemBankId !== 'الخزنة';
      const isBankNamed = itemBank !== '' && itemBank !== 'null' && !itemBank.includes('خزن');
      const isBankNote = itemNotes.includes('بنك') || itemNotes.includes('تحويل بنكي') || itemNotes.includes('visa');
      const isBankCategory = categoryName.includes('بنك');

      if (isBankExpense || isBankNamed || isBankNote || isBankCategory) {
        return false;
      }

      return true;
    })
    .map(exp => {
      const expenseDate = exp.date && Number.isFinite(Date.parse(exp.date)) ? exp.date : exp.created;
      return {
        id: exp.id,
        collection: 'expenses',
        date: expenseDate,
        displayDate: expenseDate,
        created: exp.created,
        movementType: 'expense',
        title: exp.expand?.category_id?.name || 'مصروف خزن عام',
        amount: Number(exp.amount || 0),
        signedAmount: -Number(exp.amount || 0),
        notes: exp.notes || '-',
        actor: exp.actor_name || 'غير معروف',
      };
    });

  // تجهيز تحصيلات العملاء
  const formattedClientPayments = clientTransactions
    .filter(tx => {
      const isOpening = String(tx.type || '').toLowerCase().includes('open') || String(tx.notes || '').toLowerCase().includes('افتتاحي');
      const isSettlement = String(tx.notes || '').startsWith('تسوية (');
      if (isOpening || isSettlement || String(tx.type || '').toLowerCase() === 'settlement') return false;

      return true;
    })
    .map(tx => {
      const expandedClient = tx.expand?.client_id;
      
      const clientName = 
        expandedClient?.name || 
        expandedClient?.full_name || 
        tx.client_name || 
        tx.clientName || 
        tx.name || 
        (clientsList.find(c => c.id === tx.client_id || c.id === tx.client || c.id === tx.clientsmoashe))?.name || 
        'عميل غير معروف';

      return {
        id: tx.id,
        collection: 'client_transactions',
        date: tx.date || tx.created,
        created: tx.created,
        movementType: 'client_payment',
        title: `تحصيل نقدي من عميل: ${clientName}`,
        amount: Number(tx.amount || 0),
        signedAmount: Number(tx.amount || 0),
        notes: tx.notes || '-',
        actor: tx.actor_name || 'غير معروف',
      };
    });

  // تجهيز مدفوعات الموردين
  const formattedSupplierPayments = supplierTransactions
    .filter(tx => {
      const isOpening = String(tx.type || '').toLowerCase().includes('open') || String(tx.notes || '').toLowerCase().includes('افتتاحي');
      if (isOpening || isSupplierSettlement(tx)) return false;

      return true;
    })
    .map(tx => {
      const supplierObj = tx.expand?.supplier_id;
      const supplierName = supplierObj?.name || supplierObj?.full_name || supplierObj?.supplier_name || tx.supplier_name || 'مورد غير معروف';

      return {
        id: tx.id,
        collection: 'supplier_transactions',
        date: tx.date || tx.created,
        created: tx.created,
        movementType: 'supplier_payment',
        title: `سداد نقدي لمورد: ${supplierName}`,
        amount: Number(tx.amount || 0),
        signedAmount: -Number(tx.amount || 0),
        notes: tx.notes || '-',
        actor: tx.actor_name || 'غير معروف',
      };
    });

  // تجهيز فواتير البيع الكاش
  const formattedSalesInvoices = salesInvoices
    .filter(inv => {
      if (String(inv.status || '') === 'مرتجع') return false;
      const paymentType = String(inv.payment_type || inv.payment_method || inv.type || '').toLowerCase();
      const isCash = paymentType.includes('cash') || paymentType.includes('كاش') || paymentType.includes('نقدي') || paymentType === '';
      
      if (!isCash) return false;

      return true;
    })
    .map(inv => {
      const customerName = inv.customer_name || inv.client_name || 'عميل نقدي';

      return {
        id: inv.id,
        collection: 'sales_invoices',
        date: inv.date || inv.created,
        created: inv.created,
        movementType: 'sales_invoice',
        title: `فاتورة بيع كاش: ${customerName}`,
        amount: Number(inv.total_amount || inv.amount || 0),
        signedAmount: Number(inv.total_amount || inv.amount || 0),
        notes: inv.notes || 'مبيعات كاش',
        actor: inv.actor_name || 'غير معروف',
      };
    });

  const formattedSalesReturns = treasuryTransactions
    .filter(transaction => String(transaction.movement_type || '').toLowerCase() === 'sales_return')
    .map(transaction => ({
      id: transaction.id,
      collection: 'treasury_transactions',
      date: transaction.date || transaction.created || transaction.updated,
      created: transaction.created,
      updated: transaction.updated,
      movementType: 'sales_return',
      title: transaction.title || 'مرتجع فاتورة بيع',
      amount: Math.abs(Number(transaction.amount || 0)),
      signedAmount: -Math.abs(Number(transaction.amount || 0)),
      notes: transaction.notes || 'رد قيمة فاتورة مبيعات',
      actor: transaction.actor_name || 'غير معروف',
    }));

  const formattedOtherAdvanceTransactions = treasuryTransactions
    .filter(transaction => ['other_advance', 'other_advance_return'].includes(String(transaction.movement_type || '').toLowerCase()))
    .filter(transaction => String(transaction.source_type || 'treasury') === 'treasury')
    .map(transaction => {
      const isReturn = String(transaction.movement_type || '').toLowerCase() === 'other_advance_return';
      return {
        id: transaction.id,
        collection: 'treasury_transactions',
        date: transaction.date || transaction.created || transaction.updated,
        created: transaction.created,
        updated: transaction.updated,
        movementType: isReturn ? 'other_advance_return' : 'other_advance',
        title: transaction.title || (isReturn ? 'رد عهدة' : 'صرف عهدة'),
        amount: Number(transaction.amount || 0),
        signedAmount: isReturn ? Number(transaction.amount || 0) : -Number(transaction.amount || 0),
        notes: transaction.notes || 'عهدة',
        actor: transaction.actor_name || 'غير معروف',
      };
    });

  const formattedBankDeposits = treasuryTransactions
    .filter(transaction => String(transaction.movement_type || '').toLowerCase() === 'bank_deposit' && String(transaction.source_type || '') === 'treasury')
    .map(transaction => ({
      id: transaction.id,
      collection: 'treasury_transactions',
      date: transaction.date || transaction.created || transaction.updated,
      created: transaction.created,
      updated: transaction.updated,
      movementType: 'bank_deposit',
      title: transaction.title || 'إيداع في بنك',
      amount: Number(transaction.amount || 0),
      signedAmount: -Number(transaction.amount || 0),
      notes: transaction.notes || 'إيداع بنكي',
      actor: transaction.actor_name || 'غير معروف',
    }));

  const formattedBankTransfers = treasuryTransactions
    .filter(transaction => String(transaction.movement_type || '').toLowerCase() === 'bank_transfer' && String(transaction.title || '').includes('إلى الخزنة'))
    .map(transaction => ({
      id: transaction.id,
      collection: 'treasury_transactions',
      date: transaction.date || transaction.created || transaction.updated,
      created: transaction.created,
      updated: transaction.updated,
      movementType: 'bank_transfer',
      title: transaction.title || 'تحويل من بنك إلى الخزنة',
      amount: Number(transaction.amount || 0),
      signedAmount: Number(transaction.amount || 0),
      notes: transaction.notes || 'تحويل من بنك إلى الخزنة',
      actor: transaction.actor_name || 'غير معروف',
    }));

  const formattedCashDeposits = treasuryTransactions
    .filter(transaction => String(transaction.movement_type || '').toLowerCase() === 'cash_deposit' && String(transaction.source_type || '') === 'treasury')
    .map(transaction => ({
      id: transaction.id,
      collection: 'treasury_transactions',
      date: transaction.date || transaction.created || transaction.updated,
      created: transaction.created,
      updated: transaction.updated,
      movementType: 'cash_deposit',
      title: transaction.title || 'إيداع في الخزنة',
      amount: Number(transaction.amount || 0),
      signedAmount: Number(transaction.amount || 0),
      notes: transaction.notes || 'إيداع نقدي',
      actor: transaction.actor_name || 'غير معروف',
    }));

  const formattedCashWithdrawals = treasuryTransactions
    .filter(transaction => String(transaction.movement_type || '').toLowerCase() === 'cash_withdrawal' && String(transaction.source_type || '') === 'treasury')
    .map(transaction => ({
      id: transaction.id,
      collection: 'treasury_transactions',
      date: transaction.date || transaction.created || transaction.updated,
      created: transaction.created,
      updated: transaction.updated,
      movementType: 'cash_withdrawal',
      title: transaction.title || 'سحب نقدي من الخزنة',
      amount: Math.abs(Number(transaction.amount || 0)),
      signedAmount: -Math.abs(Number(transaction.amount || 0)),
      notes: transaction.notes || 'سحب نقدي',
      actor: transaction.actor_name || 'غير معروف',
    }));

  const getTransactionDate = (transaction) => {
    return transaction.date || transaction.created || transaction.updated;
  };

  const getTransactionTimestamp = (transaction) => {
    const createdTime = Date.parse(transaction.created || '');
    if (!Number.isNaN(createdTime)) return createdTime;

    const movementTime = Date.parse(transaction.displayDate || getTransactionDate(transaction) || '');
    return Number.isNaN(movementTime) ? 0 : movementTime;
  };

  const getTransactionDay = (transaction) => getEgyptDateKey(getTransactionDate(transaction));




// 1. ترتيب الحركات زمنياً من الأقدم للأحدث لبناء الرصيد التراكمي بدقة
const sortedAscTransactions = [
  ...formattedExpenses,
  ...formattedClientPayments,
  ...formattedSupplierPayments,
  ...formattedSalesInvoices,
  ...formattedSalesReturns,
  ...formattedOtherAdvanceTransactions,
  ...formattedBankDeposits,
  ...formattedBankTransfers,
  ...formattedCashDeposits,
  ...formattedCashWithdrawals,
].map((transaction) => ({
  ...transaction,
  date: getTransactionDate(transaction),
})).sort((a, b) => {
  const timestampDifference = getTransactionTimestamp(a) - getTransactionTimestamp(b);
  if (timestampDifference !== 0) return timestampDifference;
  const createdDifference = Date.parse(a.created || '') - Date.parse(b.created || '');
  if (Number.isFinite(createdDifference) && createdDifference !== 0) return createdDifference;
  return String(a.id || '').localeCompare(String(b.id || ''));
});

// 2. حساب الرصيد التراكمي خطوة بخطوة بالترتيب الصحيح
const transactionsWithTreasuryBalance = sortedAscTransactions.reduce((transactions, tx) => {
  const previousBalance = transactions.length > 0
    ? transactions[transactions.length - 1].treasuryBalance
    : effectiveOpeningBalance;
  const treasuryBalance = roundMoney(previousBalance + tx.signedAmount);
  return [
    ...transactions,
    {
      ...tx,
      previousTreasuryBalance: previousBalance,
      treasuryBalance,
    },
  ];
}, []);

// 3. عرض الأحدث في الأعلى صراحةً، مع الاحتفاظ بالأرصدة المحسوبة في الخطوة السابقة
const allTransactions = [...transactionsWithTreasuryBalance].sort((a, b) => {
  const timestampDifference = getTransactionTimestamp(b) - getTransactionTimestamp(a);
  if (timestampDifference !== 0) return timestampDifference;

  const createdDifference = Date.parse(b.created || '') - Date.parse(a.created || '');
  if (Number.isFinite(createdDifference) && createdDifference !== 0) return createdDifference;

  return String(b.id || '').localeCompare(String(a.id || ''));
});

  const filteredTreasuryTransactions = allTransactions.filter(transaction => {
    const transactionDay = getTransactionDay(transaction);
    if (startDate && transactionDay < startDate) return false;
    if (endDate && transactionDay > endDate) return false;
    if (movementTypeFilter !== 'all' && transaction.movementType !== movementTypeFilter) return false;
    if (movementDirectionFilter === 'deposit' && transaction.signedAmount <= 0) return false;
    if (movementDirectionFilter === 'withdrawal' && transaction.signedAmount >= 0) return false;
    if (descriptionFilter.trim() && !transaction.title.toLowerCase().includes(descriptionFilter.trim().toLowerCase())) return false;
    return true;
  });

  // الرصيد والإجماليات تعتمد على كامل سجل الحركات، بصرف النظر عن فلاتر العرض.
  const totalDepositsFromTransactions = allTransactions
    .filter((transaction) => transaction.signedAmount > 0)
    .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const totalWithdrawalsFromTransactions = allTransactions
    .filter((transaction) => transaction.signedAmount < 0)
    .reduce((sum, transaction) => sum + Number(Math.abs(transaction.amount || 0)), 0);
  const calculatedBalanceFromTransactions = effectiveOpeningBalance + totalDepositsFromTransactions - totalWithdrawalsFromTransactions;
  const currentBalance = roundMoney(calculatedBalanceFromTransactions);

  const periodTransactions = allTransactions.filter((transaction) => {
    const transactionDay = getTransactionDay(transaction);
    if (!transactionDay) return false;
    return (!startDate || transactionDay >= startDate) && (!endDate || transactionDay <= endDate);
  });
  const periodDeposits = periodTransactions
    .filter((transaction) => transaction.signedAmount > 0)
    .reduce((total, transaction) => total + transaction.signedAmount, 0);
  const periodWithdrawals = periodTransactions
    .filter((transaction) => transaction.signedAmount < 0)
    .reduce((total, transaction) => total + Math.abs(transaction.signedAmount), 0);

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-8 relative" dir="rtl">
      
      {toast.show && (
        <div className={`fixed top-5 left-5 z-50 px-5 py-3 rounded-2xl shadow-2xl text-white font-bold text-sm ${
          toast.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'
        }`}>
          {toast.message}
        </div>
      )}

      <div className="flex justify-between items-center border-b pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-gray-800">إدارة الخزنة والنقدية الفعلية</h1>
          <p className="text-xs text-gray-500 mt-1">متابعة النقدية، تحصيلات العملاء، المبيعات، الموردين، المصروفات، السلف، ومرتبات الموظفين</p>
        </div>
        <div className="flex items-center gap-2">
        <button onClick={() => { setCashWithdrawalFormOpen((open) => !open); setCashDepositFormOpen(false); }} className="bg-rose-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-rose-700">
          سحب
        </button>
        <button onClick={() => { setCashDepositFormOpen(true); setCashWithdrawalFormOpen(false); }} className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-emerald-700">
          إيداع في الخزنة
        </button>
        <button onClick={() => { 
          queryClient.invalidateQueries({ queryKey: ['treasury'] }); 
          queryClient.invalidateQueries({ queryKey: ['banks'] });
          queryClient.invalidateQueries({ queryKey: ['expenses'] }); 
          queryClient.invalidateQueries({ queryKey: ['client_transactions_treasury'] }); 
          queryClient.invalidateQueries({ queryKey: ['clientsmoashe'] });
          queryClient.invalidateQueries({ queryKey: ['sales_invoices_treasury'] });
          queryClient.invalidateQueries({ queryKey: ['treasury_transactions_treasury'] });
        }} className="bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-xs font-bold">🔄 تحديث</button>
        </div>
      </div>

      {isTreasuryDataPending && (
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-800">
          جارٍ تحميل الحركات لحساب رصيد الخزنة...
        </p>
      )}
      {hasTreasuryDataError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-800">
          تعذر تحميل بعض بيانات الحركات. قد يكون الرصيد والسجل غير مكتملين، لذلك أوقفت عمليات تعديل رصيد الخزنة.
        </div>
      )}
      {(banksQuery.isPending || banksQuery.isFetching) && (
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-800">
          جارٍ تحميل بيانات البنوك...
        </p>
      )}
      {banksQuery.isError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-800">
          تعذر تحميل بيانات البنوك. أوقفنا عمليات الإيداع إلى البنك وحذف الحركات المرتبطة به حتى تُحمّل البيانات بنجاح.
        </div>
      )}

      {cashDepositFormOpen && (
        <div className="bg-emerald-50 p-6 rounded-3xl shadow-xl border border-emerald-100">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
            <h2 className="text-base font-black text-gray-800">إيداع نقدي في الخزنة</h2>
            <button type="button" onClick={() => setCashDepositFormOpen(false)} className="text-gray-500 hover:text-gray-800 text-sm font-bold">إلغاء</button>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); cashDepositMutation.mutate(); }} className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
            <input type="number" min="0.01" step="0.01" value={cashDepositAmount} onChange={(event) => setCashDepositAmount(event.target.value)} placeholder="مبلغ الإيداع" className="border border-gray-200 bg-white p-3 rounded-xl text-xs font-bold outline-none" required autoFocus />
            <input type="text" value={cashDepositDescription} onChange={(event) => setCashDepositDescription(event.target.value)} placeholder="وصف الإيداع" className="border border-gray-200 bg-white p-3 rounded-xl text-xs outline-none" required />
            <button type="submit" disabled={isAnyActionPending} className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white p-3 rounded-xl text-xs font-black">
              {cashDepositMutation.isPending ? 'جارٍ الحفظ...' : 'حفظ الإيداع'}
            </button>
          </form>
        </div>
      )}

      {cashWithdrawalFormOpen && (
        <div className="bg-rose-50 p-6 rounded-3xl shadow-xl border border-rose-100">
          <div className="flex items-center justify-between border-b border-rose-100 pb-3">
            <div>
              <h2 className="text-base font-black text-gray-800">سحب نقدي من الخزنة</h2>
              <p className="mt-1 text-xs text-gray-600">الرصيد المتاح: {currentBalance.toLocaleString()} ج.م</p>
            </div>
            <button type="button" onClick={() => setCashWithdrawalFormOpen(false)} className="text-gray-500 hover:text-gray-800 text-sm font-bold">إلغاء</button>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); cashWithdrawalMutation.mutate(); }} className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={cashWithdrawalAmount}
              onChange={(event) => setCashWithdrawalAmount(event.target.value)}
              placeholder="مبلغ السحب"
              className="border border-gray-200 bg-white p-3 rounded-xl text-xs font-bold outline-none"
              required
              autoFocus
            />
            <input
              type="text"
              value={cashWithdrawalReason}
              onChange={(event) => setCashWithdrawalReason(event.target.value)}
              placeholder="سبب السحب"
              className="border border-gray-200 bg-white p-3 rounded-xl text-xs outline-none"
              required
            />
            <button type="submit" disabled={isAnyActionPending} className="bg-rose-600 hover:bg-rose-700 disabled:bg-gray-300 text-white p-3 rounded-xl text-xs font-black">
              {cashWithdrawalMutation.isPending ? 'جارٍ الحفظ...' : 'تأكيد السحب'}
            </button>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
      

        <div className="bg-emerald-600 p-6 rounded-3xl shadow-xl text-white">
          <h2 className="text-xs font-bold opacity-80 uppercase tracking-wider">إجمالي الإيداعات</h2>
          <p className="text-3xl font-black mt-2">
            {isTreasuryDataPending || hasTreasuryDataError ? '—' : `${totalDepositsFromTransactions.toLocaleString()} ج.م`}
          </p>
        </div>

        <div className="bg-rose-600 p-6 rounded-3xl shadow-xl text-white">
          <h2 className="text-xs font-bold opacity-80 uppercase tracking-wider">إجمالي المسحوبات</h2>
          <p className="text-3xl font-black mt-2">
            {isTreasuryDataPending || hasTreasuryDataError ? '—' : `${totalWithdrawalsFromTransactions.toLocaleString()} ج.م`}
          </p>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-100 flex flex-col justify-between">
          <div>
            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider">الرصيد الافتتاحي للخزنة</h2>
            <p className="text-3xl font-black text-gray-800 mt-1">{openingBalance.toLocaleString()} ج.م</p>
          </div>

          {isAdmin ? (
            <div className="mt-4 flex gap-2">
              <input
                type="number"
                step="0.01"
                value={openingBalanceInput !== '' ? openingBalanceInput : treasury?.opening_balance ?? ''}
                onChange={(e) => setOpeningBalanceInput(e.target.value)}
                placeholder="تعديل الافتتاحي..."
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-2 text-xs font-bold text-gray-800 focus:outline-none"
              />
              <button
                onClick={() => saveOpeningBalanceMutation.mutate()}
                disabled={isAnyActionPending}
                className="bg-gray-900 text-white px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap hover:bg-gray-800"
              >
                حفظ
              </button>
            </div>
          ) : (
            <div className="mt-4 bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded-xl text-xs font-bold text-center">
              🔒 تعديل الرصيد الافتتاحي متاح لمسؤول النظام (الأدمن) فقط.
            </div>
          )}
        </div>
      </div>

      <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-100">
        <h2 className="text-base font-black text-gray-800 border-b pb-3">🏦 إيداع من الخزنة إلى بنك</h2>
        <form onSubmit={(event) => { event.preventDefault(); depositToBankMutation.mutate(); }} className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-4">
          <select value={depositBankId} onChange={(event) => setDepositBankId(event.target.value)} className="border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold outline-none" required>
            <option value="">اختر البنك</option>
            {banks.map(bank => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
          </select>
          <input type="number" min="0.01" step="0.01" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} placeholder="مبلغ الإيداع" className="border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs font-bold outline-none" required />
          <input type="text" value={depositNotes} onChange={(event) => setDepositNotes(event.target.value)} placeholder="ملاحظات (اختياري)" className="border border-gray-200 bg-gray-50 p-3 rounded-xl text-xs outline-none" />
          <button type="submit" disabled={isAnyActionPending || banksQuery.isPending || banksQuery.isFetching || banksQuery.isError || banks.length === 0} className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white p-3 rounded-xl text-xs font-black">
            {depositToBankMutation.isPending ? 'جارٍ الحفظ...' : 'تسجيل الإيداع'}
          </button>
        </form>
      </div>

      {/* شريط الفلترة بالتاريخ */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div>
          <label className="text-xs font-bold text-gray-700">نوع الحركة</label>
          <select
            value={movementTypeFilter}
            onChange={(event) => setMovementTypeFilter(event.target.value)}
            className="w-full border border-gray-200 bg-gray-50 p-2.5 rounded-xl text-xs font-bold outline-none mt-1"
          >
            <option value="all">كل الحركات</option>
            <option value="client_payment">تحصيل نقدي</option>
            <option value="sales_invoice">مبيعات كاش</option>
            <option value="sales_return">مرتجع مبيعات</option>
            <option value="supplier_payment">سداد مورد</option>
            <option value="expense">مصروف نقدية</option>
            <option value="employee_advance">سلفة موظف</option>
            <option value="salary_payout">صرف مرتبات</option>
            <option value="other_advance">صرف عهدة</option>
            <option value="other_advance_return">رد عهدة</option>
            <option value="bank_deposit">إيداع في بنك</option>
            <option value="bank_transfer">تحويل من بنك إلى الخزنة</option>
            <option value="cash_deposit">إيداع في الخزنة</option>
            <option value="cash_withdrawal">سحب من الخزنة</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-bold text-gray-700">اتجاه الحركة</label>
          <select
            value={movementDirectionFilter}
            onChange={(event) => setMovementDirectionFilter(event.target.value)}
            className="w-full border border-gray-200 bg-gray-50 p-2.5 rounded-xl text-xs font-bold outline-none mt-1"
          >
            <option value="all">كل الحركات</option>
            <option value="deposit">إيداع</option>
            <option value="withdrawal">سحب</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-bold text-gray-700">البحث في البيان</label>
          <input
            type="search"
            value={descriptionFilter}
            onChange={(event) => setDescriptionFilter(event.target.value)}
            placeholder="اكتب جزءًا من البيان..."
            className="w-full border border-gray-200 bg-gray-50 p-2.5 rounded-xl text-xs font-bold outline-none mt-1"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-700">من تاريخ</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full border border-gray-200 bg-gray-50 p-2.5 rounded-xl text-xs font-bold outline-none mt-1"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-700">إلى تاريخ</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full border border-gray-200 bg-gray-50 p-2.5 rounded-xl text-xs font-bold outline-none mt-1"
          />
        </div>
      </div>

      <div ref={historyPrintRef} className={`treasury-history-print-area bg-white p-6 rounded-3xl shadow-xl border border-gray-100 space-y-4 ${isHistoryExpanded ? 'treasury-history-expanded fixed inset-0 z-40 overflow-auto rounded-none' : ''}`}>
        <div className="flex items-center justify-between gap-3 border-b pb-3">
          <h2 className="text-base font-black text-gray-800">📋 سجل الحركات النقدية الفعلية للخزنة</h2>
          <div className="flex items-center gap-2 print:hidden">
            {isHistoryExpanded && (
              <button
                type="button"
                onClick={printHistory}
                className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-emerald-700"
              >
                🖨️ طباعة
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsHistoryExpanded((expanded) => !expanded)}
              className="bg-gray-900 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-gray-800"
            >
              {isHistoryExpanded ? 'إغلاق السجل' : 'عرض السجل'}
            </button>
          </div>
        </div>
        <div className="border border-gray-200 rounded-2xl overflow-hidden overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-gray-100 text-gray-600">
              <tr>
                <th className="p-3">التاريخ</th>
                <th className="p-3">الحركة</th>
                <th className="p-3">نوع الحركة</th>
                <th className="p-3">البيان / الوصف</th>
                           <th className="p-3 bg-blue-50 text-blue-900">رصيد الخزنة (قبل الحركة)</th>
                <th className="p-3">المبلغ</th>
     
                <th className="p-3 bg-emerald-50 text-emerald-900">قيمة الخزنة (بعد الحركة)</th>
                <th className="p-3">ملاحظات</th>
                <th className="p-3">بواسطة</th>
                <th className="p-3 text-center print:hidden">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredTreasuryTransactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-gray-50 transition">
                  <td className="p-3 text-gray-600">
                    {formatEgyptDateTime(tx.displayDate || tx.date || tx.created || tx.updated, tx.created)}
                  </td>
                  <td className="p-3">
                    <span className={`px-2.5 py-1 rounded-xl text-[10px] font-bold ${tx.signedAmount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                      {tx.signedAmount > 0 ? 'إيداع' : 'سحب'}
                    </span>
                  </td>
                  <td className="p-3">
                    {tx.movementType === 'client_payment' ? (
                      <span className="bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        📥 تحصيل نقدي (+)
                      </span>
                    ) : tx.movementType === 'sales_invoice' ? (
                      <span className="bg-blue-100 text-blue-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        🛒 مبيعات كاش (+)
                      </span>
                    ) : tx.movementType === 'sales_return' ? (
                      <span className="bg-red-100 text-red-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        ↩️ مرتجع مبيعات (-)
                      </span>
                    ) : tx.movementType === 'supplier_payment' ? (
                      <span className="bg-amber-100 text-amber-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        📤 سداد لمورد (-)
                      </span>
                    ) : tx.movementType === 'employee_advance' ? (
                      <span className="bg-purple-100 text-purple-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        💸 سلفة موظف (-)
                      </span>
                    ) : tx.movementType === 'salary_payout' ? (
                      <span className="bg-indigo-100 text-indigo-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        💰 صرف مرتبات (-)
                      </span>
                    ) : tx.movementType === 'other_advance_return' ? (
                      <span className="bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        ↩️ رد عهدة (+)
                      </span>
                    ) : tx.movementType === 'other_advance' ? (
                      <span className="bg-orange-100 text-orange-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        💼 صرف عهدة (-)
                      </span>
                    ) : tx.movementType === 'bank_deposit' ? (
                      <span className="bg-cyan-100 text-cyan-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        🏦 إيداع في بنك (-)
                      </span>
                    ) : tx.movementType === 'bank_transfer' ? (
                      <span className="bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        ↔️ تحويل من بنك (+)
                      </span>
                    ) : tx.movementType === 'cash_deposit' ? (
                      <span className="bg-teal-100 text-teal-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        📥 إيداع في الخزنة (+)
                      </span>
                    ) : tx.movementType === 'cash_withdrawal' ? (
                      <span className="bg-rose-100 text-rose-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        📤 سحب من الخزنة (-)
                      </span>
                    ) : (
                      <span className="bg-red-100 text-red-800 px-2.5 py-1 rounded-xl text-[10px] font-bold">
                        💸 مصروف نقدية (-)
                      </span>
                    )}
                  </td>
                  <td className="p-3 font-bold text-gray-900">{tx.title}</td>
                   <td className="p-3 font-black text-blue-800 bg-blue-50/40">
                    {tx.previousTreasuryBalance.toLocaleString()} ج.م
                  </td>
                 
                 
                 
                 
                  <td className={`p-3 font-black ${tx.signedAmount > 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {tx.signedAmount > 0 ? `+ ${tx.amount.toLocaleString()}` : `- ${tx.amount.toLocaleString()}`} ج.م
                  </td>
                
                  <td className="p-3 font-black text-emerald-800 bg-emerald-50/40">
                    {tx.treasuryBalance.toLocaleString()} ج.م
                  </td>
                  <td className="p-3 text-gray-500">{tx.notes}</td>
                  <td className="p-3 font-bold text-gray-700">{tx.actor}</td>
                  <td className="p-3 text-center print:hidden">
                    <button
                      onClick={async () => {
                        const confirmed = await requestConfirmation('هل أنت متأكد من حذف هذه الحركة نهائياً وتحديث رصيد الخزنة؟');
                        if (confirmed) deleteTransactionMutation.mutate({
                          id: tx.id,
                          collectionName: tx.collection,
                          signedAmount: tx.signedAmount,
                        });
                      }}
                      disabled={isAnyActionPending || (
                        ['bank_deposit', 'bank_transfer'].includes(tx.movementType)
                        && (banksQuery.isPending || banksQuery.isFetching || banksQuery.isError)
                      )}
                      className="bg-red-50 text-red-600 hover:bg-red-600 hover:text-white px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition disabled:opacity-50"
                      title="حذف الحركة"
                    >
                      🗑️ حذف
                    </button>
                  </td>
                </tr>
              ))}
              {filteredTreasuryTransactions.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-gray-400 font-bold">لا توجد حركات نقدية مسجلة للخزنة في الفترة المحددة.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {confirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" dir="rtl">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <p className="mb-1 text-xs font-bold text-emerald-600">تأكيد العملية</p>
            <h2 className="mb-3 text-lg font-black text-slate-900">حذف حركة الخزنة</h2>
            <p className="mb-5 text-sm leading-6 text-slate-600">{confirmation.message}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => closeConfirmation(true)} disabled={isAnyActionPending} className="flex-1 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">حذف الحركة</button>
              <button type="button" onClick={() => closeConfirmation(false)} className="flex-1 rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-200">إلغاء</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}