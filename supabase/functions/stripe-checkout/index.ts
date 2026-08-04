import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import Stripe from "https://esm.sh/stripe@14"

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", {
  apiVersion: "2024-12-18.acacia",
})

serve(async (req) => {
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      })
    }

    const { order_id, return_url } = await req.json()

    if (!order_id || !return_url) {
      return new Response(
        JSON.stringify({ error: "Missing order_id or return_url" }),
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

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "pen",
            product_data: {
              name: order.item_description || "Mandadito",
            },
            unit_amount: Math.round(totalAmount * 100),
          },
          quantity: 1,
        },
      ],
      // success_url/cancel_url van a un bridge HTTPS propio (no directo al
      // esquema custom mandaditos://) — Stripe Checkout hosted no siempre
      // redirige automático a esquemas custom, a veces muestra un
      // intersticial "Return to app" que el WebView no intercepta bien.
      success_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/payment-redirect?status=success&order=${order_id}`,
      cancel_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/payment-redirect?status=cancel&order=${order_id}`,
      client_reference_id: order_id,
      metadata: { order_id },
    })

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    console.error("[stripe-checkout]", err)
    return new Response(
      JSON.stringify({ error: "No se pudo iniciar el pago." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    )
  }
})
