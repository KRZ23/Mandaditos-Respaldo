# Tarjetas de Prueba Culqi — Referencia Rápida

Fuente: https://docs.culqi.com/es/documentacion/pagos-online/tarjetas-de-prueba/

## ✅ Compras Exitosas

### Visa
| Número | CVV | Vence | Tipo |
|--------|-----|-------|------|
| `4111 1111 1111 1111` | `123` | `09/30` | Débito |
| `4111 1111 1010 1113` | `123` | `09/30` | Crédito |

### Mastercard
| Número | CVV | Vence | Tipo |
|--------|-----|-------|------|
| `5111 1111 1111 1118` | `039` | `12/30` | Crédito |

### Amex
| Número | CVV | Vence | Tipo |
|--------|-----|-------|------|
| `3712 1212 1212 122` | `2841` | `12/30` | Crédito |

### Diners
| Número | CVV | Vence | Tipo |
|--------|-----|-------|------|
| `360012 1212 1210` | `964` | `12/30` | Crédito |

## 📱 Yape

- **Celular:** `900 000 001`
- **Código:** 6 dígitos (cualquier número)

## ❌ Errores de Tarjeta

| Tarjeta | Decline Code | Descripción |
|---------|--------------|-------------|
| `4000 0200 0000 0000` | `stolen_card` | Tarjeta robada |
| `4000 0300 0000 0009` | `lost_card` | Tarjeta perdida |
| `4000 0400 0000 0008` | `insufficient_funds` | Fondos insuficientes |
| `5400 0200 0000 0003` | `incorrect_cvv` | CVV incorrecto |
| `3600 000000 0008` | `invalid_card` | Tarjeta inválida |
| `3600 020000 0006` | `fraudulent` | Fraude |

## ⚠️ Errores de Comercio

| Código | Significado | Solución |
|--------|-------------|----------|
| `CULQ0001` | Monto supera límite (PEN) | Ajustar en CulqiPanel → Configuración |
| `CULQ0002` | Monto supera límite (USD) | Ajustar en CulqiPanel → Configuración |
| `CULQ0003` | Monto debajo del mínimo | Usar monto ≥ S/ 1.00 |
| `CULQ0005` | Tarjetas internacionales inhabilitadas | Habilitar en CulqiPanel |
| `CULQ0007` | Comercio inactivo | Activar en CulqiPanel |

## 🔑 Credenciales Sandbox

| Key | Valor |
|-----|-------|
| Public Key | `pk_test_REDACTADO` |
| Secret Key | `sk_test_REDACTADO` |
| Webhook User | `cristopherspier23@gmail.com` |
| Webhook Pass | `)q2YzZGaD^zz76>?` |

## 🧪 Prueba Rápida

```bash
# 1. Crear token
curl -X POST https://api.culqi.com/v2/tokens \
  -H "Authorization: Bearer pk_test_REDACTADO" \
  -H "Content-Type: application/json" \
  -d '{
    "card_number": "4111111111111111",
    "cvv": "123",
    "expiration_month": "09",
    "expiration_year": "2030",
    "email": "test@culqi.com"
  }'

# 2. Crear cargo (usando token del paso 1)
curl -X POST https://api.culqi.com/v2/charges \
  -H "Authorization: Bearer sk_test_REDACTADO" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 500,
    "currency_code": "PEN",
    "source_id": "tkn_test_xxx",
    "description": "Prueba Mandaditos"
  }'

# 3. Verificar webhook (simular)
curl -X POST https://.../culqi-webhook \
  -H "Authorization: Basic $(echo -n 'user:pass' | base64)" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "charge.creation.succeeded",
    "data": { "object": { "id": "chr_test_xxx" } }
  }'
```
