import { prisma } from "./prisma";
import { XavieraClient, XAVIERA_PRODUCT_MAP } from "./xaviera";

export interface SyncXavieraOptions {
  markupPercent?: number;
  updateSellingPrice?: boolean;
}

export interface SyncXavieraResult {
  success: boolean;
  totalXavieraProducts: number;
  syncedCount: number;
  createdCount: number;
  deletedCount: number;
  updatedToOutOfStock: number;
  updatedToAvailable: number;
  skippedManualCount: number;
  updatedProducts: string[];
  message: string;
}

/**
 * Calculate retail selling price from supplier price with margin and neat rounding
 * Minimum Rp 500 profit margin
 */
function calculateXavieraSellingPrice(supplierPrice: number, markupPercent = 8, minMargin = 500): number {
  if (!supplierPrice || supplierPrice <= 0) return 0;
  const percentMargin = (supplierPrice * markupPercent) / 100;
  const safeMargin = Math.max(minMargin, percentMargin);
  const rawPrice = supplierPrice + safeMargin;
  // Round to nearest hundred upwards (e.g. 15450 -> 15500)
  return Math.ceil(rawPrice / 100) * 100;
}

/**
 * Synchronize live price and stock status from Xaviera Store API to database
 */
export async function syncXavieraToDatabase(
  options: SyncXavieraOptions = {}
): Promise<SyncXavieraResult> {
  const markup = options.markupPercent ?? 8;
  const shouldUpdateSellingPrice = options.updateSellingPrice ?? false;

  const client = new XavieraClient();
  const res = await client.getProducts();

  if (!res.success || !Array.isArray(res.products) || res.products.length === 0) {
    return {
      success: false,
      totalXavieraProducts: 0,
      syncedCount: 0,
      createdCount: 0,
      deletedCount: 0,
      updatedToOutOfStock: 0,
      updatedToAvailable: 0,
      skippedManualCount: 0,
      updatedProducts: [],
      message: res.error || "Gagal mengambil data katalog dari Xaviera Store.",
    };
  }

  const xavProducts = res.products;

  // Build lookup map for both products (no-variants) and variants
  // Key: rawId without 'XAV-' prefix
  const xavItemMap = new Map<
    string,
    {
      id: string;
      name: string;
      price: number;
      stock: number;
      parentName?: string;
    }
  >();

  for (const prod of xavProducts) {
    // If product has no variants, the product itself is the item
    if (!prod.hasVariants || !prod.variants || prod.variants.length === 0) {
      if (typeof prod.price === "number") {
        xavItemMap.set(prod.id, {
          id: prod.id,
          name: prod.name,
          price: prod.price,
          stock: typeof prod.stock === "number" ? prod.stock : 0,
          parentName: prod.name,
        });
      }
    } else {
      // Product has variants
      for (const v of prod.variants) {
        xavItemMap.set(v.id, {
          id: v.id,
          name: v.name,
          price: typeof v.price === "number" ? v.price : 0,
          stock: typeof v.stock === "number" ? v.stock : 0,
          parentName: prod.name,
        });
      }
    }
  }

  // Fetch all premium account products & items (including unused AccountStock counts) from DB
  const [dbProducts, dbItems] = await Promise.all([
    prisma.product.findMany({
      where: { categorySlug: "akun-premium" },
      select: { id: true, name: true, slug: true },
    }),
    prisma.productItem.findMany({
      where: {
        product: {
          categorySlug: "akun-premium",
        },
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        _count: {
          select: {
            accountStocks: { where: { isUsed: false } },
            orders: true,
          },
        },
      },
    }),
  ]);

  // Reverse map Xaviera productId -> DB Product
  const idToSlug = new Map<string, string>();
  for (const [slug, xavProdId] of Object.entries(XAVIERA_PRODUCT_MAP)) {
    idToSlug.set(xavProdId, slug);
  }
  const dbProductBySlug = new Map(dbProducts.map((p) => [p.slug.toLowerCase(), p]));
  const dbProductByName = new Map(
    dbProducts.map((p) => [p.name.toLowerCase().replace(/[^a-z0-9]/g, ""), p])
  );
  const existingSkuSet = new Set(dbItems.map((it) => it.sku.replace(/^XAV-/, "").trim()));

  // Build Xaviera variants lookup per matched DB product slug (for migrating legacy non-XAV SKUs like Vidio/Disney)
  const normalizeVariantName = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/\[.*?\]/g, "")
      .replace(/private/g, "privat")
      .replace(/antilimit/g, "antilmit")
      .replace(/[^a-z0-9]/g, "");

  const xavVariantsByDbProductId = new Map<string, Array<{ id: string; name: string; price: number; stock: number }>>();
  for (const prod of xavProducts) {
    const mappedSlug = idToSlug.get(prod.id);
    const normName = String(prod.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const targetDbProduct =
      (mappedSlug ? dbProductBySlug.get(mappedSlug) : undefined) ||
      dbProductByName.get(normName);
    if (!targetDbProduct) continue;

    const variants =
      prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0
        ? prod.variants
        : typeof prod.price === "number"
        ? [{ id: prod.id, name: prod.name, price: prod.price, stock: prod.stock ?? 0 }]
        : [];
    xavVariantsByDbProductId.set(
      targetDbProduct.id,
      variants.map((v: any) => ({
        id: v.id,
        name: String(v.name || prod.name),
        price: typeof v.price === "number" ? v.price : 0,
        stock: typeof v.stock === "number" ? v.stock : 0,
      }))
    );
  }

  let syncedCount = 0;
  let createdCount = 0;
  let deletedCount = 0;
  let updatedToOutOfStock = 0;
  let updatedToAvailable = 0;
  let skippedManualCount = 0;
  const updatedProductsSet = new Set<string>();
  const pendingUpdates: Array<ReturnType<typeof prisma.productItem.update>> = [];
  const pendingDeletes: string[] = [];
  const pendingCreates: Array<{
    productId: string;
    sku: string;
    name: string;
    price: number;
    supplierPrice: number;
    stockStatus: string;
    supplier: string;
    order: number;
  }> = [];

  for (const it of dbItems) {
    const isXavSku = Boolean(it.sku?.startsWith("XAV-"));
    const rawSku = it.sku ? it.sku.replace(/^XAV-/, "").trim() : "";
    let xav = xavItemMap.get(rawSku) || xavItemMap.get(it.sku);
    let migratedSku: string | undefined;

    // For legacy non-XAV items without vault AccountStock (e.g. Vidio, Disney+), match by product + variant name
    if (!xav && !isXavSku && (it._count?.accountStocks ?? 0) === 0) {
      const prodVariants = xavVariantsByDbProductId.get(it.product.id);
      if (prodVariants) {
        const normItemName = normalizeVariantName(it.name);
        const matched = prodVariants.find((v) => normalizeVariantName(v.name) === normItemName);
        if (matched && !existingSkuSet.has(matched.id)) {
          xav = { ...matched, parentName: it.product.name };
          migratedSku = `XAV-${matched.id}`;
          existingSkuSet.add(matched.id);
        }
      }
    }

    if (!xav) {
      if (isXavSku || it.supplier === "XAVIERA") {
        // Variant removed from Xaviera: delete if it has no order/vault history, else mark OUT_OF_STOCK
        const hasOrders = (it._count?.orders ?? 0) > 0;
        const hasVaultStock = (it._count?.accountStocks ?? 0) > 0;
        if (!hasOrders && !hasVaultStock) {
          pendingDeletes.push(it.id);
          updatedProductsSet.add(it.product.name);
        } else if (it.stockStatus !== "OUT_OF_STOCK") {
          pendingUpdates.push(
            prisma.productItem.update({
              where: { id: it.id },
              data: { stockStatus: "OUT_OF_STOCK" },
            })
          );
          updatedToOutOfStock++;
          updatedProductsSet.add(it.product.name);
        }
      } else if (it.supplier === "MANUAL" || it.sku?.startsWith("MANUAL-") || it.sku?.startsWith("CUSTOM-")) {
        skippedManualCount++;
      }
      continue;
    }

    const newSupplierPrice = xav.price;
    const isAvailable = xav.stock > 0;
    const newStockStatus = isAvailable ? "AVAILABLE" : "OUT_OF_STOCK";
    const newName = xav.name ? xav.name.trim() : it.name;
    const supplierPriceChanged = newSupplierPrice > 0 && newSupplierPrice !== (it.supplierPrice || 0);
    const marginBroken = newSupplierPrice > 0 && it.price <= newSupplierPrice;

    const updateData: any = {};
    if (migratedSku) updateData.sku = migratedSku;
    if (it.supplier !== "XAVIERA") updateData.supplier = "XAVIERA";
    if (newName && newName !== it.name) updateData.name = newName;
    if (newSupplierPrice !== (it.supplierPrice || 0)) updateData.supplierPrice = newSupplierPrice;
    if (newStockStatus !== it.stockStatus) updateData.stockStatus = newStockStatus;

    if (isAvailable && it.stockStatus !== "AVAILABLE") {
      updatedToAvailable++;
    } else if (!isAvailable && it.stockStatus === "AVAILABLE") {
      updatedToOutOfStock++;
    }

    // Auto-update selling price when explicitly requested OR when Xaviera changes supplier price / margin breaks
    if ((shouldUpdateSellingPrice || supplierPriceChanged || marginBroken) && newSupplierPrice > 0) {
      const calculatedPrice = calculateXavieraSellingPrice(newSupplierPrice, markup);
      if (calculatedPrice > newSupplierPrice && calculatedPrice !== it.price) {
        updateData.price = calculatedPrice;
        if (it.originalPrice && it.originalPrice <= calculatedPrice) {
          updateData.originalPrice = Math.round(calculatedPrice * 1.15);
          updateData.discountPercent = 13;
        }
      }
    }

    if (Object.keys(updateData).length > 0) {
      pendingUpdates.push(
        prisma.productItem.update({
          where: { id: it.id },
          data: updateData,
        })
      );
      updatedProductsSet.add(it.product.name);
    }

    syncedCount++;
  }

  // Auto-add new variants from Xaviera API for matched products in DB
  for (const prod of xavProducts) {
    const mappedSlug = idToSlug.get(prod.id);
    const normName = String(prod.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const targetDbProduct =
      (mappedSlug ? dbProductBySlug.get(mappedSlug) : undefined) ||
      dbProductByName.get(normName);

    if (!targetDbProduct) continue;

    const variants =
      prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0
        ? prod.variants
        : typeof prod.price === "number"
        ? [{ id: prod.id, name: prod.name, price: prod.price, stock: prod.stock ?? 0 }]
        : [];

    variants.forEach((v: any, idx: number) => {
      if (!v?.id || existingSkuSet.has(v.id)) return;
      const supplierPrice = typeof v.price === "number" ? v.price : 0;
      if (supplierPrice <= 0) return;
      const sellingPrice = calculateXavieraSellingPrice(supplierPrice, markup);
      const isAvailable = Number(v.stock ?? 0) > 0;
      pendingCreates.push({
        productId: targetDbProduct.id,
        sku: `XAV-${v.id}`,
        name: String(v.name || prod.name).trim(),
        price: sellingPrice,
        supplierPrice,
        stockStatus: isAvailable ? "AVAILABLE" : "OUT_OF_STOCK",
        supplier: "XAVIERA",
        order: 100 + idx,
      });
      existingSkuSet.add(v.id);
      if (isAvailable) updatedToAvailable++;
      else updatedToOutOfStock++;
      updatedProductsSet.add(targetDbProduct.name);
    });
  }

  if (pendingCreates.length > 0) {
    await prisma.productItem.createMany({
      data: pendingCreates,
      skipDuplicates: true,
    });
    createdCount = pendingCreates.length;
  }

  if (pendingDeletes.length > 0) {
    const delRes = await prisma.productItem.deleteMany({
      where: { id: { in: pendingDeletes } },
    });
    deletedCount = delRes.count;
  }

  // Execute updates in batches of 25 to avoid N+1 round-trips over serverless DB connections
  const BATCH_SIZE = 25;
  for (let i = 0; i < pendingUpdates.length; i += BATCH_SIZE) {
    await prisma.$transaction(pendingUpdates.slice(i, i + BATCH_SIZE));
  }

  return {
    success: true,
    totalXavieraProducts: xavProducts.length,
    syncedCount,
    createdCount,
    deletedCount,
    updatedToOutOfStock,
    updatedToAvailable,
    skippedManualCount,
    updatedProducts: Array.from(updatedProductsSet),
    message: `Berhasil menyinkronkan ${syncedCount} varian (${createdCount} baru, ${deletedCount} dihapus, ${updatedToAvailable} tersedia, ${updatedToOutOfStock} stok habis, ${skippedManualCount} manual dilewati).`,
  };
}
