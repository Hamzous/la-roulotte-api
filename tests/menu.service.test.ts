import { describe, expect, it, vi } from "vitest";
import { MenuService } from "../src/modules/menu/menu.service.js";
import type { MenuRepository } from "../src/modules/menu/menu.repository.js";
import { AppError } from "../src/shared/errors.js";
import { burgers, dishes } from "./fixtures/menu.js";

// Tests UNITAIRES du service : aucun Express, aucune base.
// On donne au service un FAUX repository (un objet qui respecte l'interface) :
// c'est le bénéfice concret de l'inversion des dépendances.
function fakeRepo(overrides: Partial<MenuRepository> = {}): MenuRepository {
  return {
    listCategories: async () => [],
    listAllergens: async () => [],
    findDishes: async () => ({ items: [], total: 0 }),
    findDishById: async () => null,
    findByIds: async () => [],
    categoryExists: async () => false,
    findExistingAllergenCodes: async () => [],
    findDishByName: async () => null,
    createDish: async () => {
      throw new Error("non utilisé dans ce test");
    },
    updateDish: async () => {
      throw new Error("non utilisé dans ce test");
    },
    deleteDish: async () => {},
    isDishOrdered: async () => false,
    ...overrides,
  };
}

const classique = dishes.find((d) => d.name === "Le Classique")!;

describe("MenuService", () => {
  it("listDishes transmet les filtres au repository (category → categoryId) et renvoie une page", async () => {
    const findDishes = vi.fn(async () => ({ items: [classique], total: 7 }));
    const service = new MenuService(fakeRepo({ findDishes }));

    const page = await service.listDishes({
      category: 1,
      available: true,
      allergenFree: ["lait"],
      q: "class",
      page: 2,
      pageSize: 5,
    });

    expect(findDishes).toHaveBeenCalledWith(
      { categoryId: 1, available: true, allergenFree: ["lait"], q: "class" },
      { page: 2, pageSize: 5 },
    );
    expect(page).toMatchObject({ total: 7, page: 2, pageSize: 5 });
    expect(page.items).toHaveLength(1);
  });

  it("getDish d'un plat inconnu → AppError 404 NOT_FOUND", async () => {
    const service = new MenuService(fakeRepo({ findDishById: async () => null }));

    const error = await service.getDish(999).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("getDish renvoie le DTO du contrat, sans champ interne (categoryId, id des allergènes)", async () => {
    const service = new MenuService(fakeRepo({ findDishById: async () => classique }));

    const dto = await service.getDish(classique.id);

    expect(dto).toEqual({
      id: classique.id,
      name: "Le Classique",
      description: classique.description,
      priceCents: classique.priceCents,
      available: true,
      stock: null,
      category: { id: burgers.id, name: "Burgers" },
      allergens: [
        { code: "gluten", label: "Gluten" },
        { code: "lait", label: "Lait" },
        { code: "sesame", label: "Graines de sésame" },
      ],
    });
    expect(dto).not.toHaveProperty("categoryId");
  });

  it("listCategories renvoie les catégories au format du contrat", async () => {
    const service = new MenuService(fakeRepo({ listCategories: async () => [burgers] }));

    expect(await service.listCategories()).toEqual([{ id: 1, name: "Burgers", position: 1 }]);
  });
});
