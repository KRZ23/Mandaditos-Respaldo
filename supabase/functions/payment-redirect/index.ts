import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const APP_SCHEME = "mandaditos://payment-return"

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function escapeJs(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

serve((req) => {
  const url = new URL(req.url)
  const status = url.searchParams.get("status") === "success" ? "success" : "cancel"
  const order = url.searchParams.get("order") ?? ""

  const deepLink = `${APP_SCHEME}?status=${encodeURIComponent(status)}&order=${encodeURIComponent(order)}`
  const safeDeepLink = escapeHtml(deepLink)
  const safeStatus = escapeJs(status)
  const safeOrder = escapeJs(order)

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mandaditos</title>
  <style>
    body { font-family: -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #FFF5F0; color: #2D1B4E; text-align: center; padding: 24px; }
    a { color: #FF6B40; font-weight: 700; text-decoration: none; margin-top: 16px; }
  </style>
</head>
<body>
  <p>Redirigiendo a Mandaditos...</p>
  <a href="${safeDeepLink}">Volver a la app</a>
  <script>
    // Prioridad 1: postMessage al WebView de React Native — no depende de
    // navegación por URL, que en Android no siempre intercepta esquemas
    // custom disparados por JS/meta-refresh.
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ status: "${safeStatus}", order: "${safeOrder}" }));
    } else {
      // Fallback si esto se abre fuera de la app (browser normal).
      window.location.replace("${escapeJs(deepLink)}");
    }
  </script>
</body>
</html>`

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  })
})
