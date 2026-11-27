// ─── Les données de la carte, telles que le métier les voit ──────────────────
// Ces types ne dépendent PAS de Prisma : le service ne connaît que eux.

export type CategoryRecord = { id: number; name: string; position: number };

export type AllergenRecord = { id: number; code: string; label: string };

export type DishRecord = {
  id: number;
  name: string;
  description: string;
  priceCents: number;
  available: boolean;
  stock: number | null; // portions restantes, null = illimité (palier 2)
  categoryId: number;
  category: CategoryRecord;
  allergens: AllergenRecord[];
};

// Les filtres de GET /dishes (tous optionnels).
export type DishFilters = {
  categoryId?: number;
  available?: boolean;
  allergenFree?: string[]; // codes : plats ne contenant AUCUN de ces allergènes
  q?: string; // recherche dans le nom, insensible à la casse
};

export type Pagination = { page: number; pageSize: number };

// Un nouveau plat, déjà validé (palier 2). Les allergènes sont donnés par leurs codes.
export type NewDish = {
  name: string;
  description: string;
  priceCents: number;
  categoryId: number;
  allergens: string[];
  available: boolean;
  stock: number | null;
};

// ─── L'interface (DAO) ───────────────────────────────────────────────────────
// Le service dépend de cette interface, jamais d'une implémentation précise :
// Prisma en production, mémoire dans les tests (inversion des dépendances).
export interface MenuRepository {
  listCategories(): Promise<CategoryRecord[]>; // triées par position
  listAllergens(): Promise<AllergenRecord[]>; // triés par code
  findDishes(filters: DishFilters, pagination: Pagination): Promise<{ items: DishRecord[]; total: number }>;
  findDishById(id: number): Promise<DishRecord | null>;
  findByIds(ids: number[]): Promise<DishRecord[]>; // utilisé par OrderService (interface DishLookup de Robin)

  // Palier 2 : administration de la carte
  findCategoryById(id: number): Promise<CategoryRecord | null>;
  findAllergensByCodes(codes: string[]): Promise<AllergenRecord[]>; // seulement ceux qui existent
  findDishByName(name: string): Promise<DishRecord | null>;
  createDish(data: NewDish): Promise<DishRecord>;
}

// ─── Implémentation en mémoire (pour les tests) ──────────────────────────────
export class InMemoryMenuRepository implements MenuRepository {
  private categories: CategoryRecord[];
  private allergens: AllergenRecord[];
  private dishes: DishRecord[];

  constructor(data: { categories?: CategoryRecord[]; allergens?: AllergenRecord[]; dishes?: DishRecord[] } = {}) {
    // Copies : créer un plat dans un test ne doit pas modifier les fixtures des autres tests
    this.categories = [...(data.categories ?? [])];
    this.allergens = [...(data.allergens ?? [])];
    this.dishes = [...(data.dishes ?? [])];
  }

  async findCategoryById(id: number) {
    return this.categories.find((c) => c.id === id) ?? null;
  }

  async findAllergensByCodes(codes: string[]) {
    return this.allergens.filter((a) => codes.includes(a.code));
  }

  async findDishByName(name: string) {
    return this.dishes.find((d) => d.name === name) ?? null;
  }

  async createDish(data: NewDish) {
    const category = this.categories.find((c) => c.id === data.categoryId);
    if (!category) throw new Error("Catégorie inconnue : le service doit vérifier avant");
    const dish: DishRecord = {
      id: Math.max(0, ...this.dishes.map((d) => d.id)) + 1, // comme l'autoincrement
      name: data.name,
      description: data.description,
      priceCents: data.priceCents,
      available: data.available,
      stock: data.stock,
      categoryId: category.id,
      category,
      allergens: this.allergens.filter((a) => data.allergens.includes(a.code)),
    };
    this.dishes.push(dish);
    return dish;
  }

  async listCategories() {
    return [...this.categories].sort((a, b) => a.position - b.position);
  }

  async listAllergens() {
    return [...this.allergens].sort((a, b) => a.code.localeCompare(b.code));
  }

  async findDishes(filters: DishFilters, { page, pageSize }: Pagination) {
    const q = filters.q?.toLowerCase();
    const matching = this.dishes
      .filter((d) => filters.categoryId === undefined || d.categoryId === filters.categoryId)
      .filter((d) => filters.available === undefined || d.available === filters.available)
      .filter((d) => !q || d.name.toLowerCase().includes(q))
      .filter((d) => !filters.allergenFree?.some((code) => d.allergens.some((a) => a.code === code)))
      .sort((a, b) => a.category.position - b.category.position || a.name.localeCompare(b.name));

    const start = (page - 1) * pageSize;
    return { items: matching.slice(start, start + pageSize), total: matching.length };
  }

  async findDishById(id: number) {
    return this.dishes.find((d) => d.id === id) ?? null;
  }

  async findByIds(ids: number[]) {
    return this.dishes.filter((d) => ids.includes(d.id));
  }
}
