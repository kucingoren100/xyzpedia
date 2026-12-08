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

  // Fetch all premium account products & items from DB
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

  let syncedCount = 0;
  let createdCount = 0;
  let updatedToOutOfStock = 0;
  let updatedToAvailable = 0;
  let skippedManualCount = 0;
  const updatedProductsSet = new Set<string>();
  const pendingUpdates: Array<ReturnType<typeof prisma.productItem.update>> = [];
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
    // Only skip genuine manual/custom items (never skip XAV- SKUs even if supplier defaulted to MANUAL)
    const isXavSku = Boolean(it.sku?.startsWith("XAV-"));
    const isExplicitManual =
      !isXavSku &&
      (it.supplier === "MANUAL" ||
        it.sku?.startsWith("MANUAL-") ||
        it.sku?.startsWith("CUSTOM-"));

    if (isExplicitManual) {
      skippedManualCount++;
      continue;
    }

    const rawSku = it.sku ? it.sku.replace(/^XAV-/, "").trim() : "";
    const xav = xavItemMap.get(rawSku) || xavItemMap.get(it.sku);

    if (xav) {
      const newSupplierPrice = xav.price;
      const isAvailable = xav.stock > 0;
      const newStockStatus = isAvailable ? "AVAILABLE" : "OUT_OF_STOCK";

      const updateData: any = {
        supplierPrice: newSupplierPrice,
        supplier: "XAVIERA",
        stockStatus: newStockStatus,
      };

      if (isAvailable && it.stockStatus !== "AVAILABLE") {
        updatedToAvailable++;
      } else if (!isAvailable && it.stockStatus === "AVAILABLE") {
        updatedToOutOfStock++;
      }

      if (shouldUpdateSellingPrice && newSupplierPrice > 0) {
        const calculatedPrice = calculateXavieraSellingPrice(newSupplierPrice, markup);
        // Only update selling price if higher than supplier price or currently 0
        if (calculatedPrice > newSupplierPrice) {
          updateData.price = calculatedPrice;
          if (it.originalPrice && it.originalPrice <= calculatedPrice) {
            updateData.originalPrice = Math.round(calculatedPrice * 1.15);
            updateData.discountPercent = 13;
          }
        }
      }

      pendingUpdates.push(
        prisma.productItem.update({
          where: { id: it.id },
          data: updateData,
        })
      );

      syncedCount++;
      updatedProductsSet.add(it.product.name);
    }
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
    updatedToOutOfStock,
    updatedToAvailable,
    skippedManualCount,
    updatedProducts: Array.from(updatedProductsSet),
    message: `Berhasil menyinkronkan ${syncedCount} varian (${createdCount} varian baru ditambahkan, ${updatedToAvailable} tersedia, ${updatedToOutOfStock} stok habis, ${skippedManualCount} manual dilewati).`,
  };
}
