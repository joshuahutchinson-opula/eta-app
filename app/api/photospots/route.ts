import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { listParams } from '@/lib/list-params'
import { withViewer } from '@/lib/adult'

export const dynamic = 'force-dynamic'

// GET ?city= | ?region=  ?ids=  ?limit=
async function handleGET(request: Request) {
  const { cities, ids, limit } = listParams(request.url)
  try {
    const photoSpots = await prisma.photoSpot.findMany({
      where: { ...(cities ? { city: { in: cities } } : {}), ...(ids ? { id: { in: ids } } : {}) },
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        userPhotos: {
          where: { hidden: false },
          orderBy: { likes: 'desc' },
          take: 5
        }
      }
    })

    return NextResponse.json(photoSpots)
  } catch (error) {
    console.error('Error fetching photo spots:', error)
    return NextResponse.json(
      { error: 'Something went wrong — try again' },
      { status: 500 }
    )
  }
}

/** 18+ places and events are listed only to adults (lib/adult.ts). */
export async function GET(request: Request) {
  return withViewer(request, () => handleGET(request))
}
