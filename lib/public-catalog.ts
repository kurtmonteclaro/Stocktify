import {database,rows} from './db'

export type PublicCatalogItem = {
  id: string
  name: string
  game: string
  category: string
  subtype: string
  price: number
  available: number
}

export async function getPublicCatalog(): Promise<PublicCatalogItem[]> {
  try {
    const db = await database()
    const list = await rows(
      db,
      `select p.id, p.name, g.name game, c.name category, s.name subtype, p.price::int price,
              count(i.id) filter (where i.state = 'Available')::int available
       from products p
       join games g on g.id = p.game_id
       join categories c on c.id = p.category_id
       join subtypes s on s.id = p.subtype_id
       left join inventory_items i on i.product_id = p.id
       where not p.archived and not p.test_only
       group by p.id, g.name, c.name, s.name
       having count(i.id) filter (where i.state = 'Available') > 0
       order by g.name, c.name, s.name, p.name`,
    )
    return list as PublicCatalogItem[]
  } catch {
    return []
  }
}
