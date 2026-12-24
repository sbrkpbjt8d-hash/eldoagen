import { isSupplierSettlement } from './supplier-transactions';

const CASH_DESTINATIONS = new Set(['treasury', 'خزنة', 'كاش', 'cash', '']);
const CASH_EXPENSE_SOURCES = new Set(['treasury', 'خزنة', 'كاش', 'cash', '']);
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const getRecordDate = (record) => record.date || record.created || record.updated || '';
const normalize = (value) => String(value || '').trim().toLowerCase();

export function selectTreasuryRecord(records = []) {
  return [...records].sort((first, second) => {
    const firstHasOpening = Object.prototype.hasOwnProperty.call(first, 'opening_balance');
    const secondHasOpening = Object.prototype.hasOwnProperty.call(second, 'opening_balance');
    if (firstHasOpening !== secondHasOpening) return firstHasOpening ? -1 : 1;
    return new Date(second.updated || second.created || 0) - new Date(first.updated || first.created || 0);
  })[0] || null;
}

export function getTreasuryMovementEntries({
  expenses = [],
  clientTransactions = [],
  supplierTransactions = [],
  salesInvoices = [],
  treasuryTransactions = [],
} = {}) {
  const entries = [];
  const addEntry = (record, collection, movementType, title, signedAmount, amount = Math.abs(signedAmount)) => {
    if (!Number.isFinite(signedAmount) || !Number.isFinite(amount) || amount === 0) return;
    entries.push({
      id: record.id,
      collection,
      date: getRecordDate(record),
      displayDate: getRecordDate(record),
      created: record.created,
      updated: record.updated,
      movementType,
      title,
      amount,
      signedAmount,
      notes: record.notes || '-',
      actor: record.actor_name || 'غير معروف',
    });
  };

  expenses.forEach((expense) => {
    const source = normalize(expense.payment_source);
    const bankId = normalize(expense.bank_id);
    const bankName = normalize(expense.bank);
    const notes = normalize(expense.notes);
    const categoryName = normalize(expense.expand?.category_id?.name);
    const hasBankReference = (bankId && !['treasury', 'خزنة', 'الخزنة', 'cash', 'كاش'].includes(bankId))
      || (bankName && !['treasury', 'خزنة', 'الخزنة', 'cash', 'كاش'].includes(bankName));
    const hasLegacyBankClue = !source && (
      notes.includes('بنك')
      || notes.includes('تحويل بنكي')
      || notes.includes('visa')
      || categoryName.includes('بنك')
    );
    if (source === 'client' || ['bank', 'banks'].includes(source) || hasBankReference || hasLegacyBankClue || !CASH_EXPENSE_SOURCES.has(source)) return;
    addEntry(expense, 'expenses', 'expense', expense.expand?.category_id?.name || 'مصروف خزن عام', -Number(expense.amount || 0));
  });

  clientTransactions.forEach((transaction) => {
    if (normalize(transaction.type) !== 'payment' || !CASH_DESTINATIONS.has(normalize(transaction.destination))) return;
    const clientName = transaction.expand?.client_id?.name
      || transaction.expand?.client_id?.full_name
      || transaction.client_name
      || 'عميل غير معروف';
    addEntry(transaction, 'client_transactions', 'client_payment', `تحصيل نقدي من عميل: ${clientName}`, Number(transaction.amount || 0));
  });

  supplierTransactions.forEach((transaction) => {
    const type = normalize(transaction.type);
    if (type.includes('open') || isSupplierSettlement(transaction) || !CASH_DESTINATIONS.has(normalize(transaction.destination))) return;
    const supplierName = transaction.expand?.supplier_id?.name
      || transaction.expand?.supplier_id?.full_name
      || transaction.supplier_name
      || 'مورد غير معروف';
    addEntry(transaction, 'supplier_transactions', 'supplier_payment', `سداد نقدي لمورد: ${supplierName}`, -Number(transaction.amount || 0));
  });

  salesInvoices.forEach((invoice) => {
    const paymentType = normalize(invoice.payment_type || invoice.payment_method || invoice.type);
    const isCash = paymentType.includes('cash')
      || paymentType.includes('كاش')
      || paymentType.includes('نقدي')
      || paymentType === '';
    if (normalize(invoice.status) === 'مرتجع' || !isCash || ['bank', 'banks'].includes(normalize(invoice.payment_source))) return;
    const customerName = invoice.customer_name || invoice.client_name || 'عميل نقدي';
    const invoiceAmount = Number(invoice.total_amount || invoice.amount || 0);
    addEntry(invoice, 'sales_invoices', 'sales_invoice', `فاتورة بيع كاش: ${customerName}`, invoiceAmount, invoiceAmount);
  });

  treasuryTransactions.forEach((transaction) => {
    const movementType = normalize(transaction.movement_type);
    const sourceType = normalize(transaction.source_type || 'treasury');
    const title = String(transaction.title || '');
    const lowerTitle = normalize(title);
    const amount = Number(transaction.amount || 0);
    let signedAmount = null;
    let displayType = movementType;

    if (movementType === 'other_advance' && sourceType === 'treasury') {
      signedAmount = -amount;
    } else if (movementType === 'other_advance_return' && sourceType === 'treasury') {
      signedAmount = amount;
    } else if (movementType === 'bank_deposit' && sourceType === 'treasury') {
      signedAmount = -amount;
    } else if (movementType === 'bank_transfer' && (
      normalize(transaction.destination_type) === 'treasury' || lowerTitle.includes('إلى الخزنة')
    )) {
      signedAmount = amount;
    } else if (movementType === 'bank_transfer' && lowerTitle.includes('من الخزنة')) {
      signedAmount = -Math.abs(amount);
    } else if (movementType === 'cash_deposit' && sourceType === 'treasury') {
      signedAmount = amount;
    } else if (['cash_withdrawal', 'withdrawal'].includes(movementType) && sourceType === 'treasury') {
      signedAmount = -Math.abs(amount);
      displayType = 'cash_withdrawal';
    } else if (['salary', 'salary_payout', 'employee_advance'].includes(movementType) && sourceType === 'treasury') {
      signedAmount = -Math.abs(amount);
      displayType = movementType === 'employee_advance' ? 'employee_advance' : 'salary_payout';
    }

    if (signedAmount === null) return;
    addEntry(transaction, 'treasury_transactions', displayType, title || displayType, signedAmount);
  });

  return entries.sort((first, second) => (
    new Date(first.date || 0) - new Date(second.date || 0)
    || String(first.id || '').localeCompare(String(second.id || ''))
  ));
}

export function calculateTreasuryBalance(snapshot = {}) {
  const treasury = snapshot.treasury || selectTreasuryRecord(snapshot.treasuryRecords);
  const openingBalance = Number(treasury?.opening_balance || 0);
  const movementTotal = getTreasuryMovementEntries(snapshot)
    .reduce((sum, entry) => sum + entry.signedAmount, 0);
  return roundMoney(openingBalance + movementTotal);
}

export async function fetchTreasuryBalanceSnapshot(pb) {
  const [treasuryRecords, expenses, clientTransactions, supplierTransactions, salesInvoices, treasuryTransactions] = await Promise.all([
    pb.collection('treasury').getFullList({ requestKey: null }),
    pb.collection('expenses').getFullList({ expand: 'category_id', requestKey: null }),
    pb.collection('client_transactions').getFullList({ expand: 'client_id', requestKey: null }),
    pb.collection('supplier_transactions').getFullList({ expand: 'supplier_id', requestKey: null }),
    pb.collection('sales_invoices').getFullList({ requestKey: null }),
    pb.collection('treasury_transactions').getFullList({ requestKey: null }),
  ]);
  return {
    treasuryRecords,
    treasury: selectTreasuryRecord(treasuryRecords),
    expenses,
    clientTransactions,
    supplierTransactions,
    salesInvoices,
    treasuryTransactions,
  };
}

export async function syncTreasuryBalance(pb) {
  const snapshot = await fetchTreasuryBalanceSnapshot(pb);
  const balance = calculateTreasuryBalance(snapshot);
  const treasury = snapshot.treasury
    ? Number(snapshot.treasury.balance || 0) === balance
      ? snapshot.treasury
      : await pb.collection('treasury').update(snapshot.treasury.id, { balance })
    : await pb.collection('treasury').create({ opening_balance: 0, balance });
  return { ...snapshot, treasury, balance };
}

export async function setTreasuryOpeningBalance(pb, openingBalance) {
  const snapshot = await fetchTreasuryBalanceSnapshot(pb);
  if (snapshot.treasury) {
    await pb.collection('treasury').update(snapshot.treasury.id, { opening_balance: Number(openingBalance) });
  } else {
    await pb.collection('treasury').create({ opening_balance: Number(openingBalance), balance: 0 });
  }
  return syncTreasuryBalance(pb);
}

export async function invalidateTreasuryReportQueries(queryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['treasury-balance-snapshot'] }),
    queryClient.invalidateQueries({ queryKey: ['factory-analytics-data'] }),
    queryClient.invalidateQueries({
      predicate: (query) => String(query.queryKey?.[0] || '').startsWith('report_'),
    }),
  ]);
}
