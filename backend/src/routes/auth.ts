import { Router, Request, Response } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { queryOne } from '../db'
import { generateToken, requireAuth } from '../middleware/auth'
import type { DbUser } from '../types/db'

const router = Router()

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  phone: z.string().min(1),
  role: z.enum(['CLIENT', 'DRIVER']),
})

// Clave pública X25519 en hex (32 bytes = 64 chars). Hex porque el ack de chat
// ya usa senderPublicKey hex de hasta 64 chars — un solo formato para todo.
const publicKeySchema = z.object({
  publicKey: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'publicKey must be a 32-byte hex string'),
})

router.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = loginSchema.parse(req.body)

    const user = await queryOne<DbUser>('SELECT * FROM users WHERE email = $1', [email])

    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' })
      return
    }

    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' })
      return
    }

    const token = generateToken({
      userId: user.id,
      email: user.email,
      role: user.role as 'CLIENT' | 'DRIVER',
    })

    res.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        role: user.role,
      },
      token,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] login error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/auth/register', async (req: Request, res: Response) => {
  try {
    const data = registerSchema.parse(req.body)

    const existing = await queryOne('SELECT id FROM users WHERE email = $1', [data.email])
    if (existing) {
      res.status(409).json({ error: 'Email already registered' })
      return
    }

    const password_hash = await bcrypt.hash(data.password, 10)

    const user = await queryOne<DbUser>(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, first_name, last_name, phone, role`,
      [data.email, password_hash, data.firstName, data.lastName, data.phone, data.role]
    )

    if (!user) {
      res.status(500).json({ error: 'Failed to create user' })
      return
    }

    const token = generateToken({
      userId: user.id,
      email: user.email,
      role: user.role as 'CLIENT' | 'DRIVER',
    })

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        role: user.role,
      },
      token,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] register error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/auth/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await queryOne<DbUser>(
      'SELECT id, email, first_name, last_name, phone, role, public_key FROM users WHERE id = $1',
      [req.user!.userId]
    )

    if (!user) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      // Para que el mobile sepa si ya publicó su clave E2EE al restaurar sesión.
      publicKey: user.public_key,
    })
  } catch (err) {
    console.error('[Auth] me error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Claves E2EE (Parte 3) ──
// El mobile guarda su par X25519 en expo-secure-store y sube la pública tras
// login/register. Si el usuario regenera la clave, el destinatario verá que el
// descifrado falla y re-encryptará con la nueva clave pública.
router.put('/auth/public-key', requireAuth, async (req: Request, res: Response) => {
  try {
    const { publicKey } = publicKeySchema.parse(req.body)

    const updated = await queryOne(
      'UPDATE users SET public_key = $2 WHERE id = $1 RETURNING id',
      [req.user!.userId, publicKey]
    )
    if (!updated) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({ ok: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] public-key error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// La clave pública no es PII: cualquier autenticado puede pedirla, pero solo
// desde routes/messages.ts, que exige pedido activo compartido (Parte 2).

export default router
