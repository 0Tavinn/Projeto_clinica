// Pesquisa local compartilhada pelo modo demonstrativo e pelo adaptador HTTP.
// A API lumina_odonto não oferece `q` nas listas administrativas: a filtragem acontece no navegador.

export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
}

export function matchesSearch(search: string, ...fields: string[]): boolean {
  const term = normalizeSearch(search)
  if (!term) return true
  return fields.some((field) => normalizeSearch(field).includes(term))
}

export function byName<T extends { fullName: string }>(left: T, right: T): number {
  return left.fullName.localeCompare(right.fullName, 'pt-BR')
}
