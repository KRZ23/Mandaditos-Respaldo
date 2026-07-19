import { Router, Request, Response } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { queryOne } from '../db'
import { generateToken, requireAuth } from '../middleware/auth'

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

router.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = loginSchema.parse(req.body)

    const user = await queryOne<{
      id: string; email: string; password_hash: string
      first_name: string; last_name: string; phone: string; role: string
    }>('SELECT * FROM users WHERE email = $1', [email])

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

    const user = await queryOne<{
      id: string; email: string; first_name: string
      last_name: string; phone: string; role: string
    }>(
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
    const user = await queryOne<{
      id: string; email: string; first_name: string
      last_name: string; phone: string; role: string
    }>('SELECT id, email, first_name, last_name, phone, role FROM users WHERE id = $1', [req.user!.userId])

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
    })
  } catch (err) {
    console.error('[Auth] me error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
