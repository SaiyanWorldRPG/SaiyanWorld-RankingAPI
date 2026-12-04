require("dotenv").config();
const express = require("express");
const axios = require("axios");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

//-------------------------------------------------------------
// CONFIG GITHUB
//-------------------------------------------------------------
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const repoOwner = process.env.REPO_OWNER;
const repoName = process.env.REPO_NAME;
const filePath = process.env.FILE_PATH || "ranking.json";

const GITHUB_HEADERS = {
  Authorization: `token ${GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "SaiyanWorld-RankingAPI"
};

// Cache simples em memória para GET (reduz chamadas à API do GitHub)
const CACHE_TTL_MS = 30 * 1000;
let cachedRanking = null;
let cachedAt = 0;

// Fila de escrita para evitar conflito de SHA (HTTP 409) em POSTs simultâneos
let writeQueue = Promise.resolve();
function enqueueWrite(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

//-------------------------------------------------------------
// FUNÇÃO: Carregar ranking do GitHub
//-------------------------------------------------------------
async function loadRanking() {
  const url = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/${filePath}`;

  try {
    const response = await axios.get(url, { headers: GITHUB_HEADERS });
    const sha = response.data.sha;
    const content = Buffer.from(response.data.content, "base64").toString("utf8");
    const json = JSON.parse(content);

    if (!json || typeof json !== "object" || typeof json.players !== "object") {
      return { json: { players: {} }, sha };
    }

    return { json, sha };
  } catch (e) {
    if (e.response && e.response.status === 404) {
      return { json: { players: {} }, sha: null };
    }
    console.error("Erro ao carregar ranking do GitHub:", e.response?.data || e.message);
    throw e;
  }
}

//-------------------------------------------------------------
// FUNÇÃO: Salvar ranking no GitHub
//-------------------------------------------------------------
async function saveRanking(json, sha) {
  const url = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/${filePath}`;
  const newContent = Buffer.from(JSON.stringify(json, null, 2), "utf8").toString("base64");

  const body = {
    message: "Atualizar ranking global",
    content: newContent
  };

  if (sha) {
    body.sha = sha;
  }

  const response = await axios.put(url, body, { headers: GITHUB_HEADERS });
  cachedRanking = json;
  cachedAt = Date.now();
  return response.data;
}

//-------------------------------------------------------------
// POST /api/ranking — jogo envia score
//-------------------------------------------------------------
app.post("/api/ranking", async (req, res) => {
  try {
    const rawId = req.body?.player_id;
    const rawName = req.body?.player_name;
    const numericScore = Number(req.body?.score);
    const outfit = Number.isFinite(Number(req.body?.outfit)) ? Math.max(0, Math.floor(Number(req.body.outfit))) : 0;
    const timestamp = typeof req.body?.timestamp === "string" && req.body.timestamp.trim()
      ? req.body.timestamp.trim()
      : new Date().toISOString();

    const player_id = rawId !== undefined && rawId !== null ? String(rawId).trim() : "";
    const player_name = rawName !== undefined && rawName !== null ? String(rawName).trim() : "";

    if (!player_id || !player_name || !Number.isFinite(numericScore) || numericScore < 0) {
      return res.status(400).json({ error: "Dados inválidos" });
    }

    const score = Math.floor(numericScore);

    await enqueueWrite(async () => {
      const { json, sha } = await loadRanking();

      json.players[player_id] = {
        player_id,
        player_name: player_name.slice(0, 30),
        score,
        outfit,
        timestamp
      };

      await saveRanking(json, sha);
    });

    return res.json({ success: true });
  } catch (e) {
    console.error("Erro ao salvar ranking:", e.response?.data || e.message);
    return res.status(500).json({ error: "Erro interno" });
  }
});

//-------------------------------------------------------------
// GET /api/ranking — jogo consulta ranking
//-------------------------------------------------------------
app.get("/api/ranking", async (req, res) => {
  try {
    const now = Date.now();
    if (cachedRanking && now - cachedAt < CACHE_TTL_MS) {
      return res.json(cachedRanking);
    }

    const { json } = await loadRanking();
    cachedRanking = json;
    cachedAt = now;
    return res.json(json);
  } catch (e) {
    if (cachedRanking) {
      return res.json(cachedRanking);
    }
    console.error("Erro ao carregar ranking:", e.message);
    return res.status(500).json({ error: "Erro interno" });
  }
});

//-------------------------------------------------------------
// INICIAR SERVIDOR
//-------------------------------------------------------------
const PORT = process.env.PORT || 8080;

app.listen(PORT, () => {
  console.log(`Ranking API rodando na porta ${PORT}`);
});
