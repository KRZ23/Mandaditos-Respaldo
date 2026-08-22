// ============================================================
// Edge Function: culqi-webhook
// ============================================================
// Recibe notificaciones de Culqi. Verifica Basic Auth y procesa eventos.
//
// Culqi usa Basic Authentication para webhooks:
//   Authorization: Basic base64(username:password)
//
// Eventos:
//   - charge.creation.succeeded → pago aprobado
//   - charge.creation.failed → pago rechazado
//   - order.status.changed → orden QR pagada o expirada

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const CULQI_WEBHOOK_USER = Deno.env.get("CULQI_WEBHOOK_USER") ?? ""
const CULQI_WEBHOOK_PASS = Deno.env.get("CULQI_WEBHOOK_PASS") ?? ""
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? ""
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""

/**
 * Verificar Basic Authentication de Culqi.
 * Culqi envía: Authorization: Basic base64(username:password)
 */
function verifyBasicAuth(authHeader: string | null): boolean {
  if (!authHeader) {
    console.error("[webhook] Authorization header faltante")
    return false
  }

  if (!CULQI_WEBHOOK_USER || !CULQI_WEBHOOK_PASS) {
    console.error("[webhook] CULQI_WEBHOOK_USER/CULQI_WEBHOOK_PASS no configurados")
    return false
  }

  const parts = authHeader.split(" ")
  if (parts.length !== 2 || parts[0] !== "Basic") {
    console.error("[webhook] Formato de Authorization inválido")
    return false
  }

  try {
    const decoded = atob(parts[1])
    const [username, password] = decoded.split(":")

    if (username !== CULQI_WEBHOOK_USER || password !== CULQI_WEBHOOK_PASS) {
      console.error("[webhook] Credenciales inválidas")
      return false
    }

    return true
  } catch (err) {
    console.error("[webhook] Error decodificando Basic Auth:", err)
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
  _reason?: string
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

    // Verificar Basic Authentication
    const authHeader = req.headers.get("Authorization")
    if (!verifyBasicAuth(authHeader)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    const body = await req.text()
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
