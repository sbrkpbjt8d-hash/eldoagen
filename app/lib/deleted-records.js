import { pb } from './pocketbase';
import { moveToTrash } from './moveToTrash';

export const ARCHIVABLE_COLLECTIONS = new Set([
  'advances',
  'banks',
  'client_transactions',
  'clientsmoashe',
  'expense_categories',
  'expenses',
  'khamat_moashe',
  'material_adjustments',
  'product_stock_transactions',
  'products_recipes',
  'products_stock',
  'production_orders',
  'purchase_invoices',
  'sales_invoices',
  'spend_authorizations',
  'supplier_transactions',
  'suppliers',
  'treasury_transactions',
]);

export function isFactoryAdmin(user = pb.authStore.model) {
  return user?.collectionName === '_superusers'
    || user?.role === 'admin'
    || user?.email === 'mohamedfrf@icloud.com';
}

const SYSTEM_FIELDS = new Set([
  'collectionId',
  'collectionName',
  'created',
  'expand',
  'updated',
]);

export function getDeletedRecordLabel(recordData) {
  return recordData.name
    || recordData.product_name
    || recordData.invoice_number
    || recordData.title
    || recordData.notes
    || recordData.id
    || 'سجل بدون اسم';
}

export async function archiveAndDeleteRecord(collectionName, recordId, displayName, { allowNonAdmin = false } = {}) {
  if (!ARCHIVABLE_COLLECTIONS.has(collectionName)) {
    throw new Error(`أرشفة الحذف غير مفعلة للمجموعة ${collectionName}`);
  }
  if (!allowNonAdmin && !isFactoryAdmin()) {
    throw new Error('أرشفة المحذوفات متاحة للأدمن فقط.');
  }

  return moveToTrash(pb, collectionName, recordId, {
    displayName,
    deleteReason: 'حذف يدوي',
    source: 'manual_user_click',
  });
}

export async function restoreDeletedRecord(archivedRecord) {
  const collectionName = archivedRecord.collection_name;
  const recordId = archivedRecord.record_id;
  const recordData = archivedRecord.record_data;

  if (!ARCHIVABLE_COLLECTIONS.has(collectionName)) {
    throw new Error('مجموعة السجل غير مسموح باستعادتها من الأرشيف.');
  }
  if (!isFactoryAdmin()) {
    throw new Error('استعادة المحذوفات متاحة للأدمن فقط.');
  }
  if (!recordId || !recordData || typeof recordData !== 'object' || Array.isArray(recordData)) {
    throw new Error('بيانات السجل المؤرشف غير مكتملة أو غير صالحة.');
  }
  if (recordData.id && recordData.id !== recordId) {
    throw new Error('معرّف السجل المؤرشف لا يطابق معرّف النسخة المحفوظة.');
  }

  let existingRecord = null;
  try {
    existingRecord = await pb.collection(collectionName).getOne(recordId);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  if (existingRecord) {
    throw new Error('يوجد سجل حالي بهذا المعرّف؛ لم يتم تغيير أي بيانات.');
  }

  const restorableData = Object.fromEntries(
    Object.entries(recordData).filter(([field]) => !SYSTEM_FIELDS.has(field)),
  );
  let restoredRecord;
  try {
    restoredRecord = await pb.collection(collectionName).create({
      ...restorableData,
      id: recordId,
    });
  } catch (error) {
    const validationMessage = error?.response?.data?.message
      || error?.response?.message
      || error?.message
      || 'تعذر إنشاء السجل.';
    throw new Error(`تعذر الاستعادة بسبب تعارض في المعرّف أو حقول فريدة: ${validationMessage}`);
  }
  if (restoredRecord.id !== recordId) {
    throw new Error('PocketBase لم يقبل المعرّف الأصلي للسجل؛ لم يتم اعتماد الاستعادة.');
  }
  const restoredMetadata = {
    restored: true,
    restored_at: new Date().toISOString(),
    restored_by: pb.authStore.model?.email || pb.authStore.model?.name || 'مسؤول النظام',
  };
  for (const archiveCollectionName of ['deleted_records_archive', 'deleted_records']) {
    try {
      await pb.collection(archiveCollectionName).update(archivedRecord.id, restoredMetadata);
      return restoredRecord;
    } catch (error) {
      if (error.status === 404) continue;
      throw new Error(`تم استعادة السجل، لكن تعذر تحديث حالة الأرشيف: ${error.message}`);
    }
  }
  throw new Error('تم استعادة السجل، لكن لم يتم العثور على سجل الأرشيف لتحديث حالة الاستعادة.');
}
