export function dailyReportQuery({ hideArchive, showHistorical }: { hideArchive: boolean; showHistorical: boolean }) {
  return `${hideArchive ? '' : '&archive=1'}${showHistorical ? '&hist=1' : ''}`
}
