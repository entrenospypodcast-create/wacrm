import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { dualhookWebhook } from '@/lib/whatsapp/dualhook'

/** Dirección secreta y clave de verificación para pegar en Dualhook. Solo administradores. */
export async function GET() {
  try {
    const { accountId } = await requireRole('admin')
    return NextResponse.json(dualhookWebhook(accountId), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return toErrorResponse(error)
  }
}
