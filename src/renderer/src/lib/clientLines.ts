/** Mirrors the main-process buildClientLines() so the bill form can preview the three printed "To" lines live. */
export function previewClientLines(client: {
  name: string
  contactPerson: string
  salutation: string
  addressLine1: string
  addressLine2: string
  city: string
  pincode: string
}): string[] {
  const up = (s: string) => s.trim().toUpperCase()
  const cityLine =
    up([client.city, client.pincode].filter(Boolean).join(' ')) || up(client.addressLine1) || up(client.addressLine2)
  const lines: string[] = []
  const contact = up(client.contactPerson)
  const name = up(client.name)
  if (contact) {
    lines.push(up(`${client.salutation || 'Mr.'} ${contact}`))
    if (name && name !== contact) {
      lines.push(/^(M\/S\.?|MS\.?|MESSRS\.?)\s/i.test(name) ? name : `M/S. ${name}`)
      lines.push(cityLine)
    } else {
      lines.push(up(client.addressLine1))
      lines.push(cityLine || up(client.addressLine2))
    }
  } else {
    lines.push(/^(M\/S\.?|MS\.?|MESSRS\.?)\s/i.test(name) ? name : `M/S. ${name}`)
    lines.push(up(client.addressLine1))
    lines.push(cityLine)
  }
  return [lines[0] ?? '', lines[1] ?? '', lines[2] ?? '']
}
