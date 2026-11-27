import type { DishFilters, DishWriteData, MenuRepository, Pagination } from "./menu.repository.js";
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

  findByIds(ids: number[]) {
    return this.prisma.dish.findMany({ where: { id: { in: ids } }, include: dishInclude });
  }

    // ─── Palier 2 : administration de la carte ───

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

  createDish(data: DishWriteData) {
    return this.prisma.dish.create({
      data: {
        name: data.name,
        description: data.description,
        priceCents: data.priceCents,
        available: data.available,
        stock: data.stock,
        category: { connect: { id: data.categoryId } },
        allergens: { connect: data.allergens.map((code) => ({ code })) },
      },
      include: dishInclude,
    });
  }

  updateDish(id: number, data: Partial<DishWriteData>) {
    return this.prisma.dish.update({
      where: { id },
      data: {
        // undefined = « pas envoyé » → Prisma ne touche pas au champ
        name: data.name,
        description: data.description,
        priceCents: data.priceCents,
        available: data.available,
        stock: data.stock, // null = repasser en illimité
        category: data.categoryId !== undefined ? { connect: { id: data.categoryId } } : undefined,
        // `set` REMPLACE la liste des allergènes
        allergens: data.allergens ? { set: data.allergens.map((code) => ({ code })) } : undefined,
      },
      include: dishInclude,
    });
  }

  async deleteDish(id: number) {
    await this.prisma.dish.delete({ where: { id } });
  }

  async isDishOrdered(id: number) {
    return (await this.prisma.orderItem.count({ where: { dishId: id } })) > 0;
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
