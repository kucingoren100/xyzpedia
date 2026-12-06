"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronRight,
  Gamepad2,
  ShieldCheck,
  Star,
  Ticket,
  Tv,
  Wallet,
} from "lucide-react";

interface HeroBannerProps {
  categoryCounts?: Record<string, number>;
  totalProducts?: number;
  reviewStats?: {
    averageRating: number | null;
    totalReviews: number;
  };
}

const ROTATING_HEADLINES = [
  "Top Up Mobile Legends",
  "Beli Netflix Premium",
  "Top Up Free Fire",
  "Beli YouTube & Spotify",
  "Beli CapCut & Canva",
  "Voucher Steam Wallet",
];

const CATEGORY_CARDS = [
  {
    slug: "game-topup",
    title: "Top Up Game",
    subtitle: "Diamond, UC & voucher game",
    href: "/katalog?cat=game-topup",
    icon: Gamepad2,
    iconBg: "bg-[#ffd731] text-black",
  },
  {
    slug: "akun-premium",
    title: "Akun Premium",
    subtitle: "Streaming, musik & aplikasi",
    href: "/katalog?cat=akun-premium",
    icon: Tv,
    iconBg: "bg-[#5c4ade] text-white",
  },
  {
    slug: "voucher-digital",
    title: "Voucher Digital",
    subtitle: "Steam, Google Play & PSN",
    href: "/katalog?cat=voucher-digital",
    icon: Ticket,
    iconBg: "bg-[#55db9c] text-black",
  },
  {
    slug: "pulsa-ewallet",
    title: "Pulsa & E-Wallet",
    subtitle: "GoPay, ShopeePay, DANA & pulsa",
    href: "/katalog?cat=pulsa-ewallet",
    icon: Wallet,
    iconBg: "bg-[#fb4903] text-white",
  },
];

export default function HeroBanner({
  categoryCounts = {},
  totalProducts = 0,
  reviewStats,
}: HeroBannerProps) {
  const [headlineIndex, setHeadlineIndex] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setIsAnimating(true);
      setTimeout(() => {
        setHeadlineIndex((prev) => (prev + 1) % ROTATING_HEADLINES.length);
        setIsAnimating(false);
      }, 220);
    }, 2800);

    return () => clearInterval(interval);
  }, []);

  const hasReviews = Boolean(
    reviewStats && reviewStats.totalReviews > 0 && reviewStats.averageRating !== null
  );

  return (
    <section className="relative w-full" id="hero">
      <div className="relative bg-gradient-to-br from-[#f4f8ff] via-[#fffdf6] to-[#f4ecff] dark:bg-none dark:bg-[#12121d] rounded-[24px] sm:rounded-[32px] ink-border dark:border-[#38384a] p-5 sm:p-8 md:p-10 lg:p-12 overflow-hidden shadow-[4px_4px_0px_0px_#000000]">
        {/* Subtle Pop-Brutalism Decorative Blobs */}
        <div className="absolute -top-16 -right-16 w-64 h-64 bg-[#ffd731]/25 dark:bg-[#ffd731]/5 rounded-full pointer-events-none blur-2xl" />
        <div className="absolute -bottom-20 left-1/4 w-72 h-72 bg-[#5c4ade]/15 dark:bg-[#5c4ade]/10 rounded-full pointer-events-none blur-2xl" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-center">
          {/* Left Column: Rotating Headline + Subtext + CTAs + Honest Review/Catalog Pill */}
          <div className="lg:col-span-7 flex flex-col items-start space-y-4 sm:space-y-5">
            <h1 className="font-[var(--font-bricolage)] text-2xl sm:text-4xl lg:text-[44px] xl:text-[50px] font-black leading-[1.05] tracking-tight">
              <span
                className={`block text-[#fb4903] dark:text-[#ffd731] transition-all duration-200 ${
                  isAnimating
                    ? "opacity-0 -translate-y-2"
                    : "opacity-100 translate-y-0"
                }`}
              >
                {ROTATING_HEADLINES[headlineIndex]}
              </span>
              <span className="block text-carbon dark:text-white mt-0.5 sm:mt-1">
                otomatis tanpa login.
              </span>
            </h1>

            <p className="hero-subtext font-[var(--font-hanken)] text-xs sm:text-base font-semibold text-carbon/80 dark:text-gray-300 max-w-xl leading-relaxed">
              Top up game, akun premium, voucher digital, dan saldo e-wallet dalam satu toko.
              Bayar lewat QRIS otomatis, lalu pantau pesananmu langsung di halaman transaksi.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full sm:w-auto pt-1">
              <Link
                href="/katalog"
                className="px-6 py-3 rounded-full bg-carbon text-white dark:bg-[#ffd731] dark:text-black ink-border text-xs sm:text-sm font-black uppercase tracking-wider hover:scale-[1.02] active:scale-[0.98] transition-transform flex items-center justify-center gap-2 shadow-[3px_3px_0px_0px_#ffd731] dark:shadow-[3px_3px_0px_0px_#000000]"
              >
                <span>Jelajahi Katalog</span>
                <ArrowRight className="w-4 h-4" />
              </Link>

              <Link
                href="/cek-transaksi"
                className="px-6 py-3 rounded-full bg-white dark:bg-[#1f1f2e] text-carbon dark:text-white ink-border dark:border-[#38384a] text-xs sm:text-sm font-black uppercase tracking-wider hover:scale-[1.02] active:scale-[0.98] transition-transform flex items-center justify-center gap-2 shadow-[2px_2px_0px_0px_#000000]"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Lacak Pesanan</span>
              </Link>
            </div>

            {/* Real DB Review / Catalog Info Pill */}
            <div className="inline-flex items-center gap-2 bg-white dark:bg-[#1f1f2e] px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full ink-border dark:border-[#38384a] text-xs font-bold shadow-[2px_2px_0px_0px_#000000] max-w-full">
              {hasReviews ? (
                <>
                  <Star className="w-3.5 h-3.5 text-[#ffd731] fill-[#ffd731] shrink-0" />
                  <span className="hero-rating-text text-black dark:text-gray-100 text-[11px] sm:text-xs font-semibold">
                    <strong>{reviewStats!.averageRating!.toFixed(1)}</strong> dari{" "}
                    {reviewStats!.totalReviews.toLocaleString("id-ID")} ulasan terverifikasi
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#55db9c] shrink-0" />
                  <span className="hero-rating-text text-black dark:text-gray-100 text-[11px] sm:text-xs font-semibold">
                    {totalProducts > 0
                      ? `${totalProducts} layanan resmi aktif • QRIS 0% biaya admin`
                      : "Jalur API resmi • QRIS otomatis 24 jam"}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Right Column: 4 Interactive Category Cards (2x2 on mobile/tablet, vertical stack on desktop) */}
          <div className="lg:col-span-5 grid grid-cols-2 lg:grid-cols-1 gap-2 sm:gap-3">
            {CATEGORY_CARDS.map((cat) => {
              const Icon = cat.icon;
              const count = categoryCounts[cat.slug] ?? 0;

              return (
                <Link
                  key={cat.slug}
                  href={cat.href}
                  className="group flex items-center justify-between gap-2 sm:gap-3 bg-white dark:bg-[#1b1b29] hover:bg-[#fff9db] dark:hover:bg-[#232336] ink-border dark:border-[#38384a] hover:border-[#fb4903] dark:hover:border-[#ffd731] rounded-2xl p-2.5 sm:p-3.5 shadow-[3px_3px_0px_0px_#000000] transition-all duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl ${cat.iconBg} ink-border flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_0px_#000000]`}
                    >
                      <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>

                    <div className="min-w-0">
                      <div className="font-[var(--font-bricolage)] text-xs sm:text-sm font-black text-carbon dark:text-white truncate">
                        {cat.title}
                      </div>
                      <div className="hidden sm:block text-[11px] font-semibold text-gray-600 dark:text-gray-400 truncate">
                        {cat.subtitle}
                      </div>
                      {count > 0 && (
                        <div className="text-[10px] font-black text-[#fb4903] dark:text-[#ffd731] sm:mt-0.5 truncate">
                          {count} layanan
                        </div>
                      )}
                    </div>
                  </div>

                  <span className="hidden sm:flex w-7 h-7 rounded-full bg-gray-100 dark:bg-[#2a2a3d] ink-border dark:border-[#38384a] items-center justify-center shrink-0 text-carbon dark:text-gray-200 group-hover:bg-[#ffd731] group-hover:text-black transition-colors">
                    <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
