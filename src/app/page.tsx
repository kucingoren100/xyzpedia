import { prisma } from "@/lib/prisma";
import HeroBanner from "@/components/HeroBanner";
import PromoBannerCarousel from "@/components/PromoBannerCarousel";
import StorefrontClient from "@/components/StorefrontClient";
import FlashSaleSection from "@/components/FlashSaleSection";
import SecurityTrustBanner from "@/components/SecurityTrustBanner";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [categories, products, banners, reviewAgg] = await Promise.all([
    prisma.category.findMany({
      orderBy: { order: "asc" },
    }),
    prisma.product.findMany({
      where: { isActive: true },
      include: {
        items: {
          select: {
            id: true,
            name: true,
            price: true,
            originalPrice: true,
            discountPercent: true,
            stockStatus: true,
          },
        },
      },
      orderBy: [
        { category: { order: "asc" } },
        { name: "asc" },
      ],
    }),
    prisma.banner.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
    }),
    prisma.review.aggregate({
      where: { isPublished: true },
      _avg: { rating: true },
      _count: { id: true },
    }),
  ]);

  const categoryCounts: Record<string, number> = {};
  for (const product of products) {
    categoryCounts[product.categorySlug] = (categoryCounts[product.categorySlug] || 0) + 1;
  }

  const reviewStats = {
    averageRating:
      reviewAgg._count.id > 0 && reviewAgg._avg.rating != null
        ? Number(reviewAgg._avg.rating.toFixed(1))
        : null,
    totalReviews: reviewAgg._count.id || 0,
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-6 space-y-6 sm:space-y-8 md:space-y-10">
      {/* Promotional Hero Section */}
      <HeroBanner
        categoryCounts={categoryCounts}
        totalProducts={products.length}
        reviewStats={reviewStats}
      />

      {/* Dynamic Graphic Banner Carousel */}
      {banners.length > 0 && <PromoBannerCarousel banners={banners} />}

      {/* Real-Time Flash Sale with Limited Quota */}
      <FlashSaleSection products={products} />

      {/* Interactive Catalog and Filtering */}
      <StorefrontClient categories={categories} products={products} />

      {/* Security Trust Badges & Anti-Fraud Banner */}
      <SecurityTrustBanner />
    </div>
  );
}
