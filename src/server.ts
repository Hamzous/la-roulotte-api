import "dotenv/config";
import express from "express";
import { loadConfig } from "./config.js";

const config = loadConfig();

const app = express();
app.get("/health", (_req, res) => { res.json({ status: "ok" }); });
app.listen(config.PORT, () => console.log(`API sur http://localhost:${config.PORT}`));