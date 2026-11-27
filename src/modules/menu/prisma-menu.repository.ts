import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { dishNameTaken } from "./menu.errors.js";
import type { DishFilters, MenuRepository, NewDish, Pagination } from "./menu.repository.js";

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

  findByIds(ids: number[]) {
    return this.prisma.dish.findMany({ where: { id: { in: ids } }, include: dishInclude });
  }

  // ─── Palier 2 : administration ───

  findCategoryById(id: number) {
    return this.prisma.category.findUnique({ where: { id } });
  }

  findAllergensByCodes(codes: string[]) {
    return this.prisma.allergen.findMany({ where: { code: { in: codes } } });
  }

  findDishByName(name: string) {
    return this.prisma.dish.findUnique({ where: { name }, include: dishInclude });
  }

  async createDish({ categoryId, allergens, ...fields }: NewDish) {
    try {
      return await this.prisma.dish.create({
        data: {
          ...fields, // name, description, priceCents, available, stock
          category: { connect: { id: categoryId } },
          allergens: { connect: allergens.map((code) => ({ code })) },
        },
        include: dishInclude,
      });
    } catch (e) {
      // Filet de sécurité : deux créations simultanées du même nom → la base refuse (P2002 = @unique violé)
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw dishNameTaken();
      throw e;
    }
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
