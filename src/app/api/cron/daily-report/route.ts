import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getNotificationSettings,
  sendTelegramMessage,
  sendEmailMessage,
  formatDailyReportMessage,
  generateDailyReportEmailHtml,
} from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    // Compute start of today in WIB (Asia/Jakarta, UTC+7)
    const wibOffsetMs = 7 * 60 * 60 * 1000;
    const nowWib = new Date(Date.now() + wibOffsetMs);
    const startOfDay = new Date(
      Date.UTC(nowWib.getUTCFullYear(), nowWib.getUTCMonth(), nowWib.getUTCDate()) - wibOffsetMs
    );

    const orders = await prisma.order.findMany({
      where: { createdAt: { gte: startOfDay } },
      select: {
        status: true,
        totalAmount: true,
        productItem: { select: { supplierPrice: true, price: true } },
      },
    });

    const successOrders = orders.filter(
      (o) => o.status === "PAID" || o.status === "PROCESSING" || o.status === "SUCCESS"
    );

    const totalOmset = successOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    const totalProfit = successOrders.reduce((sum, o) => {
      const cost = o.productItem.supplierPrice || Math.round(o.productItem.price * 0.8);
      return sum + Math.max(0, o.totalAmount - cost);
    }, 0);

    const dateStr = new Date().toLocaleDateString("id-ID", {
      timeZone: "Asia/Jakarta",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const settings = await getNotificationSettings();

    // 1. Telegram Dispatch
    if (settings.telegram.botToken && settings.telegram.chatId) {
      const msg = formatDailyReportMessage({
        totalOrders: orders.length,
        successOrders: successOrders.length,
        totalOmset,
        totalProfit,
        date: dateStr,
      });
      await sendTelegramMessage(settings.telegram.botToken, settings.telegram.chatId, msg);
    }

    // 2. Email Dispatch
    if (settings.email.recipient) {
      const html = generateDailyReportEmailHtml({
        totalOrders: orders.length,
        successOrders: successOrders.length,
        totalOmset,
        totalProfit,
        date: dateStr,
      });
      await sendEmailMessage(
        settings.email.recipient,
        `Laporan Harian XYZPEDIA - ${dateStr}`,
        html,
        settings.email
      );
    }

    return NextResponse.json({
      success: true,
      message: "Daily report dispatched successfully.",
      stats: {
        totalOrders: orders.length,
        successOrders: successOrders.length,
        totalOmset,
        totalProfit,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
