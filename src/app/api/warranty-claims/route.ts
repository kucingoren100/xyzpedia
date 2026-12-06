import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, checkRateLimitDb, getClientIp } from "@/lib/rateLimit";
import { z } from "zod";

const warrantyClaimSchema = z.object({
  invoiceNumber: z.string().trim().min(5, "Nomor Invoice wajib diisi.").max(100),
  customerPhone: z.string().trim().min(8).max(30),
  customerEmail: z.string().trim().email().max(120).optional().or(z.literal("")),
  issueType: z.string().trim().max(50).optional(),
  description: z
    .string()
    .trim()
    .min(10, "Mohon jelaskan kendala Anda secara detail (minimal 10 karakter).")
    .max(2000, "Deskripsi kendala terlalu panjang."),
  proofImageUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
});

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const rl = await checkRateLimitDb(`warranty-claim:${clientIp}`, {
      intervalMs: 60 * 1000,
      max: 5,
    });
    if (!rl.success) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan. Silakan coba 1 menit lagi." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Data permintaan tidak valid." }, { status: 400 });
    }

    const parsed = warrantyClaimSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data klaim tidak valid." },
        { status: 400 }
      );
    }

    const { invoiceNumber, customerPhone, customerEmail, issueType, description, proofImageUrl } =
      parsed.data;

    const cleanPhone = customerPhone.trim();
    if (cleanPhone.includes("*") || cleanPhone.replace(/\D/g, "").length < 8) {
      return NextResponse.json(
        { error: "Nomor WhatsApp aktif wajib diisi lengkap (bukan nomor tersensor) untuk konfirmasi solusi." },
        { status: 400 }
      );
    }

    const cleanDesc = description.trim();

    // Check if order exists
    const order = await prisma.order.findUnique({
      where: { invoiceNumber: invoiceNumber.trim() },
    });

    if (!order) {
      return NextResponse.json(
        { error: "Pesanan dengan nomor invoice tersebut tidak ditemukan." },
        { status: 404 }
      );
    }

    if (order.status === "PENDING" || order.status === "EXPIRED" || order.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Garansi hanya berlaku untuk pesanan yang telah dibayar atau selesai." },
        { status: 400 }
      );
    }

    // Check for open existing tickets (do NOT return raw claim PII in error response)
    const existingOpenClaim = await prisma.warrantyClaim.findFirst({
      where: {
        invoiceNumber: order.invoiceNumber,
        status: { in: ["PENDING", "IN_REVIEW"] },
      },
      select: { id: true, status: true },
    });

    if (existingOpenClaim) {
      return NextResponse.json(
        {
          error:
            "Tiket klaim garansi untuk invoice ini sedang dalam proses pemeriksaan tim support kami.",
        },
        { status: 400 }
      );
    }

    const claim = await prisma.warrantyClaim.create({
      data: {
        invoiceNumber: order.invoiceNumber,
        customerPhone: cleanPhone,
        customerEmail: customerEmail ? String(customerEmail).trim() : order.customerEmail,
        issueType: String(issueType || "ITEM_BELUM_MASUK"),
        description: cleanDesc,
        proofImageUrl: proofImageUrl ? String(proofImageUrl).trim() : null,
        status: "PENDING",
      },
    });

    return NextResponse.json({
      success: true,
      message: "Pengajuan klaim garansi berhasil dikirim. Tim kami akan segera menindaklanjuti.",
      claim,
    });
  } catch (error: any) {
    console.error("[API WARRANTY CLAIM POST] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengirim pengajuan klaim garansi." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
    const rl = checkRateLimit(`warranty-claim-get:${clientIp}`, {
      intervalMs: 60 * 1000,
      max: 20,
    });
    if (!rl.success) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan. Silakan tunggu 1 menit." },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const invoiceNumber = searchParams.get("invoiceNumber");

    if (!invoiceNumber) {
      return NextResponse.json({ error: "Invoice number required" }, { status: 400 });
    }

    const claims = await prisma.warrantyClaim.findMany({
      where: { invoiceNumber: invoiceNumber.trim() },
      orderBy: { createdAt: "desc" },
    });

    const sanitizedClaims = claims.map((c) => ({
      id: c.id,
      invoiceNumber: c.invoiceNumber,
      customerPhone: c.customerPhone
        ? `${c.customerPhone.slice(0, 4)}****${c.customerPhone.slice(-3)}`
        : null,
      customerEmail: c.customerEmail
        ? `${c.customerEmail.slice(0, 2)}***@${c.customerEmail.split("@")[1] || ""}`
        : null,
      issueType: c.issueType,
      description: c.description,
      proofImageUrl: c.proofImageUrl,
      status: c.status,
      adminNotes: c.adminNotes,
      createdAt: c.createdAt,
      resolvedAt: c.resolvedAt,
    }));

    return NextResponse.json({ success: true, claims: sanitizedClaims });
  } catch (error: any) {
    console.error("[API WARRANTY CLAIM GET] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil data klaim garansi." },
      { status: 500 }
    );
  }
}
