// ============================================================
// Edge Function: culqi-checkout
// ============================================================
// Crea cargos (tarjeta/Yape) u órdenes de pago (QR) en Culqi.
//
// Request:
//   { order_id: string, method: 'TARJETA' | 'YAPE' | 'PLIN' | 'EFECTIVO',
//     token?: string }
//
// Response (TARJETA/YAPE directo):
//   { charge_id, status, paid, outcome }
//
// Response (QR Yape/Plin):
//   { order_id, qr_code, checkout_url, expires_at }
//
// Response (EFECTIVO):
//   { status: 'pending', message }

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const CULQI_SECRET_KEY = Deno.env.get("CULQI_SECRET_KEY") ?? ""
const CULQI_API_BASE = "https://api.culqi.com/v2"
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? ""
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""

interface CulqiCharge {
  id: string
  amount: number
  currency_code: string
  email: string
  description: string
  paid: boolean
  status: string
  outcome?: { type?: string; code?: string; merchant_message?: string }
}

interface CulqiOrder {
  id: string
  amount: number
  currency: string
  description: string
  status: string
  qr_code?: string
  checkout_url?: string
  expiration_date?: string
}

function culqiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${CULQI_SECRET_KEY}`,
  }
}

async function createCharge(params: {
  amount: number
  sourceId: string
  description: string
  metadata: Record<string, string>
}): Promise<CulqiCharge> {
  const res = await fetch(`${CULQI_API_BASE}/charges`, {
    method: "POST",
    headers: culqiHeaders(),
    body: JSON.stringify({
      amount: params.amount,
      currency_code: "PEN",
      email: "cliente@mandaditos.pe",
      source_id: params.sourceId,
      description: params.description,
      metadata: params.metadata,
    }),
  })

  const data = await res.json()
  if (!res.ok) {
    const errMsg = data?.user_message ?? data?.merchant_message ?? JSON.stringify(data)
    throw new Error(`Culqi charge error ${res.status}: ${errMsg}`)
  }
  return data as CulqiCharge
}

async function createOrder(params: {
  amount: number
  description: string
  clientReference: string
  expirationMinutes: number
}): Promise<CulqiOrder> {
  const expirationDate = new Date(
    Date.now() + params.expirationMinutes * 60 * 1000
  ).toISOString()

  const res = await fetch(`${CULQI_API_BASE}/orders`, {
    method: "POST",
    headers: culqiHeaders(),
    body: JSON.stringify({
      amount: params.amount,
      currency: "PEN",
      description: params.description,
      client_reference: params.clientReference,
      expiration_date: expirationDate,
    }),
  })

  const data = await res.json()
  if (!res.ok) {
    const errMsg = data?.user_message ?? data?.merchant_message ?? JSON.stringify(data)
    throw new Error(`Culqi order error ${res.status}: ${errMsg}`)
  }
  return data as CulqiOrder
}

async function registrarPago(params: {
  orderId: string
  providerChargeId: string
  amount: number
  method: string
}): Promise<{ id: string }> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

  const { data, error } = await supabase
    .from("payments")
    .insert({
      order_id: params.orderId,
      stripe_payment_intent_id: params.providerChargeId,
      total_amount: params.amount / 100,
      status: "PENDING",
    })
    .select("id")
    .single()

  if (error) throw error
  return data as { id: string }
}

async function confirmarPago(providerChargeId: string): Promise<boolean> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

  const { error } = await supabase
    .from("payments")
    .update({ status: "COMPLETED", captured_at: new Date().toISOString() })
    .eq("stripe_payment_intent_id", providerChargeId)
    .eq("status", "PENDING")

  return !error
}

async function actualizarEstadoPedido(
  orderId: string,
  paymentStatus: string
): Promise<void> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

  await supabase
    .from("orders")
    .update({ payment_status: paymentStatus })
    .eq("id", orderId)
}

serve(async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204 })
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      })
    }

    if (!CULQI_SECRET_KEY) {
      return new Response(
        JSON.stringify({ error: "Culqi no está configurado." }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      )
    }

    const { order_id, method, token } = await req.json()

    if (!order_id || !method) {
      return new Response(
        JSON.stringify({ error: "Faltan order_id y method." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    }

    const validMethods = ["TARJETA", "YAPE", "PLIN", "EFECTIVO"]
    if (!validMethods.includes(method)) {
      return new Response(
        JSON.stringify({ error: `Método inválido. Usa: ${validMethods.join(", ")}` }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    }

    // Buscar la orden
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, delivery_fee, payment_status, item_description, client_id")
      .eq("id", order_id)
      .single()

    if (orderError || !order) {
      return new Response(
        JSON.stringify({ error: "Orden no encontrada." }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      )
    }

    if (order.payment_status === "paid") {
      return new Response(
        JSON.stringify({ error: "La orden ya fue pagada." }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    }

    const amountInSoles = Number(order.delivery_fee)
    const amountInCents = Math.round(amountInSoles * 100)
    const description = order.item_description || "Mandadito"

    // EFECTIVO: sin pasarela
    if (method === "EFECTIVO") {
      await supabase
        .from("orders")
        .update({ payment_method: method })
        .eq("id", order_id)

      return new Response(
        JSON.stringify({
          status: "pending",
          message: "Pago acordado fuera de la app.",
          method,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    }

    // TARJETA o YAPE directo: cargo directo
    if (method === "TARJETA" || (method === "YAPE" && token)) {
      if (!token) {
        return new Response(
          JSON.stringify({ error: "Se requiere token de CulqiJS." }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        )
      }

      const charge = await createCharge({
        amount: amountInCents,
        sourceId: token,
        description,
        metadata: { orderId: order_id, method },
      })

      const payment = await registrarPago({
        orderId: order_id,
        providerChargeId: charge.id,
        amount: amountInCents,
        method,
      })

      if (charge.paid) {
        await confirmarPago(charge.id)
        await actualizarEstadoPedido(order_id, "paid")
      }

      return new Response(
        JSON.stringify({
          charge_id: charge.id,
          status: charge.paid ? "paid" : "pending",
          payment_id: payment.id,
          outcome: charge.outcome,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    }

    // PLIN o YAPE QR: crear orden de pago
    const orderResult = await createOrder({
      amount: amountInCents,
      description,
      clientReference: order_id,
      expirationMinutes: 30,
    })

    const payment = await registrarPago({
      orderId: order_id,
      providerChargeId: orderResult.id,
      amount: amountInCents,
      method,
    })

    return new Response(
      JSON.stringify({
        order_id: orderResult.id,
        qr_code: orderResult.qr_code,
        checkout_url: orderResult.checkout_url,
        expires_at: orderResult.expiration_date
          ? new Date(orderResult.expiration_date).toISOString()
          : null,
        payment_id: payment.id,
        status: "pending",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  } catch (err) {
    console.error("[culqi-checkout]", err)
    const message = err instanceof Error ? err.message : "Error desconocido"
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    )
  }
})
