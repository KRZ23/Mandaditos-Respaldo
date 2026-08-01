import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

// Webhook de TAYPI: notifica payment.completed / payment.expired.
// Verificación obligatoria: HMAC-SHA256(webhook_secret, raw_body) contra el
// header `Taypi-Signature: sha256={hex}`. Ver docs.taypi.pe/webhooks.
const TAYPI_WEBHOOK_SECRET = Deno.env.get("TAYPI_WEBHOOK_SECRET") ?? ""

// Comparación en tiempo constante (evita timing attacks en la firma).
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function expectedSignature(rawBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(TAYPI_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody),
  )
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

serve(async (req) => {
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      })
    }

    const signatureHeader = req.headers.get("taypi-signature") ?? ""
    const receivedSignature = signatureHeader.replace("sha256=", "")

    // El body crudo (sin parsear) es lo que se firma — no usar req.json() antes.
    const rawBody = await req.text()

    const valid = await expectedSignature(rawBody).then((expected) =>
      timingSafeEqualHex(expected, receivedSignature)
    )

    if (!valid) {
      console.error("[taypi-webhook] firma inválida")
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    const event = JSON.parse(rawBody)
    const { payment_id, reference: orderId, amount, payer_wallet } = event

    if (!orderId || !payment_id) {
      return new Response(JSON.stringify({ error: "Missing fields" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    )

    // Idempotencia: si ya procesamos este pago, responder 200 sin repetir.
    const { data: existing } = await supabase
      .from("payments")
      .select("id, status")
      .eq("provider_payment_id", payment_id)
      .maybeSingle()

    if (existing && existing.status === "COMPLETED") {
      return new Response(JSON.stringify({ received: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    if (event.event === "payment.completed") {
      // Verificar monto contra la orden original (mejores prácticas docs).
      const { data: order } = await supabase
        .from("orders")
        .select("estimated_budget, delivery_fee")
        .eq("id", orderId)
        .single()

      const expected = order
        ? (Number(order.estimated_budget) + Number(order.delivery_fee)).toFixed(2)
        : null

      if (expected !== null && expected !== amount) {
        console.error(
          `[taypi-webhook] MONTO NO COINCIDE order=${orderId} esperado=${expected} recibido=${amount}`,
        )
        // Responder 200 sin procesar — el intento se marca como entregado.
        return new Response(JSON.stringify({ received: true }), {
          headers: { "Content-Type": "application/json" },
        })
      }

      await supabase
        .from("orders")
        .update({ payment_status: "paid" })
        .eq("id", orderId)

      await supabase
        .from("payments")
        .update({
          status: "COMPLETED",
          payer_wallet,
          captured_at: event.paid_at ? new Date(event.paid_at).toISOString() : new Date().toISOString(),
        })
        .eq("provider_payment_id", payment_id)

      console.log(`[taypi-webhook] order ${orderId} marked paid (${payer_wallet})`)
    } else if (event.event === "payment.expired") {
      await supabase
        .from("payments")
        .update({ status: "EXPIRED" })
        .eq("provider_payment_id", payment_id)

      console.log(`[taypi-webhook] payment ${payment_id} expired`)
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    console.error("[taypi-webhook]", err)
    return new Response(JSON.stringify({ error: "Webhook error" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
})
