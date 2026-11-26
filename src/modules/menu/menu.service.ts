import { AppError } from "../../shared/errors.js";
import { toPage } from "../../shared/pagination.js";
import { type DishListQuery, toAllergenDto, toCategoryDto, toDishDto } from "./menu.dto.js";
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
}
