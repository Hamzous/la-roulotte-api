import { AppError } from "../../shared/errors.js";
import { toPage } from "../../shared/pagination.js";
import {
  type CreateDishInput,
  type DishListQuery,
  type UpdateDishInput,
  toAllergenDto,
  toCategoryDto,
  toDishDto,
} from "./menu.dto.js";
import type { DishRecord, MenuRepository } from "./menu.repository.js";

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
    return toDishDto(await this.findDishOr404(id));
  }

  // ─── Palier 2 : administration (ADMIN) ───

  async createDish(input: CreateDishInput) {
    await this.checkReferences(input.categoryId, input.allergens);
    await this.checkNameIsFree(input.name);
    return toDishDto(await this.menu.createDish(input));
  }

  async updateDish(id: number, input: UpdateDishInput) {
    const current = await this.findDishOr404(id);
    await this.checkReferences(input.categoryId, input.allergens);
    if (input.name !== undefined && input.name !== current.name) await this.checkNameIsFree(input.name);
    return toDishDto(await this.menu.updateDish(id, input));
  }

  async deleteDish(id: number) {
    await this.findDishOr404(id);
    // Supprimer un plat déjà commandé casserait l'historique des commandes
    if (await this.menu.isDishOrdered(id)) {
      throw new AppError(409, "CONFLICT", "Ce plat a déjà été commandé : rendez-le indisponible à la place");
    }
    await this.menu.deleteDish(id);
  }

  // ─── Règles partagées ───

  private async findDishOr404(id: number): Promise<DishRecord> {
    const dish = await this.menu.findDishById(id);
    if (!dish) throw new AppError(404, "NOT_FOUND", "Plat introuvable");
    return dish;
  }

  private async checkNameIsFree(name: string) {
    if (await this.menu.findDishByName(name)) {
      throw new AppError(409, "CONFLICT", "Un plat porte déjà ce nom");
    }
  }

  // Catégorie et allergènes doivent exister → sinon 422 INVALID_REFERENCE
  private async checkReferences(categoryId?: number, allergenCodes?: string[]) {
    if (categoryId !== undefined && !(await this.menu.categoryExists(categoryId))) {
      throw new AppError(422, "INVALID_REFERENCE", `Catégorie ${categoryId} inconnue`);
    }
    if (allergenCodes?.length) {
      const existing = await this.menu.findExistingAllergenCodes(allergenCodes);
      const unknown = allergenCodes.filter((code) => !existing.includes(code));
      if (unknown.length > 0) {
        throw new AppError(422, "INVALID_REFERENCE", `Allergène(s) inconnu(s) : ${unknown.join(", ")}`);
      }
    }
  }
}