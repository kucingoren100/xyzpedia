import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import ProductCustomizerClient from "@/components/ProductCustomizerClient";
import RelatedProductsSection from "@/components/RelatedProductsSection";
import ProductReviewsSection from "@/components/ProductReviewsSection";
import ShareProductButton from "@/components/ShareProductButton";
import { ArrowLeft, Clock, ShieldCheck, Zap } from "lucide-react";
import { GameCurrencyIcon, getGameCurrencyMeta } from "@/components/GameCurrencyIcon";
import { getWebCondition } from "@/lib/webCondition";
import { getDigiflazzBalanceCached } from "@/lib/digiflazz";
import { getXavieraBalanceCached, getXavieraProductsCached, getXavieraLiveVariantStock } from "@/lib/xaviera";

export const dynamic = "force-dynamic";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

const getProductBySlug = cache(async (slug: string) => {
  return await prisma.product.findUnique({
    where: { slug },
    include: {
      category: true,
      items: {
        orderBy: { order: "asc" },
      },
    },
  });
});

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);

  if (!product) {
    return {
      title: "Produk Tidak Ditemukan — XYZPEDIA",
    };
  }

  const title = `Top Up ${product.name} Murah & Legal — XYZPEDIA`;
  const description =
    product.tagline ||
    product.description ||
    `Layanan resmi ${product.name} proses instan 24 jam nonstop via QRIS di XYZPEDIA.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [
        {
          url: product.thumbnailUrl,
          alt: product.name,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [product.thumbnailUrl],
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);

  if (!product || !product.isActive) {
    notFound();
  }

  const webCondition = await getWebCondition();

  // Live balance check for Digiflazz products to auto-toggle availability
  const isDigiflazzProduct =
    product.categorySlug === "game-topup" ||
    product.categorySlug === "pulsa-ewallet" ||
    product.categorySlug === "voucher-digital" ||
    product.items.some((item) => (item as any).supplier === "DIGIFLAZZ");

  let digiBalance: number | null = null;
  if (isDigiflazzProduct) {
    try {
      digiBalance = await getDigiflazzBalanceCached();
    } catch {
      digiBalance = null;
    }
  }

  // Live balance check for Xaviera products (Akun Premium & Subscriptions)
  const isXavieraProduct =
    product.items.some((item) => (item as any).supplier === "XAVIERA" || item.sku.startsWith("XAV-")) ||
    (product.categorySlug === "akun-premium" && product.developer?.toLowerCase() !== "manual");

  let xavieraBalance: number | null = null;
  let xavieraProducts: any[] | null = null;
  if (isXavieraProduct) {
    try {
      [xavieraBalance, xavieraProducts] = await Promise.all([
        getXavieraBalanceCached(),
        getXavieraProductsCached(),
      ]);
    } catch {
      xavieraBalance = null;
      xavieraProducts = null;
    }
  }

  // Live item availability check based on supplier deposit balance (Digiflazz & Xaviera)
  const itemsWithLiveStock = product.items.map((item) => {
    // If item was already set OUT_OF_STOCK by admin in DB, keep it
    if (item.stockStatus === "OUT_OF_STOCK") {
      return item;
    }

    const supplier = (item as any).supplier || (product.categorySlug === "game-topup" ? "DIGIFLAZZ" : "MANUAL");
    const isXavieraItem =
      supplier === "XAVIERA" ||
      item.sku.startsWith("XAV-") ||
      (product.categorySlug === "akun-premium" && product.developer?.toLowerCase() !== "manual");
    const isDigiflazzItem = !isXavieraItem && supplier === "DIGIFLAZZ";

    if (isDigiflazzItem && digiBalance !== null) {
      const requiredCost = item.supplierPrice || Math.round(item.price * 0.8);
      if (requiredCost > digiBalance) {
        return {
          ...item,
          stockStatus: "OUT_OF_STOCK",
        };
      }
    }

    if (isXavieraItem && xavieraBalance !== null) {
      const requiredCost = item.supplierPrice || Math.round(item.price * 0.8);
      if (requiredCost > xavieraBalance) {
        return {
          ...item,
          stockStatus: "OUT_OF_STOCK",
        };
      }
    }

    let liveStock: number | null = null;
    if (isXavieraItem && xavieraProducts !== null) {
      liveStock = getXavieraLiveVariantStock(xavieraProducts, item.sku);
      if (liveStock !== null && liveStock <= 0) {
        return {
          ...item,
          stockStatus: "OUT_OF_STOCK",
          liveStock: 0,
        };
      }
    }

    return {
      id: item.id,
      productId: item.productId,
      sku: item.sku,
      name: item.name,
      price: item.price,
      originalPrice: item.originalPrice,
      discountPercent: item.discountPercent,
      stockStatus: item.stockStatus,
      liveStock,
      bonusText: item.bonusText,
      order: item.order,
      createdAt: item.createdAt,
    };
  });

  const liveProduct = {
    ...product,
    items: itemsWithLiveStock,
  };

  const itemPrices = liveProduct.items.map((i) => i.price).filter((p) => p > 0);
  const minPrice = itemPrices.length > 0 ? Math.min(...itemPrices) : 1000;
  const maxPrice = itemPrices.length > 0 ? Math.max(...itemPrices) : 100000;

  const reviewAgg = await prisma.review.aggregate({
    where: { productId: product.id, isPublished: true },
    _avg: { rating: true },
    _count: { id: true },
  });

  const productJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    image: product.thumbnailUrl,
    description:
      product.description ||
      `Top up ${product.name} resmi 24 jam di XYZPEDIA dengan pembayaran QRIS otomatis.`,
    brand: {
      "@type": "Brand",
      name: product.developer || "XYZPEDIA",
    },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "IDR",
      lowPrice: minPrice,
      highPrice: maxPrice,
      offerCount: product.items.length,
      availability: "https://schema.org/InStock",
      url: `https://xyzpedia.my.id/produk/${product.slug}`,
    },
    ...(reviewAgg._count.id > 0 && reviewAgg._avg.rating != null
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: reviewAgg._avg.rating.toFixed(1),
            reviewCount: String(reviewAgg._count.id),
            bestRating: "5",
            worstRating: "1",
          },
        }
      : {}),
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 py-6 space-y-6">
      {/* Schema.org Product Rich Snippet for Google Search Indexing */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(productJsonLd),
        }}
      />
      {/* Back button & Share */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/katalog"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white dark:bg-[#1f1f2e] text-carbon dark:text-white ink-border dark:border-[#38384a] rounded-full text-xs font-black shadow-[2px_2px_0px_0px_#000000] hover:bg-gray-100 dark:hover:bg-[#2a2a3c] transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[3]" />
            <span>Kembali ke Katalog</span>
          </Link>
          <span className="text-xs font-bold text-gray-500 dark:text-gray-400 truncate hidden sm:inline">
            Katalog / {product.category.name} / {product.name}
          </span>
        </div>
        <ShareProductButton productName={product.name} />
      </div>

      {/* STITCH HEADER BAR (Exact from xyzpedia_game_top_up_direct_customizer_checkout) */}
      <div className="bg-white ink-border rounded-3xl p-6 md:p-8 relative overflow-hidden shadow-[4px_4px_0px_0px_#000000]">
        {/* Background decorative stickers */}
        <div className="absolute -right-12 -top-12 w-64 h-64 bg-[#e9ccff] ink-border rounded-full -rotate-6 pointer-events-none opacity-40" />
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
          <div className="flex items-start md:items-center gap-5">
            {/* Tilted Thumbnail (Unified 4:5 Aspect Ratio matching new 960x1200 assets) */}
            <div
              className="w-20 aspect-[4/5] md:w-24 rounded-2xl ink-border bg-[#5c4ade] flex-shrink-0 overflow-hidden relative rotate-[-2deg] shadow-[2px_2px_0px_0px_#000000]"
            >
              <img
                src={product.thumbnailUrl}
                alt={product.name}
                className="w-full h-full object-cover"
              />
              {product.categorySlug === "akun-premium" ? (
                product.developer?.toLowerCase() === "manual" ? (
                  <div className="absolute bottom-0 inset-x-0 bg-[#4b5563] text-white text-[9px] text-center py-0.5 font-black uppercase flex items-center justify-center gap-1">
                    <Clock className="w-2.5 h-2.5" />
                    <span>MANUAL</span>
                  </div>
                ) : (
                  <div className="absolute bottom-0 inset-x-0 bg-[#4338ca] text-white text-[9px] text-center py-0.5 font-black uppercase flex items-center justify-center gap-1">
                    <Zap className="w-2.5 h-2.5 fill-white" />
                    <span>INSTAN</span>
                  </div>
                )
              ) : (
                <div className="absolute bottom-0 inset-x-0 bg-carbon text-white text-[9px] text-center py-0.5 font-black uppercase">
                  {product.developer || "OFFICIAL"}
                </div>
              )}
            </div>

            {/* Product Meta */}
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="bg-[#ffd731] text-carbon font-black text-[10px] uppercase px-2 py-0.5 rounded ink-border">
                  {product.category.name}
                </span>
                <span className="bg-[#55db9c] text-carbon font-black text-[10px] uppercase px-2 py-0.5 rounded ink-border">
                  100% LEGAL & RESMI
                </span>
                {product.categorySlug === "akun-premium" && (
                  product.developer?.toLowerCase() === "manual" ? (
                    <span className="bg-[#4b5563] text-white font-black text-[10px] uppercase px-2 py-0.5 rounded ink-border flex items-center gap-1 shadow-[1px_1px_0px_#000]">
                      <Clock className="w-3 h-3" />
                      <span>PROSES MANUAL (VIA WHATSAPP)</span>
                    </span>
                  ) : (
                    <span className="bg-[#4338ca] text-white font-black text-[10px] uppercase px-2 py-0.5 rounded ink-border flex items-center gap-1 shadow-[1px_1px_0px_#000]">
                      <Zap className="w-3 h-3 fill-white" />
                      <span>KREDENSIAL INSTAN 24/7</span>
                    </span>
                  )
                )}
                {product.categorySlug === "game-topup" && (
                  <span className="bg-white text-carbon font-black text-[10px] uppercase px-2 py-0.5 rounded ink-border flex items-center gap-1 shadow-[1px_1px_0px_#000]">
                    <GameCurrencyIcon slugOrName={product.slug} className="w-3.5 h-3.5" />
                    <span>Mata Uang: {getGameCurrencyMeta(product.slug).label}</span>
                  </span>
                )}
              </div>
              <h1 className="font-[var(--font-bricolage)] text-2xl md:text-3xl font-extrabold uppercase tracking-tight text-carbon">
                {product.name}
              </h1>
              <p className="text-xs font-semibold text-gray-600 max-w-lg mt-0.5">
                {product.tagline || product.description}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Checkout Experience */}
      <ProductCustomizerClient product={liveProduct} initialCondition={webCondition} />

      {/* Verified Customer Reviews */}
      <ProductReviewsSection productId={product.id} productName={product.name} />

      {/* Produk Terkait / Produk Lainnya di XYZPEDIA */}
      <RelatedProductsSection
        currentSlug={product.slug}
        categorySlug={product.categorySlug}
      />
    </div>
  );
}
