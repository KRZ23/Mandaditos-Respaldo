import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

// TAYPI: pagos QR interoperables (Yape, Plin, cualquier billetera CCE).
// Sandbox: https://sandbox.taypi.pe  |  Producción: https://app.taypi.pe
const TAYPI_BASE_URL = Deno.env.get("TAYPI_BASE_URL") ?? "https://sandbox.taypi.pe"
const TAYPI_PUBLIC_KEY = Deno.env.get("TAYPI_PUBLIC_KEY") ?? ""
const TAYPI_SECRET_KEY = Deno.env.get("TAYPI_SECRET_KEY") ?? ""

const PATH = "/api/v1/payments"

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

// Firma del request: HMAC-SHA256(secret, "{ts}\n{method}\n{path}\n{body}")
// Ver docs.taypi.pe/seguridad — la firma es obligatoria en todo request.
async function signRequest(timestamp: string, body: string): Promise<string> {
  const message = `${timestamp}\nPOST\n${PATH}\n${body}`
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(TAYPI_SECRET_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))
  return hex(sig)
}

serve(async (req) => {
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      })
    }

    const { order_id } = await req.json()
    if (!order_id) {
      return new Response(
        JSON.stringify({ error: "Missing order_id" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      )
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    )

    const { data: order, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", order_id)
      .single()

    if (error || !order) {
      return new Response(JSON.stringify({ error: "Order not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    }

    // Ciclo 19: el cliente paga solo la tarifa del repartidor. El presupuesto
    // de producto ya no entra en el cobro (columna en desuso).
    const totalAmount = Number(order.delivery_fee)

    const body = JSON.stringify({
      amount: totalAmount.toFixed(2),
      currency: "PEN",
      reference: order_id,
      description: order.item_description || "Mandadito",
      metadata: { order_id },
    })

    const timestamp = Math.floor(Date.now() / 1000).toString()
    const signature = await signRequest(timestamp, body)

    const taypiRes = await fetch(`${TAYPI_BASE_URL}${PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${TAYPI_PUBLIC_KEY}`,
        "Taypi-Signature": signature,
        "Taypi-Timestamp": timestamp,
        // Idempotencia: el order_id como key evita pagos duplicados si el
        // cliente reintenta el mismo pedido (TTL 24h, retorna cacheada).
        "Idempotency-Key": order_id,
      },
      body,
    })

    const taypiData = await taypiRes.json()

    if (!taypiRes.ok) {
      console.error("[taypi-checkout] TAYPI error", taypiData)
      return new Response(
        JSON.stringify({ error: "No se pudo crear el pago QR." }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      )
    }

    const payment = {
      payment_id: taypiData.payment_id,
      qr_code: taypiData.qr_code,
      checkout_url: taypiData.checkout_url,
      expires_at: taypiData.expires_at,
    }

    // Registro en la tabla payments (aditivo al flujo Stripe).
    await supabase.from("payments").insert({
      order_id,
      provider: "TAYPI",
      payment_method: "QR",
      provider_payment_id: taypiData.payment_id,
      status: "PENDING",
      total_amount: totalAmount,
      expires_at: taypiData.expires_at ? new Date(taypiData.expires_at).toISOString() : null,
    })

    return new Response(JSON.stringify(payment), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    console.error("[taypi-checkout]", err)
    return new Response(
      JSON.stringify({ error: "No se pudo iniciar el pago." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    )
  }
})
