const normalizeClientName = (value) => String(value || '')
  .normalize('NFKC')
  .replace(/[\u200B-\u200D\uFEFF\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ')
  .trim();

const isCreditInvoice = (invoice) => ['credit', 'آجل', 'اجل'].includes(
  String(invoice?.payment_type || invoice?.payment_method || invoice?.type || '').trim().toLowerCase(),
);

const matchesClient = (record, client, idField, nameFields) => {
  const clientId = String(client?.id || '').trim();
  const recordId = String(record?.[idField] || '').trim();
  if (clientId && recordId) return clientId === recordId;

  const clientName = normalizeClientName(client?.name);
  return Boolean(clientName) && nameFields.some((field) => (
    normalizeClientName(record?.[field]) === clientName
  ));
};

const transactionBalanceChange = (transaction) => {
  const amount = Number(transaction?.amount || 0);
  if (!Number.isFinite(amount)) return 0;

  const type = String(transaction?.type || '').trim().toLowerCase();
  if (type === 'opening_balance' || type === 'opening') return amount;
  if (type === 'payment') return -amount;
  if (type !== 'settlement') return 0;

  const notes = String(transaction?.notes || '');
  return notes.includes('خصم/تخفيض') || notes.includes('[[expense_id:')
    ? -amount
    : amount;
};

export function calculateClientLedgerBalance(client, transactions = [], invoices = []) {
  if (!client) return 0;

  const transactionBalance = transactions
    .filter((transaction) => matchesClient(transaction, client, 'client_id', ['client_name', 'name']))
    .reduce((balance, transaction) => balance + transactionBalanceChange(transaction), 0);
  const creditInvoicesBalance = invoices
    .filter((invoice) => isCreditInvoice(invoice)
      && matchesClient(invoice, client, 'customer_id', ['customer_name', 'client_name']))
    .reduce((balance, invoice) => {
      const amount = Number(invoice.total_amount || 0);
      return balance + (Number.isFinite(amount) ? amount : 0);
    }, 0);

  return transactionBalance + creditInvoicesBalance;
}

export { isCreditInvoice, normalizeClientName };
