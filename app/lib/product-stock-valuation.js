import { addQuantities, roundQuantity } from './quantity';

export function getProductStockLedgerTransactions(product, stockTransactions) {
  const normalizeLedgerName = (value) => String(value || '').replace(/\s+/g, '').trim().toLowerCase();
  const productKey = normalizeLedgerName(product.product_name || product.name);

  return stockTransactions.filter((transaction) => {
    const transactionProductName = normalizeLedgerName(transaction.product_name || transaction.source_id || '');
    const sameProductName = transactionProductName === productKey;
    const sameStockId = transaction.product_stock_id === product.id;
    const sameSourceId = String(transaction.source_id || '').trim() === String(product.id || '').trim();
    const productionMatch = transaction.source_type === 'production_order'
      && normalizeLedgerName(transaction.source_id || '') === productKey;
    const legacyMatch = !transaction.product_stock_id
      && new Date(transaction.created || 0) >= new Date(product.created || 0);

    return sameProductName || sameStockId || sameSourceId || productionMatch || legacyMatch;
  });
}

export function buildProductStockValuation({
  productsStock,
  stockTransactions,
  productionOrders,
  recipes,
  materials,
}) {
  return productsStock.map((item) => {
    const productName = item.product_name || item.name || 'منتج بدون اسم';
    const ledgerTransactions = getProductStockLedgerTransactions(item, stockTransactions);
    const stockFromLedger = ledgerTransactions.reduce(
      (sum, transaction) => addQuantities(sum, transaction.quantity),
      0,
    );
    const fallbackStock = Number(item.stock ?? productionOrders
      .filter((order) => (order.product_name || order.name) === productName)
      .reduce((sum, order) => addQuantities(sum, order.batch_quantity || order.quantity), 0));
    const stock = roundQuantity(
      ledgerTransactions.length > 0 ? stockFromLedger : fallbackStock,
    );
    const productRecipes = recipes.filter((recipe) => (
      (recipe.product_name || recipe.name) === productName
    ));
    const recipeUnitCost = productRecipes.reduce((sum, recipe) => {
      const materialId = recipe.raw_material_id || recipe.material_id;
      const material = materials.find((record) => record.id === materialId);
      const quantity = Number(recipe.quantity_needed || recipe.quantity || 0);
      return sum + Number(material?.price || 0) * quantity;
    }, 0) + Number(productRecipes[0]?.other_cost || 0);
    const hasStoredTotalCost = item.total_cost !== undefined && item.total_cost !== null;
    const totalCost = hasStoredTotalCost ? Number(item.total_cost) : recipeUnitCost * stock;

    return {
      id: item.id,
      created: item.created,
      product_name: productName,
      stock,
      unit_cost: stock > 0 ? totalCost / stock : recipeUnitCost,
      total_cost: totalCost,
    };
  });
}
