import { addQuantities, roundQuantity } from './quantity';

const normalizeProductName = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

export function buildProductStockValuation({
  productsStock,
  stockTransactions,
  productionOrders,
  recipes,
  materials,
}) {
  return productsStock.map((item) => {
    const productName = item.product_name || item.name || 'منتج بدون اسم';
    const targetName = normalizeProductName(productName);
    const ledgerTransactions = stockTransactions.filter((transaction) => {
      const nameMatches = normalizeProductName(transaction.product_name) === targetName;
      const idMatches = String(transaction.product_stock_id || '').trim() === String(item.id || '').trim();
      const sourceMatches = String(transaction.source_id || '').trim() === String(item.id || '').trim();
      const legacyMatch = !transaction.product_stock_id && nameMatches;
      return nameMatches || idMatches || sourceMatches || legacyMatch;
    });
    const stockFromLedger = ledgerTransactions.reduce(
      (sum, transaction) => addQuantities(sum, transaction.quantity),
      0,
    );
    const hasStockTransaction = stockTransactions.some((transaction) => (
      normalizeProductName(transaction.product_name) === targetName ||
      String(transaction.product_stock_id || '').trim() === String(item.id || '').trim()
    ));
    const fallbackStock = Number(item.stock ?? productionOrders
      .filter((order) => (order.product_name || order.name) === productName)
      .reduce((sum, order) => addQuantities(sum, order.batch_quantity || order.quantity), 0));
    const stock = roundQuantity(
      stockFromLedger !== 0 || hasStockTransaction ? stockFromLedger : fallbackStock,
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
      product_name: productName,
      stock,
      unit_cost: stock > 0 ? totalCost / stock : recipeUnitCost,
      total_cost: totalCost,
    };
  });
}
