# La Roulotte — API de click & collect

API back-end du food truck **La Roulotte** : consultation de la carte, comptes, commandes et suivi en cuisine.
Elle respecte le contrat `contrat/openapi.yaml` du kit fourni et alimente le front fourni.

**Stack :** Node.js 22+, TypeScript strict, Express 5, Prisma 7 (SQLite), Zod, Vitest, Supertest.

---

## Lancer le projet

```bash
npm install                   # lance aussi `prisma generate` (postinstall)
cp .env.example .env          # PowerShell : Copy-Item .env.example .env
npx prisma migrate deploy     # applique les migrations
npm run seed                  # carte + comptes de démonstration
npm run dev                   # http://localhost:3000
```

Puis, dans le kit : `npm run front` (http://localhost:5173) et `npm run recette:2`.
La recette crée des plats et des commandes : relancer `npm run seed` pour repartir de zéro.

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
| 1 — Service minimum | 37 / 37 | ✔ | `palier-1` |
| 2 — Coup de feu en cuisine | 52 / 52 (paliers 1 + 2) | 45 au total | `palier-2` |
| 3 — En direct | — | — | — |
| 4 — Encaissement | — | — | — |

## Ce qui ne marche pas

- Palier 3 non commencé : pas de `X-Request-Id`, `/health` ne vérifie pas encore la base, pas de flux `GET /events`
  (le front se rabat sur une actualisation toutes les 5 s), pas de photo de plat (`PUT /dishes/:id/image`).
- Palier 4 (paiement) non commencé.

---

## Depuis la soutenance intermédiaire (fin du palier 1)

À la soutenance intermédiaire, le palier 1 était terminé : carte publique, comptes, création et consultation
des commandes. Depuis, nous avons réalisé **tout le palier 2** :

### 1. Le stock des plats
- Nouveau champ `Dish.stock` (`Int?`, `null` = illimité), migration `stock_des_plats`, chargé par le seed depuis `menu.json`.
- Exposé dans chaque plat (`GET /dishes`, `GET /dishes/:id`).

### 2. L'administration de la carte (ADMIN)
- `POST /dishes` → 201 + `Location`, valeurs par défaut (`description ""`, `available true`, `stock null`).
- `PATCH /dishes/:id` → modification partielle et stricte (au moins un champ, champ inconnu → 400) ; la liste d'allergènes est remplacée.
- `DELETE /dishes/:id` → 204, ou **409 CONFLICT** si le plat a déjà été commandé (on le rend indisponible à la place).
- Nom déjà pris → 409 CONFLICT ; catégorie ou allergène inconnu → **422 INVALID_REFERENCE**.
- Routes protégées par `requireAuth` + `requireRole("ADMIN")` : 401 sans token, 403 pour un client ou la cuisine.

### 3. Le stock dans les commandes
- Commander **décrémente le stock** ; pas assez de portions → **409 OUT_OF_STOCK** avec `details: [{ dishId, available }]`.
- **Tout ou rien** : le stock et la commande sont écrits dans **une transaction** Prisma ; si un plat manque, l'erreur
  annule tout et aucune portion n'est consommée.
- **Commandes simultanées** : le décrément est conditionnel (`updateMany` avec `stock >= quantité`), donc atomique
  côté base. Deux clients en même temps ne peuvent jamais vendre plus que le stock.

### 4. Le cycle de vie des commandes
- `PATCH /orders/:id/status` : `RECEIVED → PREPARING → READY → PICKED_UP`, et `RECEIVED | PREPARING | READY → CANCELLED`.
  Les transitions autorisées sont décrites dans une table `TRANSITIONS` du service ; toute autre → **409 INVALID_TRANSITION**.
- **STAFF / ADMIN** voient toutes les commandes et les font avancer.
- **CUSTOMER** : seulement SA commande (sinon 404), seulement vers `CANCELLED` (sinon 403), seulement depuis `RECEIVED` (sinon 409).
- Une **annulation remet les portions en stock**, dans la même transaction que le changement de statut.
- Le changement de statut vérifie le statut de départ dans la requête (`where: { id, status: from }`) :
  si la commande a été modifiée entre-temps, rien n'est écrit.

### 5. Nettoyage et tests
- `order.repository.ts` réécrit sans cast : les types viennent directement de Prisma (`satisfies Prisma.OrderInclude`).
- Nouveaux tests : `tests/menu.admin.test.ts` (HTTP) et `tests/orders.status.test.ts` (service) ; recette 2 entièrement verte.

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
  Dish { int id string name string description int priceCents boolean available int stock }
  Order { int id OrderStatus status string note int totalCents datetime createdAt datetime updatedAt }
  OrderItem { int orderId int dishId int quantity int unitPriceCents }
```

- **1-n** : `Category → Dish`, `User → Order`.
- **n-n implicite** : `Dish ↔ Allergen` (table de jointure gérée par Prisma).
- **n-n explicite** : `Order ↔ Dish` via `OrderItem`, clé composite `(orderId, dishId)`, qui porte `quantity` et `unitPriceCents` (prix figé au moment de la commande).
- `Dish.stock` : portions restantes, `null` = illimité.
- Un plat déjà commandé ne peut pas être supprimé : `onDelete: Restrict` sur `OrderItem.dish` (et 409 côté service).

Migrations : `prisma/migrations/` (une par évolution du schéma : `init_users`, `carte_et_commandes`, `stock_des_plats`).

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
    ├── menu/            catégories, allergènes, plats (+ administration)
    └── orders/          commandes (+ cycle de vie, stock)
```

Chaque module suit les mêmes couches : **routes → controller → service → repository**.

| Couche | Rôle | Interdit |
|---|---|---|
| routes | URL, middlewares d'accès (`requireAuth`, `requireRole`) | logique métier |
| controller | lit `req`, valide avec Zod, appelle le service, répond | accès à la base |
| service | règles métier (prix, propriété des commandes, transitions…) | `req` / `res`, Prisma |
| repository | accès aux données, transactions | règles métier |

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
| **DTO** | Entrée : schémas Zod stricts (un champ inconnu comme `role` ou un prix envoyé par le client est refusé). Sortie : fonctions `toXxxDto`, jamais de `passwordHash`. | `menu/menu.dto.ts`, `orders/order.schemas.ts`, `orders/order.dto.ts` |
| Decorator | <!-- TODO palier 3 : repository de carte avec cache --> | |
| Observer | <!-- TODO palier 3 : bus d'événements → SSE --> | |

---

## Contrôle d'accès

| Accès | Routes |
|---|---|
| Public | `GET /health`, `/categories`, `/allergens`, `/dishes`, `/dishes/:id`, `POST /auth/register`, `POST /auth/login` |
| Connecté (`requireAuth`) | `GET /auth/me`, `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status` |
| ADMIN (`requireRole("ADMIN")`) | `POST /dishes`, `PATCH /dishes/:id`, `DELETE /dishes/:id` |

- Le **rôle** est vérifié dans les routes (`requireRole`) ; la **propriété** d'une commande est vérifiée **dans le service** :
  la commande d'un autre client répond **404** (on ne révèle pas qu'elle existe).
- STAFF et ADMIN voient et font avancer toutes les commandes ; un CUSTOMER ne peut qu'annuler la sienne tant qu'elle est `RECEIVED`.
- Hachage bcrypt, JWT, Helmet, CORS et anti force brute : fournis par `src/fourni/auth`, branché sans modification.

---

## Tests

- **HTTP (Supertest)** sur `createApp(container)` avec des repositories en mémoire : aucune base, aucune API lancée.
- **Unitaires de services** avec de faux repositories (objets qui respectent l'interface).
- Les cas d'erreur sont testés autant que les cas nominaux (400, 401, 403, 404, 409, 422).

| Fichier | Ce qui est testé |
|---|---|
| `tests/app.test.ts` | socle (health, 404, JSON invalide) et authentification (inscription, rôle refusé, 409, 401, `/auth/me`) |
| `tests/menu.http.test.ts` | carte en HTTP : filtres, tri, pagination, 400 / 404 |
| `tests/menu.service.test.ts` | service de la carte avec un faux repository (DTO, 404) |
| `tests/menu.admin.test.ts` | administration de la carte : 401 / 403, 201 + Location, 409, 422, PATCH partiel, DELETE 204 / 409 |
| `tests/orders.service.test.ts` | prix pris en base, 422 DISH_UNAVAILABLE, accès aux commandes selon le rôle |
| `tests/orders.status.test.ts` | transitions de statut (409 INVALID_TRANSITION) et droits du client (403 / 404 / 409) |

---

## Répartition du travail

| Membre | Rôle | Fichiers principaux |
|---|---|---|
| <!-- Prénom A --> | Base de données et carte | `prisma/schema.prisma`, `prisma/seed.ts`, `src/modules/menu/` |
| <!-- Prénom B --> | Commandes | `src/modules/orders/` |
| <!-- Prénom C --> | Socle, authentification, tests | `config.ts`, `db.ts`, `container.ts`, `app.ts`, `shared/`, `modules/users/`, `tests/` |
