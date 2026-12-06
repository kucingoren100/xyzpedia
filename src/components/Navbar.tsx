"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState, useEffect, useRef } from "react";
import { ChevronDown, Truck } from "lucide-react";
import TopMarquee from "./TopMarquee";
import BrandLogo from "./BrandLogo";
import { ThemeToggle } from "./ThemeProvider";

const MORE_LINKS = [
  { label: "Kalkulator MLBB", href: "/kalkulator" },
  { label: "Bantuan & FAQ", href: "/bantuan" },
  { label: "Kebijakan & Garansi", href: "/kebijakan" },
];

function NavLinks() {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const moreOpen = openPath === pathname;
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenPath(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const navItemClass = (active: boolean) =>
    `whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors ${
      active
        ? "bg-[#ffd731] text-black ink-border shadow-[1.5px_1.5px_0px_0px_#000000]"
        : "text-carbon dark:text-gray-200 hover:text-[#fb4903] dark:hover:text-[#ffd731]"
    }`;

  return (
    <nav className="flex items-center gap-1.5 lg:gap-3 text-[11px] lg:text-xs font-black uppercase tracking-wider">
      <Link href="/" prefetch={true} className={navItemClass(pathname === "/")}>
        Beranda
      </Link>
      <Link
        href="/katalog"
        prefetch={true}
        className={navItemClass(pathname === "/katalog")}
      >
        Daftar Produk
      </Link>
      <Link
        href="/daftar-harga"
        prefetch={true}
        className={navItemClass(pathname === "/daftar-harga")}
      >
        Daftar Harga
      </Link>

      {/* Dropdown Lainnya */}
      <div className="relative" ref={dropdownRef}>
        <button
          type="button"
          onClick={() => setOpenPath((prev) => (prev === pathname ? null : pathname))}
          aria-expanded={moreOpen}
          className={`inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
            moreOpen ||
            pathname === "/bantuan" ||
            pathname === "/kalkulator" ||
            pathname === "/kebijakan"
              ? "text-[#fb4903] dark:text-[#ffd731]"
              : "text-carbon dark:text-gray-200 hover:text-[#fb4903] dark:hover:text-[#ffd731]"
          }`}
        >
          <span>Lainnya</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-200 ${
              moreOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {moreOpen && (
          <div className="absolute right-0 top-full mt-2 w-52 bg-white dark:bg-[#1f1f2e] ink-border dark:border-[#38384a] rounded-2xl p-1.5 shadow-[4px_4px_0px_0px_#000000] z-50">
            {MORE_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpenPath(null)}
                className="block px-3 py-2 rounded-xl text-[11px] font-bold text-carbon dark:text-gray-200 hover:bg-[#ffd731] hover:text-black dark:hover:bg-[#ffd731] dark:hover:text-black transition-colors"
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}

export default function Navbar() {
  const pathname = usePathname();

  // Smart Hide on Scroll Down, Show on Scroll Up
  const [isVisible, setIsVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;
          const prevScrollY = lastScrollYRef.current;
          const diff = currentScrollY - prevScrollY;

          if (currentScrollY < 60) {
            setIsVisible(true);
          } else if (diff > 8 && currentScrollY > 120) {
            setIsVisible(false);
          } else if (diff < -8) {
            setIsVisible(true);
          }

          lastScrollYRef.current = currentScrollY;
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  if (
    pathname?.startsWith("/admin") ||
    pathname?.startsWith("/struk") ||
    (typeof window !== "undefined" &&
      (window.location.pathname.startsWith("/admin") ||
        window.location.pathname.startsWith("/struk")))
  ) {
    return null;
  }

  return (
    <div
      className={`sticky top-0 z-50 w-full transition-transform duration-300 ease-in-out shadow-[0_4px_12px_rgba(0,0,0,0.12)] ${
        isVisible ? "translate-y-0" : "-translate-y-full"
      }`}
    >
      {/* 1. Top Marquee Announcement */}
      <TopMarquee />

      {/* 2. Top Navigation Bar */}
      <header className="bg-[#ffffff] dark:bg-[#181824] border-b border-[#000000] dark:border-[#38384a]">
        <div className="flex justify-between items-center w-full px-4 sm:px-6 md:px-8 py-2 sm:py-2.5 max-w-6xl mx-auto gap-3">
          {/* Brand Logo */}
          <div className="flex items-center shrink-0">
            <BrandLogo
              asLink
              href="/"
              size="md"
              imgClassName="h-[40px] sm:h-[44px] md:h-[48px] w-auto object-contain transition-transform duration-200 group-hover:scale-105"
            />
          </div>

          {/* Centered Desktop Nav */}
          <div className="hidden md:flex flex-1 items-center justify-center px-2">
            <Suspense
              fallback={
                <nav className="flex items-center gap-3 text-xs font-black uppercase tracking-wider text-carbon dark:text-gray-200">
                  <Link href="/">Beranda</Link>
                  <Link href="/katalog">Daftar Produk</Link>
                  <Link href="/daftar-harga">Daftar Harga</Link>
                </nav>
              }
            >
              <NavLinks />
            </Suspense>
          </div>

          {/* Trailing Actions: Theme Toggle & Track Order */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle size="md" />

            <Link
              href="/cek-transaksi"
              className="hidden md:flex bg-[#ffd731] text-black dark:bg-[#ffd731] dark:text-black text-[11px] lg:text-xs font-black uppercase px-3.5 py-1.5 sm:py-2 rounded-full ink-border hover:scale-[1.02] active:scale-[0.98] transition-transform items-center gap-1.5 shadow-[2px_2px_0px_0px_#000000] whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>Lacak Pesanan</span>
            </Link>
          </div>
        </div>
      </header>
    </div>
  );
}
