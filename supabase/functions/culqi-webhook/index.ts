// ============================================================
// Edge Function: culqi-webhook
// ============================================================
// Recibe notificaciones de Culqi. Verifica firma HMAC y procesa eventos.
//
// Eventos:
//   - charge.creation.succeeded → pago aprobado
//   - charge.creation.failed → pago rechazado
//   - order.status.changed → orden QR pagada o expirada

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { crypto } from "https://deno.land/std@0.168.0/crypto/mod.ts"

const CULQI_WEBHOOK_SECRET = Deno.env.get("CULQI_WEBHOOK_SECRET") ?? ""
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? ""
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""

/**
 * Verificar firma HMAC de Culqi.
 * Culqi envía: sha256={hex} en x-culqi-signature
 */
async function verifyWebhookSignature(
  body: string,
  signature: string
): Promise<boolean> {
  if (!CULQI_WEBHOOK_SECRET) {
    console.error("[webhook] CULQI_WEBHOOK_SECRET no configurado")
    return false
  }

  try {
    const expectedPrefix = "sha256="
    if (!signature.startsWith(expectedPrefix)) {
      return false
    }

    const signatureHex = signature.slice(expectedPrefix.length)

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(CULQI_WEBHOOK_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    )

    const signatureBuffer = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(body)
    )

    const computedHex = Array.from(new Uint8Array(signatureBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")

    return computedHex === signatureHex
  } catch (err) {
    console.error("[webhook] Error verificando firma:", err)
    return false
  }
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

async function marcarPagoFallido(
  providerChargeId: string,
  reason?: string
): Promise<boolean> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

  const { error } = await supabase
    .from("payments")
    .update({ status: "FAILED" })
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
    // Solo aceptar POST
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      })
    }

    // Verificar firma
    const signature = req.headers.get("x-culqi-signature")
    if (!signature) {
      console.error("[webhook] Firma faltante")
      return new Response(JSON.stringify({ error: "Missing signature" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    const body = await req.text()
    const valid = await verifyWebhookSignature(body, signature)
    if (!valid) {
      console.error("[webhook] Firma inválida")
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    const event = JSON.parse(body)
    const eventType = event?.type
    const eventData = event?.data?.object

    console.log(`[webhook-culqi] Evento: ${eventType}`, eventData?.id)

    if (!eventType || !eventData) {
      return new Response(JSON.stringify({ error: "Invalid event payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    switch (eventType) {
      case "charge.creation.succeeded": {
        const chargeId = eventData.id
        const orderId = eventData.metadata?.orderId

        if (orderId) {
          await confirmarPago(chargeId)
          await actualizarEstadoPedido(orderId, "paid")
          console.log(`[webhook-culqi] Pago confirmado: ${chargeId} → orden ${orderId}`)
        }
        break
      }

      case "charge.creation.failed": {
        const chargeId = eventData.id
        const orderId = eventData.metadata?.orderId

        await marcarPagoFallido(chargeId, eventData.outcome?.merchant_message)

        if (orderId) {
          await actualizarEstadoPedido(orderId, "payment_failed")
          console.log(`[webhook-culqi] Pago fallido: ${chargeId} → orden ${orderId}`)
        }
        break
      }

      case "order.status.changed": {
        const culqiOrderId = eventData.id
        const orderRef = eventData.client_reference
        const orderStatus = eventData.status

        if (orderRef && orderStatus === "paid") {
          await confirmarPago(culqiOrderId)
          await actualizarEstadoPedido(orderRef, "paid")
          console.log(`[webhook-culqi] Orden QR pagada: ${culqiOrderId} → orden ${orderRef}`)
        } else if (orderRef && orderStatus === "expired") {
          await marcarPagoFallido(culqiOrderId, "QR expirado")
          console.log(`[webhook-culqi] Orden QR expirada: ${culqiOrderId}`)
        }
        break
      }

      default:
        console.log(`[webhook-culqi] Evento no manejado: ${eventType}`)
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    console.error("[webhook-culqi]", err)
    return new Response(JSON.stringify({ error: "Webhook processing error" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
})
