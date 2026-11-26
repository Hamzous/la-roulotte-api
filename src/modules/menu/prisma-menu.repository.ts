import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { DishFilters, MenuRepository, Pagination } from "./menu.repository.js";

// Ce qu'on charge avec chaque plat : écrit UNE fois, réutilisé partout (DRY).
const dishInclude = {
  category: true,
  allergens: { orderBy: { code: "asc" } },
} satisfies Prisma.DishInclude;

// Tri du contrat : position de la catégorie, puis nom du plat.
const dishOrder: Prisma.DishOrderByWithRelationInput[] = [{ category: { position: "asc" } }, { name: "asc" }];

// Implémentation Prisma du MenuRepository : le SEUL fichier du module qui parle à Prisma.
export class PrismaMenuRepository implements MenuRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listCategories() {
    return this.prisma.category.findMany({ orderBy: { position: "asc" } });
  }

  listAllergens() {
    return this.prisma.allergen.findMany({ orderBy: { code: "asc" } });
  }

  async findDishes(filters: DishFilters, { page, pageSize }: Pagination) {
    const where = toWhere(filters);
    // Les deux requêtes partent ensemble, dans une transaction : la page et le total sont cohérents.
    const [items, total] = await this.prisma.$transaction([
      this.prisma.dish.findMany({
        where,
        include: dishInclude,
        orderBy: dishOrder,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.dish.count({ where }),
    ]);
    return { items, total };
  }

  findDishById(id: number) {
    return this.prisma.dish.findUnique({ where: { id }, include: dishInclude });
  }

  findDishesByIds(ids: number[]) {
    return this.prisma.dish.findMany({ where: { id: { in: ids } }, include: dishInclude });
  }
}

// Traduit nos filtres métier en clause `where` Prisma.
// Un champ `undefined` est ignoré par Prisma : pas de filtre.
function toWhere(f: DishFilters): Prisma.DishWhereInput {
  return {
    categoryId: f.categoryId,
    available: f.available,
    // SQLite : `contains` (LIKE) est déjà insensible à la casse
    name: f.q ? { contains: f.q } : undefined,
    // Filtre n-n : AUCUN allergène du plat ne fait partie de la liste
    allergens: f.allergenFree?.length ? { none: { code: { in: f.allergenFree } } } : undefined,
  };
}
