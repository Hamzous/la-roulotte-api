import { AppError } from "../../shared/errors.js";
import { toPage } from "../../shared/pagination.js";
import { type DishInput, type DishListQuery, toAllergenDto, toCategoryDto, toDishDto } from "./menu.dto.js";
import { dishNameTaken, invalidReference } from "./menu.errors.js";
import type { MenuRepository } from "./menu.repository.js";

// La logique métier de la carte.
// Aucun req/res ici (pas d'Express), aucun Prisma : seulement l'interface du repository.
export class MenuService {
  constructor(private readonly menu: MenuRepository) {}

  async listCategories() {
    const categories = await this.menu.listCategories();
    return categories.map(toCategoryDto);
  }

  async listAllergens() {
    const allergens = await this.menu.listAllergens();
    return allergens.map(toAllergenDto);
  }

  async listDishes(query: DishListQuery) {
    const { page, pageSize, category, available, allergenFree, q } = query;
    const { items, total } = await this.menu.findDishes(
      { categoryId: category, available, allergenFree, q },
      { page, pageSize },
    );
    return toPage(items.map(toDishDto), total, page, pageSize);
  }

  async getDish(id: number) {
    const dish = await this.menu.findDishById(id);
    if (!dish) throw new AppError(404, "NOT_FOUND", "Plat introuvable");
    return toDishDto(dish);
  }

  // ─── Palier 2 : administration (routes réservées à l'ADMIN) ───

  async createDish(input: DishInput) {
    await this.checkReferences(input.categoryId, input.allergens); // 422
    if (await this.menu.findDishByName(input.name)) throw dishNameTaken(); // 409
    const dish = await this.menu.createDish(input);
    return toDishDto(dish);
  }

  // 422 INVALID_REFERENCE si la catégorie ou un code allergène n'existe pas.
  // Les paramètres sont optionnels pour pouvoir resservir au PATCH.
  private async checkReferences(categoryId?: number, codes?: string[]) {
    const details: { path: string; message: string }[] = [];

    if (categoryId !== undefined && !(await this.menu.findCategoryById(categoryId))) {
      details.push({ path: "categoryId", message: `Catégorie ${categoryId} inconnue` });
    }

    if (codes && codes.length > 0) {
      const found = (await this.menu.findAllergensByCodes(codes)).map((a) => a.code);
      const unknown = codes.filter((code) => !found.includes(code));
      if (unknown.length > 0) details.push({ path: "allergens", message: `Codes inconnus : ${unknown.join(", ")}` });
    }

    if (details.length > 0) throw invalidReference(details);
  }
}
