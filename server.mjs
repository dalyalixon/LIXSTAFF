// server.mjs
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import sendEvalHandler from './api/send-eval.mjs';
import { addWorkerHandler, deleteWorkerHandler, hideWorkerHandler, restoreWorkerHandler,
         listHandler, WORKERS_FILE, DELETED_FILE } from './api/add-worker.mjs';
import { STORE_MODE, checkStorage } from './api/worker-store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json({ limit: '25mb' }));
// Listes d'ouvriers ajoutés / masqués : servies depuis le stockage durable
// (déclarées avant express.static pour passer devant les fichiers locaux).
app.get('/workers-extra.json',   (req, res) => listHandler(WORKERS_FILE, res));
app.get('/workers-deleted.json', (req, res) => listHandler(DELETED_FILE, res));

app.use(express.static(__dirname));

app.get('/health', (req, res) => res.json({ ok: true }));
// Diagnostic du stockage des ouvriers (ne renvoie jamais la clé)
app.get('/api/storage-check', async (req, res) => res.json(await checkStorage()));
app.post('/api/send-eval',     (req, res) => sendEvalHandler(req, res));
app.post('/api/add-worker',    (req, res) => addWorkerHandler(req, res));
app.post('/api/delete-worker', (req, res) => deleteWorkerHandler(req, res));
app.post('/api/hide-worker',   (req, res) => hideWorkerHandler(req, res));
app.post('/api/restore-worker',(req, res) => restoreWorkerHandler(req, res));

console.log('ENV:', {
  MAIL_PROVIDER: process.env.MAIL_PROVIDER,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_FROM: process.env.SMTP_FROM,
  STOCKAGE_OUVRIERS: STORE_MODE
});

app.listen(PORT, () => {
  console.log(`✅ Serveur lancé: http://localhost:${PORT}`);
});
