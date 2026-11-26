# La Roulotte — API de click & collect

API back-end du food truck **La Roulotte** : consultation de la carte, comptes, commandes et suivi en cuisine.
Elle respecte le contrat `contrat/openapi.yaml` du kit fourni et alimente le front fourni.

**Stack :** Node.js 22+, TypeScript strict, Express 5, Prisma 7 (SQLite), Zod, Vitest, Supertest.

---

## Lancer le projet

```bash
npm install
cp .env.example .env          # PowerShell : Copy-Item .env.example .env
npm run db:setup              # migrations + client Prisma + seed
npm run dev                   # http://localhost:3000
```

Puis, dans le kit : `npm run front` (http://localhost:5173) et `npm run recette:1`.

Tests : `npm test` (aucune base ni API lancée nécessaire) · Types : `npm run typecheck`

> npm 12 bloque par défaut les scripts d'installation des dépendances. Les paquets nécessaires
> (`better-sqlite3`, `esbuild`, `prisma`, `@prisma/engines`) sont autorisés dans `package.json` (`allowScripts`).

### Comptes de démonstration (seed)

| Email | Mot de passe | Rôle |
|---|---|---|
| admin@roulotte.test | Admin123! | ADMIN |
| cuisine@roulotte.test | Cuisine123! | STAFF |
| client@roulotte.test | Client123! | CUSTOMER |

---

## Palier atteint

| Palier | Recette | Nos tests | Tag |
|---|---|---|---|
| 1 — Service minimum | <!-- TODO --> 14 / 37 | 8 | <!-- TODO palier-1 --> |
| 2 — Coup de feu en cuisine | — | — | — |
| 3 — En direct | — | — | — |
| 4 — Encaissement | — | — | — |

## Ce qui ne marche pas

<!-- TODO : à remplir honnêtement avant le rendu -->
- Carte et commandes en cours de développement.

---

## Schéma de données

```mermaid
erDiagram
  User ||--o{ Order : "passe"
  Category ||--o{ Dish : "contient"
  Dish }o--o{ Allergen : "contient (n-n implicite)"
  Order ||--|{ OrderItem : "lignes"
  Dish ||--o{ OrderItem : "commandé dans"

  User { int id string email string name string passwordHash Role role datetime createdAt }
  Category { int id string name int position }
  Allergen { int id string code string label }
  Dish { int id string name string description int priceCents boolean available }
  Order { int id OrderStatus status string note int totalCents datetime createdAt datetime updatedAt }
  OrderItem { int orderId int dishId int quantity int unitPriceCents }
```

- **1-n** : `Category → Dish`, `User → Order`.
- **n-n implicite** : `Dish ↔ Allergen` (table de jointure gérée par Prisma).
- **n-n explicite** : `Order ↔ Dish` via `OrderItem`, clé composite `(orderId, dishId)`, qui porte `quantity` et `unitPriceCents` (prix figé au moment de la commande).
- Un plat déjà commandé ne peut pas être supprimé : `onDelete: Restrict` sur `OrderItem.dish`.

Migrations : `prisma/migrations/` (une par évolution du schéma).

---

## Architecture

```
src/
├── server.ts            point d'entrée : config → Prisma → container → app.listen
├── config.ts            variables d'environnement validées par Zod au démarrage
├── db.ts                PrismaClient (Singleton)
├── container.ts         composition root : crée et assemble tous les objets
├── app.ts               createApp(container) : middlewares et routes, dans l'ordre
├── shared/              écrit une seule fois (DRY) : erreurs, pagination
├── fourni/auth/         module d'authentification fourni (non modifié)
└── modules/
    ├── users/           repository branché sur le module auth
    ├── menu/            catégories, allergènes, plats
    └── orders/          commandes
```

Chaque module suit les mêmes couches : **routes → controller → service → repository**.

| Couche | Rôle | Interdit |
|---|---|---|
| routes | URL, middlewares d'accès (`requireAuth`, `requireRole`) | logique métier |
| controller | lit `req`, valide avec Zod, appelle le service, répond | accès à la base |
| service | règles métier (prix, propriété des commandes…) | `req` / `res`, Prisma |
| repository | accès aux données | règles métier |

**Ordre des middlewares (`app.ts`)** : `installSecurity` (Helmet, CORS, JSON ≤ 100 ko) → routes → 404 → `authErrorHandler` → `errorHandler`.

**Erreurs** : les services lancent `AppError(status, code, message, details?)` ; un gestionnaire unique (`src/shared/errors.ts`) produit le format du contrat `{ error: { code, message, details? } }`. Les erreurs Zod deviennent `400 VALIDATION_ERROR` ; toute erreur imprévue devient `500 INTERNAL_ERROR`, sans détail technique.

---

## Patterns

| Pattern | Problème résolu dans le projet | Fichier |
|---|---|---|
| **Composition root** | Un seul endroit crée les objets et injecte leurs dépendances : on peut brancher des repositories Prisma (prod) ou en mémoire (tests) sans toucher au reste (DIP). | `src/container.ts` |
| **Factory** | Fabriquer une application Express à partir d'un container : une app réelle dans `server.ts`, une app neuve et isolée pour chaque test. | `src/app.ts` (`createApp`) |
| **Singleton** | Un seul `PrismaClient` pour toute l'application : chaque instance ouvre ses propres connexions. | `src/db.ts` |
| **Adapter** | Le module auth fourni ne connaît pas notre base ; il exige l'interface `AuthUserStore`. Nos repositories d'utilisateurs s'y adaptent. | `src/modules/users/user.repository.ts` |
| **Repository (DAO)** | Le métier ne dépend que d'une interface ; seule l'implémentation Prisma importe Prisma. Implémentations interchangeables (LSP). | `src/modules/*/…repository.ts` |
| **DTO** | Entrée : schémas Zod stricts (un champ inconnu comme `role` est refusé). Sortie : fonctions `toXxxDto`, jamais de `passwordHash`. | `src/modules/*/` <!-- TODO fichiers --> |
| Decorator | <!-- TODO palier 3 : repository de carte avec cache --> | |
| Observer | <!-- TODO palier 3 : bus d'événements → SSE --> | |

---

## Contrôle d'accès

| Accès | Routes |
|---|---|
| Public | `GET /health`, `/categories`, `/allergens`, `/dishes`, `/dishes/:id`, `POST /auth/register`, `POST /auth/login` |
| Connecté (`requireAuth`) | `GET /auth/me`, `/orders` |
| <!-- TODO palier 2 : admin, cuisine --> | |

- La propriété des commandes est vérifiée **dans le service** : la commande d'un autre client répond **404** (on ne révèle pas qu'elle existe).
- Hachage bcrypt, JWT, Helmet, CORS et anti force brute : fournis par `src/fourni/auth`, branché sans modification.

---

## Tests

- **HTTP (Supertest)** sur `createApp(container)` avec des repositories en mémoire : aucune base, aucune API lancée.
- **Unitaires de services** avec de faux repositories (objets qui respectent l'interface).
- Les cas d'erreur sont testés autant que les cas nominaux (400, 401, 404, 409, 422).

| Fichier | Ce qui est testé |
|---|---|
| `tests/app.test.ts` | socle (health, 404, JSON invalide) et authentification (inscription, rôle refusé, 409, 401, `/auth/me`) |
| <!-- TODO --> | |

---

## Répartition du travail

| Membre | Rôle | Fichiers principaux |
|---|---|---|
| <!-- Prénom A --> | Base de données et carte | `prisma/schema.prisma`, `prisma/seed.ts`, `src/modules/menu/` |
| <!-- Prénom B --> | Commandes | `src/modules/orders/` |
| <!-- Prénom C --> | Socle, authentification, tests | `config.ts`, `db.ts`, `container.ts`, `app.ts`, `shared/`, `modules/users/`, `tests/` |