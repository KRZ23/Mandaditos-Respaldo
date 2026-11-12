/** TypeScript interfaces for PostgreSQL database row types (snake_case matching DB columns). */

export interface DbUser {
  id: string;
  email: string;
  /** Plan 90: NULL en las cuentas que solo entran con Google. */
  password_hash: string | null;
  /** Plan 90: `sub` del idToken de Google. NULL = no entra con Google. */
  google_sub?: string | null;
  first_name: string;
  last_name: string;
  phone?: string;
  role: 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN';
  public_key?: string;
  /** Ciclo 31: versión de sesión; cada reset de contraseña la sube y mata los JWT viejos. */
  token_version?: number;
  /** Ciclo 34: matrícula del vehículo. Solo repartidores; la edita el propio repartidor. */
  vehicle_plate?: string;
  /** Ciclo 64. Archivo de la foto de perfil en uploads/. NULL = sin foto. */
  photo_file_name?: string | null;
  /** Ciclo 66. Cuenta borrada por su dueño: sin datos personales y sin acceso. */
  deleted_at?: Date | null;
  /** Ciclo 71. Qué versión de los términos aceptó, y cuándo. */
  terms_version?: string | null;
  /** Ciclo 76: cuándo demostró el buzón. */
  email_verified_at?: string | null;
  /** Ciclo 76: true = no recibe sesión hasta verificar. */
  email_verification_required?: boolean;
  terms_accepted_at?: Date | null;
  /** Ciclo 89. Habilitado como repartidor; `role` es el modo actual. */
  is_driver?: boolean;
  /** Ciclo 89. Versión de los términos aceptada desde el modo repartidor (con la adenda). */
  driver_terms_version?: string | null;
  /**
   * Ciclo 39. ACTIVE opera normal; PENDING_REVIEW puede entrar pero no ponerse
   * en línea (le falta un documento o se le venció); SUSPENDED no entra.
   */
  account_status?: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED';
  suspended_reason?: string | null;
  suspended_at?: Date | null;
  suspended_by?: string | null;
  created_at: Date;
}

export interface DbOrder {
  id: string;
  client_id: string;
  status: string;
  payment_status?: string;
  /** Método elegido por el cliente: YAPE | PLIN | TARJETA | EFECTIVO. */
  payment_method?: string;
  item_description?: string;
  pickup_address?: string;
  pickup_lat?: number;
  pickup_lng?: number;
  delivery_address?: string;
  delivery_lat?: number;
  delivery_lng?: number;
  /** @deprecated Ciclo 19 — modelo "compra por mí". NULL en pedidos nuevos; se borra en `14_drop_columnas_compra.sql`. */
  estimated_budget?: number;
  /** @deprecated Ciclo 19 — modelo "compra por mí". NULL en pedidos nuevos; se borra en `14_drop_columnas_compra.sql`. */
  actual_product_cost?: number;
  receipt_image_url?: string;
  /** Ciclo 19: precio TOTAL del mandado, lo único que paga el cliente. */
  delivery_fee?: number;
  // ── Detalles de la solicitud (ciclo 23) ──
  /** AL_INMUEBLE | A_LA_PUERTA. Con DEFAULT en la base: nunca llega vacío. */
  delivery_mode?: string;
  /** Qué lleva. NULL en los pedidos anteriores al ciclo 23. */
  item_category?: string;
  /** 9 dígitos, sin prefijo. PII: solo para el repartidor asignado. */
  sender_phone?: string;
  /** Quien recibe, que puede no ser el cliente. PII de un tercero. */
  recipient_phone?: string;
  /** SELF | OTHER (ciclo 26). Con DEFAULT en la base: nunca llega vacío. */
  recipient_type?: string;
  /** Por quién preguntar al entregar. PII de un tercero, como el teléfono. */
  recipient_name?: string;
  driver_notes?: string;
  created_at: Date;
  // ── Courier (ciclo 44) ──
  /** ERRAND = mandado descrito por el cliente | MERCHANT = pedido de catálogo. */
  order_kind?: string;
  /** Comercio del pedido MERCHANT. NULL en ERRAND (CHECK `orders_comercio_coherente`). */
  merchant_id?: string | null;
  courier_delivery_pending?: boolean;
  // ── Ciclo de vida del mandado (ciclo 38) ──
  /** Desde cuándo es visible para la flota. Nace en el futuro: ventana de gracia. */
  published_at?: Date;
  /** Cuándo se emitió el `order:new` y su push. NULL = todavía sin anunciar. */
  announced_at?: Date | null;
  /** Veces que volvió a la bolsa tras caérsele a un repartidor. */
  released_count?: number;
  /** Plan 93: desde cuándo espera repartidor con urgencia. */
  urgent_at?: Date | string | null;
  /** Por qué murió. Se escribe en el mismo UPDATE que pone CANCELLED (lo lee el DW). */
  cancel_reason_code?: string | null;
  cancel_notes?: string | null;
  // ── Relevo: dónde quedó el encargo cuando el repartidor lo soltó con él ──
  /** Si no es NULL, el mandado es un relevo y el encargo ya no está en el origen. */
  handoff_from_driver_id?: string | null;
  handoff_lat?: string | null;
  handoff_lng?: string | null;
  handoff_address?: string | null;
  handoff_updated_at?: Date | null;
}

export interface DbPayment {
  id: string;
  order_id: string;
  provider_payment_id?: string;
  status: string;
  total_amount?: number;
  platform_commission?: number;
  driver_earnings?: number;
  created_at: Date;
  captured_at?: Date;
}

export interface DbDelivery {
  id: string;
  order_id: string;
  driver_id: string;
  status: string;
  assigned_at: Date;
  /** Ciclo 22: llegó al punto de recojo. Todavía no tiene el encargo. */
  arrived_at?: Date;
  /** Ciclo 22: tiene el encargo y salió. Antes se escribía al llegar al punto. */
  picked_up_at?: Date;
  delivered_at?: Date;
}

export interface DbGpsTrack {
  driver_id: string;
  last_lat?: number;
  last_lng?: number;
  is_online: boolean;
  updated_at: Date;
}

export interface DbGpsHistory {
  id: string;
  driver_id: string;
  latitude?: number;
  longitude?: number;
  recorded_at: Date;
}

export interface DbPushToken {
  id: string;
  user_id: string;
  token: string;
  platform: 'ios' | 'android';
  created_at: Date;
  updated_at: Date;
}

export interface DbOrderMessage {
  id: string;
  order_id: string;
  sender_id: string;
  recipient_id: string;
  ciphertext: string;
  nonce: string;
  sender_public_key: string;
  client_msg_id: string;
  created_at: Date;
  read_at: Date | null;
}
