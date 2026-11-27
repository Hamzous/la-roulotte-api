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
  stock: number | null; // portions restantes ; null = illimité
  categoryId: number;
  category: CategoryRecord;
  allergens: AllergenRecord[];
};

// Ce qu'on écrit pour créer / modifier un plat (allergènes = leurs codes).
export type DishWriteData = {
  name: string;
  description: string;
  priceCents: number;
  categoryId: number;
  allergens: string[];
  available: boolean;
  stock: number | null;
};

// Les filtres de GET /dishes (tous optionnels).
export type DishFilters = {
  categoryId?: number;
  available?: boolean;
  allergenFree?: string[]; // codes : plats ne contenant AUCUN de ces allergènes
  q?: string; // recherche dans le nom, insensible à la casse
};

export type Pagination = { page: number; pageSize: number };

// ─── L'interface (DAO) ───────────────────────────────────────────────────────
// Le service dépend de cette interface, jamais d'une implémentation précise :
// Prisma en production, mémoire dans les tests (inversion des dépendances).
export interface MenuRepository {
  listCategories(): Promise<CategoryRecord[]>; // triées par position
  listAllergens(): Promise<AllergenRecord[]>; // triés par code
  findDishes(filters: DishFilters, pagination: Pagination): Promise<{ items: DishRecord[]; total: number }>;
  findDishById(id: number): Promise<DishRecord | null>;
  findByIds(ids: number[]): Promise<DishRecord[]>; // utilisé par OrderService (interface DishLookup)

  // ─── Palier 2 : administration de la carte ───
  categoryExists(id: number): Promise<boolean>;
  findExistingAllergenCodes(codes: string[]): Promise<string[]>; // ceux qui existent parmi `codes`
  findDishByName(name: string): Promise<DishRecord | null>;
  createDish(data: DishWriteData): Promise<DishRecord>;
  updateDish(id: number, data: Partial<DishWriteData>): Promise<DishRecord>;
  deleteDish(id: number): Promise<void>;
  isDishOrdered(id: number): Promise<boolean>; // présent dans au moins une commande ?
}

// ─── Implémentation en mémoire (pour les tests) ──────────────────────────────
export class InMemoryMenuRepository implements MenuRepository {
  private categories: CategoryRecord[];
  private allergens: AllergenRecord[];
  private dishes: DishRecord[];
  private orderedDishIds: Set<number>;

  constructor(
    data: {
      categories?: CategoryRecord[];
      allergens?: AllergenRecord[];
      dishes?: DishRecord[];
      orderedDishIds?: number[];
    } = {},
  ) {
    this.categories = data.categories ?? [];
    this.allergens = data.allergens ?? [];
    this.dishes = [...(data.dishes ?? [])];
    this.orderedDishIds = new Set(data.orderedDishIds ?? []);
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

  async categoryExists(id: number) {
    return this.categories.some((c) => c.id === id);
  }

  async findExistingAllergenCodes(codes: string[]) {
    return this.allergens.filter((a) => codes.includes(a.code)).map((a) => a.code);
  }

  async findDishByName(name: string) {
    return this.dishes.find((d) => d.name === name) ?? null;
  }

  async createDish(data: DishWriteData) {
    const id = Math.max(0, ...this.dishes.map((d) => d.id)) + 1;
    const dish = this.toRecord(id, data);
    this.dishes.push(dish);
    return dish;
  }

  async updateDish(id: number, data: Partial<DishWriteData>) {
    const index = this.dishes.findIndex((d) => d.id === id);
    const current = this.dishes[index]!;
    const merged: DishWriteData = {
      name: data.name ?? current.name,
      description: data.description ?? current.description,
      priceCents: data.priceCents ?? current.priceCents,
      categoryId: data.categoryId ?? current.categoryId,
      allergens: data.allergens ?? current.allergens.map((a) => a.code),
      available: data.available ?? current.available,
      stock: data.stock !== undefined ? data.stock : current.stock,
    };
    const dish = this.toRecord(id, merged);
    this.dishes[index] = dish;
    return dish;
  }

  async deleteDish(id: number) {
    this.dishes = this.dishes.filter((d) => d.id !== id);
  }

  async isDishOrdered(id: number) {
    return this.orderedDishIds.has(id);
  }

  // Reconstruit un DishRecord complet (catégorie et allergènes) à partir des données écrites.
  private toRecord(id: number, data: DishWriteData): DishRecord {
    return {
      id,
      name: data.name,
      description: data.description,
      priceCents: data.priceCents,
      available: data.available,
      stock: data.stock,
      categoryId: data.categoryId,
      category: this.categories.find((c) => c.id === data.categoryId)!,
      allergens: this.allergens.filter((a) => data.allergens.includes(a.code)),
    };
  }
}