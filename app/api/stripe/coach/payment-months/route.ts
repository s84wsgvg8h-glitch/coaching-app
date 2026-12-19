import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { assertCoachLike } from "@/lib/coachApiAuth";
import { getStripe } from "@/lib/stripe";
import { stripeConnectOptions } from "@/lib/stripeConnect";

type MonthKey = string; // YYYY-MM

type InvoiceRow = {
  id: string;
  customerId: string | null;
  subscriptionId: string | null;
  status: string | null;
  amountPaid: number;
  currency: string;
  created: number;
  periodStart: number | null;
  periodEnd: number | null;
  monthKey: MonthKey;
  customerName: string | null;
  customerEmail: string | null;
};

function monthKeyFromUnix(unix: number): MonthKey {
  const date = new Date(unix * 1000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function resolveCustomerId(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
): string | null {
  if (!customer) return null;
  if (typeof customer === "string") return customer;
  if ("deleted" in customer && customer.deleted) return null;
  return customer.id;
}

function resolveSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parent = invoice.parent?.subscription_details?.subscription;
  if (typeof parent === "string" && parent) return parent;
  if (parent && typeof parent === "object" && "id" in parent) {
    return parent.id;
  }
  const legacy = (invoice as { subscription?: string | { id?: string } | null })
    .subscription;
  if (typeof legacy === "string" && legacy) return legacy;
  if (legacy && typeof legacy === "object" && legacy.id) return legacy.id;
  return null;
}

async function listInvoices(
  connectAccountId: string,
  status: Stripe.InvoiceListParams.Status,
) {
  const stripe = getStripe();
  if (!stripe) return [] as Stripe.Invoice[];
  const options = stripeConnectOptions(connectAccountId);
  const rows: Stripe.Invoice[] = [];
  let startingAfter: string | undefined;

  while (true) {
    const page = await stripe.invoices.list(
      {
        limit: 100,
        status,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      },
      options,
    );
    rows.push(...page.data);
    if (!page.has_more || page.data.length === 0) break;
    startingAfter = page.data[page.data.length - 1]?.id;
    if (!startingAfter) break;
  }

  return rows;
}

export async function GET(request: NextRequest) {
  const auth = await assertCoachLike(request);
  if (auth.error || !auth.db || !auth.userId) {
    return NextResponse.json(
      { error: auth.error ?? "Geen toegang." },
      { status: auth.error === "Niet ingelogd." ? 401 : 403 },
    );
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      { error: "Stripe is nog niet geconfigureerd.", configured: false },
      { status: 503 },
    );
  }

  const { data: coachProfile, error: coachError } = await auth.db
    .from("profiles")
    .select("stripe_connect_account_id")
    .eq("id", auth.userId)
    .maybeSingle();

  if (coachError) {
    return NextResponse.json({ error: coachError.message }, { status: 500 });
  }

  const connectAccountId =
    (coachProfile?.stripe_connect_account_id as string | null)?.trim() || null;
  if (!connectAccountId) {
    return NextResponse.json(
      { error: "Koppel eerst Stripe via Betalingen." },
      { status: 404 },
    );
  }

  const { data: athletes, error: athletesError } = await auth.db
    .from("profiles")
    .select("id, full_name, betaling_prijs, betaling_dag, stripe_customer_id")
    .eq("coach_id", auth.userId)
    .eq("role", "atleet")
    .order("full_name", { ascending: true });

  if (athletesError) {
    return NextResponse.json({ error: athletesError.message }, { status: 500 });
  }

  try {
    const [paid, open, uncollectible] = await Promise.all([
      listInvoices(connectAccountId, "paid"),
      listInvoices(connectAccountId, "open"),
      listInvoices(connectAccountId, "uncollectible"),
    ]);

    const invoices: InvoiceRow[] = [...paid, ...open, ...uncollectible].map(
      (invoice) => {
        const created = invoice.created || 0;
        const periodStart = invoice.period_start || null;
        return {
          id: invoice.id,
          customerId: resolveCustomerId(invoice.customer),
          subscriptionId: resolveSubscriptionId(invoice),
          status: invoice.status || null,
          amountPaid: invoice.amount_paid || 0,
          currency: invoice.currency || "eur",
          created,
          periodStart,
          periodEnd: invoice.period_end || null,
          monthKey: monthKeyFromUnix(periodStart || created),
          customerName: invoice.customer_name || null,
          customerEmail: invoice.customer_email || null,
        };
      },
    );

    return NextResponse.json({
      connectAccountId,
      generatedAt: new Date().toISOString(),
      athletes: athletes || [],
      invoices,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Invoices laden mislukt.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
