import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { createContainer } from "../src/container.js";
import { InMemoryMenuRepository } from "../src/modules/menu/menu.repository.js";
import { InMemoryUserRepository } from "../src/modules/users/user.repository.js";
import { menuData } from "./fixtures/menu.js";
import { noOrders } from "./fixtures/orders.js";

// Tests HTTP de la carte : Supertest sur createApp(container), avec des repositories
// EN MÉMOIRE → ni base de données, ni API lancée.

const testConfig: Config = {
  PORT: 0,
  DATABASE_URL: "file:./test.db",
  JWT_SECRET: "secret-de-test-assez-long",
  JWT_EXPIRES_IN: "1h",
  CORS_ORIGIN: "http://localhost:5173",
};

let app: Express;

beforeEach(() => {
  const repos = { users: new InMemoryUserRepository(), menu: new InMemoryMenuRepository(menuData) , orders: noOrders};
  app = createApp(createContainer(testConfig, repos));
});

const names = (res: request.Response) => res.body.items.map((d: { name: string }) => d.name);

describe("GET /categories et /allergens (publics)", () => {
  it("GET /categories → triées par position, sans token", async () => {
    const res = await request(app).get("/categories");
    expect(res.status).toBe(200);
    expect(res.body.map((c: { name: string }) => c.name)).toEqual(["Burgers", "Boissons"]);
  });

  it("GET /allergens → triés par code", async () => {
    const res = await request(app).get("/allergens");
    expect(res.status).toBe(200);
    expect(res.body.map((a: { code: string }) => a.code)).toEqual(["gluten", "lait", "sesame"]);
  });
});

describe("GET /dishes", () => {
  it("renvoie une page { items, total, page, pageSize }, triée par catégorie puis par nom", async () => {
    const res = await request(app).get("/dishes");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, page: 1, pageSize: 20 });
    expect(names(res)).toEqual(["Burger végé", "Le Burger du mois", "Le Classique", "Citronnade", "Thé glacé"]);
  });

  it("pagination : page=2&pageSize=2 → les plats 3 et 4, total inchangé", async () => {
    const res = await request(app).get("/dishes?page=2&pageSize=2");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(names(res)).toEqual(["Le Classique", "Citronnade"]);
  });

  it("allergenFree=gluten,lait → aucun plat contenant l'un de ces allergènes", async () => {
    const res = await request(app).get("/dishes?allergenFree=gluten,lait");
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(["Citronnade", "Thé glacé"]);
  });

  it("available=false → seulement les plats indisponibles", async () => {
    const res = await request(app).get("/dishes?available=false");
    expect(names(res)).toEqual(["Le Burger du mois"]);
  });

  it("category=<id> → seulement les plats de cette catégorie", async () => {
    const res = await request(app).get("/dishes?category=2");
    expect(names(res)).toEqual(["Citronnade", "Thé glacé"]);
  });

  it("q → recherche dans le nom, insensible à la casse", async () => {
    const res = await request(app).get("/dishes?q=BURGER");
    expect(names(res)).toEqual(["Burger végé", "Le Burger du mois"]);
  });

  it("pageSize=51 → 400 VALIDATION_ERROR (50 au plus)", async () => {
    const res = await request(app).get("/dishes?pageSize=51");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("paramètre inconnu → 400 (schéma strict)", async () => {
    const res = await request(app).get("/dishes?role=ADMIN");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("available=oui → 400", async () => {
    const res = await request(app).get("/dishes?available=oui");
    expect(res.status).toBe(400);
  });
});

describe("GET /dishes/:id", () => {
  it("plat existant → 200 au format du contrat", async () => {
    const res = await request(app).get("/dishes/2");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 2,
      name: "Le Classique",
      available: true,
      category: { id: 1, name: "Burgers" },
    });
    expect(res.body.allergens).toContainEqual({ code: "gluten", label: "Gluten" });
    expect(res.body).not.toHaveProperty("categoryId");
  });

  it("stock : un nombre si limité, null si illimité", async () => {
    const limite = await request(app).get("/dishes/5");
    const illimite = await request(app).get("/dishes/2");
    expect(limite.body.stock).toBe(10);
    expect(illimite.body.stock).toBeNull();
  });

  it("plat inconnu → 404 NOT_FOUND", async () => {
    const res = await request(app).get("/dishes/999");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("id non numérique → 400 VALIDATION_ERROR", async () => {
    const res = await request(app).get("/dishes/abc");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].path).toBe("id");
  });
});
