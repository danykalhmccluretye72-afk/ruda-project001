export type BlendPile = { id: number; name: string; available: number; grade: number }
export type BlendAllocation = { id: number; name: string; tons: number; grade: number }
export type BlendResult = { allocations: BlendAllocation[]; totalT: number; grade: number; shortT: number }

const EPS = 0.05

/**
 * Подбирает шихту заданного тоннажа и содержания из доступных штабелей.
 * Берёт пару ближайших по содержанию штабелей «выше» и «ниже» цели и смешивает их в нужной пропорции,
 * пока не наберётся тоннаж или не закончатся остатки. Если цель недостижима (все штабели беднее или богаче),
 * берёт ближайшие к цели штабели — содержание будет максимально близким к требуемому.
 */
export function autoBlend(piles: BlendPile[], needT: number, targetGrade: number): BlendResult {
  const pool = piles.filter((p) => p.available > EPS).map((p) => ({ ...p }))
  const taken = new Map<number, number>()
  let need = needT

  for (let guard = 0; need > EPS && pool.some((p) => p.available > EPS) && guard < 50; guard++) {
    const live = pool.filter((p) => p.available > EPS)
    const above = live.filter((p) => p.grade >= targetGrade).sort((a, b) => a.grade - b.grade)
    const below = live.filter((p) => p.grade < targetGrade).sort((a, b) => b.grade - a.grade)
    const hi = above[0]
    const lo = below[0]

    if (hi && lo && hi.grade > lo.grade) {
      const hiShare = (targetGrade - lo.grade) / (hi.grade - lo.grade)
      const wantHi = need * hiShare
      const wantLo = need - wantHi
      const k = Math.min(1, wantHi > 0 ? hi.available / wantHi : 1, wantLo > 0 ? lo.available / wantLo : 1)
      take(hi, wantHi * k)
      take(lo, wantLo * k)
      need -= need * k
    } else {
      const nearest = live.sort((a, b) => Math.abs(a.grade - targetGrade) - Math.abs(b.grade - targetGrade))[0]
      const amount = Math.min(need, nearest.available)
      take(nearest, amount)
      need -= amount
    }
  }

  function take(p: { id: number; available: number }, tons: number) {
    if (tons <= 0) return
    p.available -= tons
    taken.set(p.id, (taken.get(p.id) ?? 0) + tons)
  }

  const allocations = piles
    .filter((p) => (taken.get(p.id) ?? 0) > EPS)
    .map((p) => ({ id: p.id, name: p.name, grade: p.grade, tons: Math.round((taken.get(p.id) ?? 0) * 10) / 10 }))
    .sort((a, b) => b.tons - a.tons)
  const totalT = allocations.reduce((s, a) => s + a.tons, 0)
  const metal = allocations.reduce((s, a) => s + a.tons * a.grade, 0)
  return {
    allocations,
    totalT,
    grade: totalT > 0 ? metal / totalT : 0,
    shortT: Math.max(0, needT - totalT),
  }
}
