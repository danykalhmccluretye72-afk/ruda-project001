export type BucketMode = 'weight' | 'volume' | 'pile'

export const BUCKET_MODES: BucketMode[] = ['weight', 'volume', 'pile']

export function parseBucketMode(value: unknown): BucketMode {
  return value === 'volume' || value === 'pile' ? value : 'weight'
}

export type LoaderBucket = {
  bucketMode: BucketMode
  bucketWeightT: number
  bucketVolumeM3: number | null
}

export type PileBucket = {
  bulkDensity: number | null
  bucketWeightT?: number | null
}

/**
 * Вес ковша для конкретного штабеля.
 * weight — фиксированный вес ковша погрузчика.
 * volume — объём ковша × насыпной вес штабеля.
 * pile   — вес ковша, заданный в настройках штабеля.
 * null — для штабеля не хватает данных (насыпного веса или веса ковша).
 */
export function bucketWeightFor(loader: LoaderBucket, pile: PileBucket | null | undefined): number | null {
  if (loader.bucketMode === 'volume') {
    const density = pile?.bulkDensity
    if (!loader.bucketVolumeM3 || !density || density <= 0) return null
    return Math.round(loader.bucketVolumeM3 * density * 1000) / 1000
  }
  if (loader.bucketMode === 'pile') {
    const w = pile?.bucketWeightT
    return w && w > 0 ? w : null
  }
  return loader.bucketWeightT > 0 ? loader.bucketWeightT : null
}

export function describeLoaderBucket(loader: LoaderBucket, format: (n: number) => string): string {
  if (loader.bucketMode === 'volume') return `ковш ${format(loader.bucketVolumeM3 ?? 0)} м³`
  if (loader.bucketMode === 'pile') return 'ковш по штабелю'
  return `ковш ${format(loader.bucketWeightT)} т`
}

export function missingBucketDataMessage(loader: LoaderBucket, pileName: string): string {
  return loader.bucketMode === 'pile'
    ? `У штабеля «${pileName}» не задан вес ковша. Обратитесь к оператору.`
    : `У штабеля «${pileName}» не задан насыпной вес. Обратитесь к оператору.`
}
