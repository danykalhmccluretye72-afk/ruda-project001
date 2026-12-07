export type BlendPile = { id: number; name: string; available: number; grade: number }
export type BlendAllocation = { id: number; name: string; tons: number; grade: number }
export type BlendResult = { allocations: BlendAllocation[]; totalT: number; grade: number; shortT: number }
export type BlendOptions = { maxPiles?: number | null }

const EPS = 0.05

function buildResult(piles: BlendPile[], taken: Map<number, number>, needT: number): BlendResult {
  const allocations = piles
    .filter((p) => (taken.get(p.id) ?? 0) > EPS)
    .map((p) => ({ id: p.id, name: p.name, grade: p.grade, tons: Math.round((taken.get(p.id) ?? 0) * 10) / 10 }))
    .sort((a, b) => b.tons - a.tons)
  const totalT = allocations.reduce((s, a) => s + a.tons, 0)
  const metal = allocations.reduce((s, a) => s + a.tons * a.grade, 0)
  return { allocations, totalT, grade: totalT > 0 ? metal / totalT : 0, shortT: Math.max(0, needT - totalT) }
}

/**
 * Точное попадание: смешивает пару ближайших к цели штабелей «выше» и «ниже» в нужной пропорции,
 * пока не наберётся тоннаж. `maxPiles` ограничивает число штабелей в шихте (удобство погрузчика).
 * Если цель недостижима — берёт ближайшие по содержанию.
 */
export function autoBlend(piles: BlendPile[], needT: number, targetGrade: number, opts: BlendOptions = {}): BlendResult {
  const pool = piles.filter((p) => p.available > EPS).map((p) => ({ ...p }))
  const taken = new Map<number, number>()
  const maxPiles = opts.maxPiles && opts.maxPiles > 0 ? opts.maxPiles : Number.POSITIVE_INFINITY
  let need = needT

  const isNew = (p: { id: number }) => !taken.has(p.id)

  for (let guard = 0; need > EPS && guard < 60; guard++) {
    const slots = maxPiles - taken.size
    const live = pool.filter((p) => p.available > EPS && (!isNew(p) || slots > 0))
    if (!live.length) break
    const pickAbove = (list: typeof live) =>
      list.filter((p) => p.grade >= targetGrade).sort((a, b) => a.grade - b.grade)[0]
    const pickBelow = (list: typeof live) =>
      list.filter((p) => p.grade < targetGrade).sort((a, b) => b.grade - a.grade)[0]
    const known = live.filter((p) => !isNew(p))

    const candidates: [BlendPile | undefined, BlendPile | undefined][] = [
      [pickAbove(live), pickBelow(live)],
      [pickAbove(known), pickBelow(live)],
      [pickAbove(live), pickBelow(known)],
      [pickAbove(known), pickBelow(known)],
    ]
    const fits = (hi: BlendPile, lo: BlendPile) => hi.grade > lo.grade && Number(isNew(hi)) + Number(isNew(lo)) <= slots
    let pair = candidates.find(([hi, lo]) => hi && lo && fits(hi, lo))

    // С ограничением числа штабелей ближайшая пара может кончиться раньше смены — тогда новый штабель уже
    // не добавить. Берём пару, которая закрывает наибольшую долю потребности.
    if (Number.isFinite(maxPiles)) {
      let best: { pair: [BlendPile, BlendPile]; k: number; spread: number } | null = null
      for (const hi of live.filter((p) => p.grade >= targetGrade)) {
        for (const lo of live.filter((p) => p.grade < targetGrade)) {
          if (!fits(hi, lo)) continue
          const share = (targetGrade - lo.grade) / (hi.grade - lo.grade)
          const k = Math.min(1, hi.available / (need * share || 1), lo.available / (need * (1 - share) || 1))
          const spread = hi.grade - lo.grade
          if (!best || k > best.k + 1e-9 || (Math.abs(k - best.k) <= 1e-9 && spread < best.spread)) {
            best = { pair: [hi, lo], k, spread }
          }
        }
      }
      if (best) pair = best.pair
    }

    if (pair) {
      const [hi, lo] = pair as [BlendPile, BlendPile]
      const hiShare = (targetGrade - lo.grade) / (hi.grade - lo.grade)
      const wantHi = need * hiShare
      const wantLo = need - wantHi
      const k = Math.min(1, wantHi > 0 ? hi.available / wantHi : 1, wantLo > 0 ? lo.available / wantLo : 1)
      take(hi, wantHi * k)
      take(lo, wantLo * k)
      need -= need * k
      if (k <= 1e-6) break
    } else {
      const nearest = [...live].sort((a, b) => Math.abs(a.grade - targetGrade) - Math.abs(b.grade - targetGrade))[0]
      const amount = Math.min(need, nearest.available)
      take(nearest, amount)
      need -= amount
    }
  }

  function take(p: BlendPile, tons: number) {
    if (tons <= 0) return
    p.available -= tons
    taken.set(p.id, (taken.get(p.id) ?? 0) + tons)
  }

  return buildResult(piles, taken, needT)
}

/**
 * Разгрузка склада: берёт как можно больше самой бедной руды, но так, чтобы оставшийся тоннаж
 * ещё можно было добрать богатыми штабелями до требуемого содержания. Бедные штабели не копятся.
 * Если цель недостижима даже богатейшей рудой — возвращается к точному подбору (максимально близко).
 */
export function drainBlend(piles: BlendPile[], needT: number, targetGrade: number): BlendResult {
  const pool = piles.filter((p) => p.available > EPS)
  const totalAvail = pool.reduce((s, p) => s + p.available, 0)
  const need = Math.min(needT, totalAvail)
  if (need <= EPS) return buildResult(piles, new Map(), needT)

  const richestFirst = [...pool].sort((a, b) => b.grade - a.grade)
  const goal = targetGrade * need

  function bestRestMetal(decided: Set<number>, rest: number) {
    let metal = 0
    let r = rest
    for (const p of richestFirst) {
      if (r <= EPS) break
      if (decided.has(p.id)) continue
      const t = Math.min(r, p.available)
      metal += t * p.grade
      r -= t
    }
    return r > EPS ? Number.NEGATIVE_INFINITY : metal
  }

  const decided = new Set<number>()
  if (bestRestMetal(decided, need) < goal - 1e-6) return autoBlend(piles, needT, targetGrade)

  const taken = new Map<number, number>()
  let takenT = 0
  let takenMetal = 0
  const poorestFirst = pool.filter((p) => p.grade < targetGrade).sort((a, b) => a.grade - b.grade)

  for (const p of poorestFirst) {
    decided.add(p.id)
    const feasible = (t: number) => takenMetal + t * p.grade + bestRestMetal(decided, need - takenT - t) >= goal - 1e-6
    let lo = 0
    let hi = Math.min(p.available, need - takenT)
    if (feasible(hi)) lo = hi
    else {
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2
        if (feasible(mid)) lo = mid
        else hi = mid
      }
    }
    if (lo > EPS) {
      taken.set(p.id, lo)
      takenT += lo
      takenMetal += lo * p.grade
    }
    if (need - takenT <= EPS) break
  }

  const rest = need - takenT
  if (rest > EPS) {
    const restTarget = (goal - takenMetal) / rest
    const richer = pool.filter((p) => !decided.has(p.id))
    const tail = autoBlend(richer, rest, restTarget)
    for (const a of tail.allocations) taken.set(a.id, (taken.get(a.id) ?? 0) + a.tons)
  }

  return buildResult(piles, taken, needT)
}
