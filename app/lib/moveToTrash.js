import { pb as defaultPb } from './pocketbase';

const ARCHIVE_COLLECTION = 'deleted_records_archive';
const recentMoves = new Map();

export function getCurrentActor(pbClient = defaultPb) {
  return pbClient.authStore.model?.email
    || pbClient.authStore.model?.name
    || pbClient.authStore.model?.id
    || 'مسؤول النظام';
}

export function checkBulkMoveLimit(collectionName, bulkConfirmed = false, requestedCount = 1) {
  if (bulkConfirmed) return;
  if (requestedCount > 5) {
    throw new Error(
      `تم اكتشاف طلب نقل جماعي يضم ${requestedCount} سجلات من جدول (${collectionName}). تم إلغاء العملية بالكامل؛ يلزم تأكيد جماعي صريح قبل البدء.`,
    );
  }

  const now = Date.now();
  const key = String(collectionName);
  const timestamps = (recentMoves.get(key) || []).filter((timestamp) => now - timestamp < 5000);
  timestamps.push(now);
  recentMoves.set(key, timestamps);

  if (timestamps.length > 5) {
    throw new Error(
      `تم اكتشاف أكثر من 5 طلبات نقل لنفس الجدول خلال 5 ثوانٍ (${key}). تم إيقاف العملية؛ أعد المحاولة بموافقة جماعية صريحة.`,
    );
  }
}

export async function moveToTrash(pbClient, collectionName, recordId, options = {}) {
  if (!pbClient || !collectionName || !recordId) {
    throw new Error('بيانات النقل إلى المحذوفات غير مكتملة.');
  }

  checkBulkMoveLimit(collectionName, options.bulkConfirmed === true);

  const record = await pbClient.collection(collectionName).getOne(recordId);
  const deletedAt = new Date().toISOString();
  const archiveData = {
    collection_name: collectionName,
    record_id: record.id,
    record_data: { ...record },
    display_name: options.displayName || record.name || record.product_name || record.invoice_number || record.title || record.notes || record.id,
    deleted_by: getCurrentActor(pbClient),
    deleted_at: deletedAt,
    delete_reason: options.deleteReason || 'حذف يدوي',
    source: options.source || 'manual_user_click',
    restored: false,
  };

  let archivedRecord = null;
  try {
    archivedRecord = await pbClient.collection(ARCHIVE_COLLECTION).create(archiveData);
  } catch (archiveError) {
    throw new Error(`فشل حفظ النسخة في الأرشيف؛ لم يتم حذف السجل الأصلي: ${archiveError.message}`);
  }

  try {
    return await pbClient.collection(collectionName).delete(recordId);
  } catch (deleteError) {
    try {
      await pbClient.collection(ARCHIVE_COLLECTION).delete(archivedRecord.id);
    } catch (cleanupError) {
      throw new Error(
        `فشل حذف السجل بعد حفظ نسخة في المحذوفات، وتعذر تنظيف النسخة المؤرشفة: ${cleanupError.message}`,
        { cause: deleteError },
      );
    }
    throw deleteError;
  }
}

export async function moveManyToTrash(pbClient, collectionName, recordIds, options = {}) {
  const uniqueIds = [...new Set((recordIds || []).filter(Boolean).map(String))];
  if (!uniqueIds.length) return [];
  if (!options.bulkConfirmed && uniqueIds.length > 5) {
    throw new Error(
      `تم اكتشاف طلب نقل جماعي يضم ${uniqueIds.length} سجلات من جدول (${collectionName}). تم إلغاء العملية بالكامل؛ يلزم تأكيد جماعي صريح قبل البدء.`,
    );
  }

  const records = [];
  for (const recordId of uniqueIds) {
    records.push(await pbClient.collection(collectionName).getOne(recordId));
  }

  const archivedRecords = [];
  try {
    for (const record of records) {
      const archivedRecord = await pbClient.collection(ARCHIVE_COLLECTION).create({
        collection_name: collectionName,
        record_id: record.id,
        record_data: { ...record },
        display_name: options.displayName || record.name || record.product_name || record.invoice_number || record.title || record.notes || record.id,
        deleted_by: getCurrentActor(pbClient),
        deleted_at: new Date().toISOString(),
        delete_reason: options.deleteReason || 'حذف جماعي يدوي',
        source: options.source || 'manual_user_bulk_confirm',
        restored: false,
      });
      archivedRecords.push(archivedRecord);
    }
  } catch (archiveError) {
    for (const archivedRecord of archivedRecords.reverse()) {
      await pbClient.collection(ARCHIVE_COLLECTION).delete(archivedRecord.id).catch(() => {});
    }
    throw new Error(`فشل حفظ جميع نسخ الأرشيف؛ تم إلغاء العملية بالكامل ولم يتم حذف أي سجل أصلي: ${archiveError.message}`);
  }

  const deletedRecords = [];
  try {
    for (const record of records) {
      deletedRecords.push(await pbClient.collection(collectionName).delete(record.id));
    }
  } catch (deleteError) {
    throw new Error(
      `فشل حذف سجل من المجموعة بعد اكتمال الأرشيف؛ تم نقل بعض السجلات فقط. ${deleteError.message}`,
      { cause: deleteError },
    );
  }
  return deletedRecords;
}
