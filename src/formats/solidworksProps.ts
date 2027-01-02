import container from '../../vendor/solidworks-converters/src/container/modern.js'
import inflate from '../../vendor/solidworks-converters/src/inflate.js'

export interface SolidWorksProperty {
  key: string
  value: string
}

const STREAMS = [
  'docProps/core.xml',
  'docProps/app.xml',
  'docProps/custom.xml',
  'docProps/ISolidWorksInformation.xml',
]

export function readSolidWorksProperties(data: Uint8Array): SolidWorksProperty[] {
  let streams: Record<string, Uint8Array>
  try {
    streams = container.decompressOpenSX(data, inflate.inflateRaw, inflate.inflate) as Record<string, Uint8Array>
  } catch {
    return []
  }
  const rows: SolidWorksProperty[] = []
  const seen = new Set<string>()
  for (const name of STREAMS) {
    const bytes = streams[name]
    if (!bytes) continue
    const xml = new TextDecoder().decode(bytes)
    for (const row of propertiesFromXml(xml)) {
      const id = `${row.key}\n${row.value}`
      if (seen.has(id)) continue
      seen.add(id)
      rows.push(row)
    }
  }
  return rows
}

export function propertiesFromXml(xml: string): SolidWorksProperty[] {
  const rows: SolidWorksProperty[] = []
  const named = [
    ['dc:title', 'docTitle'],
    ['dc:creator', 'author'],
    ['dc:description', 'description'],
    ['dc:subject', 'subject'],
    ['dc:lastModifiedBy', 'savedBy'],
    ['Company', 'company'],
    ['Application', 'application'],
  ] as const
  for (const [tag, key] of named) {
    const match = xml.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`))
    const value = match?.[1]?.trim()
    if (value) rows.push({ key, value: decodeXml(value) })
  }
  for (const match of xml.matchAll(/<property\b([^>]*)>([\s\S]*?)<\/property>/g)) {
    const name = match[1].match(/\bname="([^"]+)"/)?.[1]?.trim()
    if (!name) continue
    const value = match[2].replace(/<[^>]+>/g, '').trim()
    if (!value) continue
    const decoded = decodeXml(value)
    if (!isReadableProperty(name, decoded)) continue
    rows.push({ key: name, value: decoded })
  }
  return rows
}

const READABLE_PROPERTIES = new Set([
  'SWFormatSize',
  'SW-File Name',
  'SW-File Title',
  'SW-BOM Part Number',
  'SW-Folder Name',
  'SW-Short Date',
  'SW-Long Date',
  'SW-Configuration Name',
  'SW-Created Date',
  'SW-Last Saved Date',
  'SW-Last Saved By',
  'SW-Template Size',
  'SW-Sheet Scale',
  'SW-Sheet Format Size',
  'SW-Current Sheet',
  'SW-Total Sheets',
  'SW-Sheet Name',
  'SW-Author',
  'SW-Keywords',
  'SW-Comments',
  'SW-Title',
  'SW-Subject',
  'Part Number',
  'Revision',
  'Description',
])

function isReadableProperty(name: string, value: string): boolean {
  if (!READABLE_PROPERTIES.has(name)) return false
  if (value.includes('@')) return false
  if (name === 'SW-Configuration Name' && /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(value)) {
    return false
  }
  return true
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export function assemblyPartRows(names: string[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

export function assemblyPartsCsv(rows: Array<{ name: string; count: number }>): string {
  const lines = ['name,count', ...rows.map((row) => `${csvCell(row.name)},${row.count}`)]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}
