import { z } from "zod";

// Le schéma de toutes les variables d'environnement de l'API.
// Si une variable obligatoire manque ou est invalide, l'API refuse de démarrer.
const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL est obligatoire"),
  JWT_SECRET: z.string().min(16, "JWT_SECRET doit faire au moins 16 caractères"),
  JWT_EXPIRES_IN: z.string().default("2h"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    console.error("Configuration invalide :");
    for (const issue of result.error.issues) {
      console.error(`  - ${issue.path.join(".")} : ${issue.message}`);
    }
    process.exit(1);
  }
  return result.data;
}