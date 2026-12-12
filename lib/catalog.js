// Where the shop's products come from. Server-only: call it from getStaticProps.
// With SQUARE_ACCESS_TOKEN set, products are loaded from Square; otherwise the demo catalogue is used.

import { PRODUCTS as DEMO_PRODUCTS, CATEGORIES, isAvailable } from './products'
import { fetchSquareProducts, fetchSquareProduct } from './square'

// How often pages re-fetch from Square, in seconds. Pages that list the whole catalogue pull every
// item from Square, so they refresh every 30 minutes; a product page asks for one bottle, so it can
// refresh more often for the same cost. Checkout always re-checks price and stock with Square, so a
// page that is a little behind can never charge the wrong amount.
export const REVALIDATE = 1800
export const PRODUCT_REVALIDATE = 900

let cache = null

// Pulling the whole Square catalogue takes ~14s, and `next dev` runs getStaticProps on every
// request. With a one-minute window, any navigation after a short pause blocked on a fresh fetch,
// which reads as a dead link. Production prerenders these pages and revalidates in the background,
// so there it only needs to be long enough to share one fetch across a build.
// (Kept in memory only: this module is imported by client code, so it can't touch `fs`.)
const MEMORY_TTL = process.env.NODE_ENV === 'production' ? 10 * 60_000 : 30 * 60_000

export const usingSquare = () => Boolean(process.env.SQUARE_ACCESS_TOKEN)

export async function getAllProducts() {
  if (!usingSquare()) return DEMO_PRODUCTS
  // During a build many pages ask at once; share one Square fetch between them.
  if (!cache || Date.now() - cache.at > MEMORY_TTL) {
    cache = { at: Date.now(), promise: fetchSquareProducts() }
    cache.promise.catch(() => { cache = null })
  }
  return cache.promise
}

// One product page: { product, others } with others from the same shelf, a redirect for an old
// link, or null. With Square this fetches only that bottle, never the whole catalogue.
export async function getProductPage(slug) {
  if (!usingSquare()) {
    const product = DEMO_PRODUCTS.find((p) => p.slug === slug)
    return product ? { product, others: DEMO_PRODUCTS.filter((p) => p.category === product.category) } : null
  }
  const page = await fetchSquareProduct(slug)
  if (page) return page
  // Links from before slugs carried the full id ended in its last six characters. Those are rare
  // (old bookmarks, search results, saved bags), so finding them in the full catalogue is fine.
  if (!/-[a-z0-9]{6}$/.test(slug)) return null
  const all = await getAllProducts()
  const match = all.find((p) => `${p.slug.slice(0, p.slug.lastIndexOf('-'))}-${p.id.slice(-6).toLowerCase()}` === slug)
  return match ? { redirect: `/products/${match.slug}` } : null
}

// Card-sized product, used for grids, the bag and the wishlist. Page props can't contain `undefined`.
export function toCard(p) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    maker: p.maker || '',
    category: p.category,
    style: p.style || '',
    region: p.region || '',
    volume: p.volume || '',
    abv: p.abv ?? null,
    price: p.price,
    currency: p.currency || 'USD',
    rating: p.rating ?? null,
    reviews: p.reviews ?? null,
    tags: p.tags || [],
    image: p.image || null,
    stock: p.stock ?? null,
    bottle: p.bottle,
    staffNote: p.staffNote || null,
    updatedAt: p.updatedAt || null,
  }
}

export function toDetail(p) {
  return { ...toCard(p), description: p.description || '', notes: p.notes || [] }
}

export function categoriesWithCounts(products) {
  return CATEGORIES.map((c) => ({ ...c, count: products.filter((p) => p.category === c.slug).length }))
    .filter((c) => c.count > 0)
}

// Sold-out bottles go to the end of any list.
export function availableFirst(list) {
  return [...list].sort((a, b) => Number(isAvailable(b)) - Number(isAvailable(a)))
}
