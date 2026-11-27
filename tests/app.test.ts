import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { createContainer } from "../src/container.js";
import type { Config } from "../src/config.js";
import { InMemoryMenuRepository } from "../src/modules/menu/menu.repository.js";
import { InMemoryUserRepository } from "../src/modules/users/user.repository.js";
import { noOrders } from "./fixtures/orders.js";

// Une config de test écrite en dur : pas besoin du fichier .env
const testConfig: Config = {
  PORT: 0,
  DATABASE_URL: "file:./test.db",
  JWT_SECRET: "secret-de-test-assez-long",
  JWT_EXPIRES_IN: "1h",
  CORS_ORIGIN: "http://localhost:5173",
};

let app: Express;

// Une application neuve avant chaque test : les tests ne se polluent pas entre eux
beforeEach(() => {
  app = createApp(
    createContainer(testConfig, { users: new InMemoryUserRepository(), menu: new InMemoryMenuRepository() , orders: noOrders}),
  );
});

const alice = { email: "alice@test.fr", name: "Alice", password: "motdepasse" };

describe("socle", () => {
  it("GET /health → 200 { status: ok }", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("route inconnue → 404 NOT_FOUND au format du contrat", async () => {
    const res = await request(app).get("/nimporte");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("JSON mal formé → 400 INVALID_JSON", async () => {
    const res = await request(app)
      .post("/auth/register")
      .set("Content-Type", "application/json")
      .send("{ pas du json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});

describe("auth", () => {
  it("inscription → 201, rôle CUSTOMER, jamais de passwordHash", async () => {
    const res = await request(app).post("/auth/register").send(alice);
    expect(res.status).toBe(201);
    expect(res.body.role).toBe("CUSTOMER");
    expect(res.body).not.toHaveProperty("passwordHash");
    expect(res.body).not.toHaveProperty("password");
  });

  it("inscription avec un champ role → 400 (pas d'élévation de privilèges)", async () => {
    const res = await request(app).post("/auth/register").send({ ...alice, role: "ADMIN" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("email déjà utilisé → 409 CONFLICT", async () => {
    await request(app).post("/auth/register").send(alice);
    const res = await request(app).post("/auth/register").send(alice);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("GET /auth/me sans token → 401 UNAUTHORIZED", async () => {
    const res = await request(app).get("/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("connexion puis GET /auth/me → l'utilisateur connecté", async () => {
    await request(app).post("/auth/register").send(alice);
    const login = await request(app).post("/auth/login").send({ email: alice.email, password: alice.password });
    expect(login.status).toBe(200);

    const me = await request(app).get("/auth/me").set("Authorization", `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(alice.email);
    expect(me.body).not.toHaveProperty("passwordHash");
  });
});