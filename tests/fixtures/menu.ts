import type { AllergenRecord, CategoryRecord, DishRecord } from "../../src/modules/menu/menu.repository.js";

// Une petite carte de test, indépendante de la base et de menu.json.

export const burgers: CategoryRecord = { id: 1, name: "Burgers", position: 1 };
export const boissons: CategoryRecord = { id: 2, name: "Boissons", position: 2 };

export const gluten: AllergenRecord = { id: 1, code: "gluten", label: "Gluten" };
export const lait: AllergenRecord = { id: 2, code: "lait", label: "Lait" };
export const sesame: AllergenRecord = { id: 3, code: "sesame", label: "Graines de sésame" };

function dish(
  id: number,
  name: string,
  category: CategoryRecord,
  allergens: AllergenRecord[],
  available = true,
  stock: number | null = null,
): DishRecord {
  return {
    id,
    name,
    description: `Description de ${name}`,
    priceCents: 1000 + id,
    available,
    stock,
    categoryId: category.id,
    category,
    allergens,
  };
}

// Volontairement dans le désordre : c'est au repository de trier.
export const dishes: DishRecord[] = [
  dish(1, "Thé glacé", boissons, []),
  dish(2, "Le Classique", burgers, [gluten, lait, sesame]),
  dish(3, "Burger végé", burgers, [gluten]),
  dish(4, "Le Burger du mois", burgers, [gluten, lait], false),
  dish(5, "Citronnade", boissons, [], true, 10), // la seule avec un stock limité
];

// Les catégories et allergènes aussi dans le désordre.
export const menuData = {
  categories: [boissons, burgers],
  allergens: [sesame, gluten, lait],
  dishes,
};
