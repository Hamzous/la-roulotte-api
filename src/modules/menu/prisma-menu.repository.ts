import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { dishNameTaken } from "./menu.errors.js";
import type { DishFilters, DishWriteData, MenuRepository, Pagination } from "./menu.repository.js";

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

  async categoryExists(id: number) {
    return (await this.prisma.category.count({ where: { id } })) > 0;
  }

  async findExistingAllergenCodes(codes: string[]) {
    const found = await this.prisma.allergen.findMany({ where: { code: { in: codes } }, select: { code: true } });
    return found.map((a) => a.code);
  }

  findDishByName(name: string) {
    return this.prisma.dish.findUnique({ where: { name }, include: dishInclude });
  }

  createDish({ categoryId, allergens, ...fields }: DishWriteData) {
    return withNameCheck(() =>
      this.prisma.dish.create({
        data: {
          ...fields, // name, description, priceCents, available, stock
          category: { connect: { id: categoryId } },
          allergens: { connect: allergens.map((code) => ({ code })) },
        },
        include: dishInclude,
      }),
    );
  }

  updateDish(id: number, { categoryId, allergens, ...fields }: Partial<DishWriteData>) {
    return withNameCheck(() =>
      this.prisma.dish.update({
        where: { id },
        data: {
          ...fields, // seulement les champs envoyés : un champ undefined est ignoré par Prisma
          category: categoryId !== undefined ? { connect: { id: categoryId } } : undefined,
          // set : REMPLACE la liste des allergènes (connect ne ferait qu'ajouter)
          allergens: allergens !== undefined ? { set: allergens.map((code) => ({ code })) } : undefined,
        },
        include: dishInclude,
      }),
    );
  }

  async deleteDish(id: number) {
    await this.prisma.dish.delete({ where: { id } });
  }

  async isDishOrdered(id: number) {
    return (await this.prisma.orderItem.count({ where: { dishId: id } })) > 0;
  }
}

// Filet de sécurité pour create/update : si deux admins utilisent le même nom au même moment,
// la base refuse (P2002 = contrainte @unique violée) → 409 au lieu d'une 500.
async function withNameCheck<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw dishNameTaken();
    throw e;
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
