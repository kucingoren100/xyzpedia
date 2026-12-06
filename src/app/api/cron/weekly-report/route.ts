import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getNotificationSettings,
  sendTelegramMessage,
  sendEmailMessage,
  formatWeeklyReportMessage,
  generateWeeklyReportEmailHtml,
} from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const orders = await prisma.order.findMany({
      where: { createdAt: { gte: oneWeekAgo } },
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

    const dateRangeStr = `${oneWeekAgo.toLocaleDateString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
    })} - ${new Date().toLocaleDateString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
      year: "numeric",
    })}`;

    const settings = await getNotificationSettings();

    // 1. Telegram Dispatch
    if (settings.telegram.botToken && settings.telegram.chatId) {
      const msg = formatWeeklyReportMessage({
        totalOrders: orders.length,
        successOrders: successOrders.length,
        totalOmset,
        totalProfit,
        dateRange: dateRangeStr,
      });
      await sendTelegramMessage(settings.telegram.botToken, settings.telegram.chatId, msg);
    }

    // 2. Email Dispatch
    if (settings.email.recipient) {
      const html = generateWeeklyReportEmailHtml({
        totalOrders: orders.length,
        successOrders: successOrders.length,
        totalOmset,
        totalProfit,
        dateRange: dateRangeStr,
        storeName: "XYZPEDIA",
        adminUrl: "/admin",
      });
      await sendEmailMessage(
        settings.email.recipient,
        `Laporan Mingguan XYZPEDIA (${dateRangeStr})`,
        html,
        settings.email
      );
    }

    return NextResponse.json({
      success: true,
      message: "Weekly report dispatched successfully.",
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
