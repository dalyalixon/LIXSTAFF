// Stockage durable des listes d'ouvriers ajoutés / masqués.
//
// Les hébergeurs (Render, Railway…) effacent les fichiers écrits sur le serveur
// à chaque redémarrage : les ajouts / suppressions disparaissaient le lendemain.
// Si GITHUB_TOKEN est défini, les fichiers sont lus et écrits directement dans
// le dépôt GitHub (branche GITHUB_BRANCH, "donnees-ouvriers" par défaut, pour ne
// pas relancer un déploiement à chaque modification).
// Sans GITHUB_TOKEN, on retombe sur les fichiers locaux (pratique en local).
//
// Variables d'environnement :
//   GITHUB_TOKEN   jeton GitHub avec accès "Contents: Read and write" au dépôt
//   GITHUB_REPO    "proprietaire/depot"  (défaut : dalyalixon/LIXSTAFF)
//   GITHUB_BRANCH  branche de stockage    (défaut : donnees-ouvriers)

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const TOKEN  = process.env.GITHUB_TOKEN || '';
const REPO   = process.env.GITHUB_REPO || 'dalyalixon/LIXSTAFF';
const BRANCH = process.env.GITHUB_BRANCH || 'donnees-ouvriers';
const API    = `https://api.github.com/repos/${REPO}`;

export const STORE_MODE = TOKEN ? 'github' : 'local';
if (!TOKEN) {
  console.warn('⚠️  GITHUB_TOKEN absent : les ouvriers ajoutés/masqués sont stockés en local ' +
               'et seront perdus au prochain redémarrage du serveur hébergé.');
}

const cache = new Map();      // fichier -> { data, sha }
let queue = Promise.resolve(); // les écritures passent une par une
let branchReady = null;

function gh(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'lixstaff-server',
      ...(options.headers || {})
    }
  });
}

// Crée la branche de stockage à partir de la branche par défaut si elle n'existe pas.
function ensureBranch() {
  if (!branchReady) {
    branchReady = (async () => {
      const r = await gh(`${API}/git/ref/heads/${encodeURIComponent(BRANCH)}`);
      if (r.ok) return;
      if (r.status !== 404) throw new Error(`GitHub branche: ${r.status} ${await r.text()}`);
      const repo = await gh(API);
      if (!repo.ok) throw new Error(`GitHub dépôt: ${repo.status} ${await repo.text()}`);
      const { default_branch } = await repo.json();
      const base = await gh(`${API}/git/ref/heads/${encodeURIComponent(default_branch)}`);
      if (!base.ok) throw new Error(`GitHub branche de base: ${base.status}`);
      const { object } = await base.json();
      const c = await gh(`${API}/git/refs`, {
        method: 'POST',
        body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: object.sha })
      });
      if (!c.ok && c.status !== 422) throw new Error(`GitHub création branche: ${c.status} ${await c.text()}`);
    })().catch(e => { branchReady = null; throw e; });
  }
  return branchReady;
}

async function ghRead(file) {
  await ensureBranch();
  const r = await gh(`${API}/contents/${file}?ref=${encodeURIComponent(BRANCH)}`);
  if (r.status === 404) return { data: [], sha: null };
  if (!r.ok) throw new Error(`GitHub lecture ${file}: ${r.status} ${await r.text()}`);
  const j = await r.json();
  let data = [];
  try { data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf-8')); } catch (_) {}
  return { data: Array.isArray(data) ? data : [], sha: j.sha };
}

async function ghWrite(file, data, sha, message) {
  const body = {
    message,
    branch: BRANCH,
    content: Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf-8').toString('base64')
  };
  if (sha) body.sha = sha;
  const r = await gh(`${API}/contents/${file}`, { method: 'PUT', body: JSON.stringify(body) });
  if (r.status === 409 || r.status === 422) return null; // conflit : quelqu'un a écrit entre-temps
  if (!r.ok) throw new Error(`GitHub écriture ${file}: ${r.status} ${await r.text()}`);
  const j = await r.json();
  return j.content.sha;
}

function localRead(file) {
  try {
    const p = path.join(ROOT, file);
    if (fs.existsSync(p)) {
      const d = JSON.parse(fs.readFileSync(p, 'utf-8'));
      return Array.isArray(d) ? d : [];
    }
  } catch (_) {}
  return [];
}

/** Lit une liste (tableau JSON). */
export async function readList(file) {
  if (STORE_MODE === 'local') return localRead(file);
  if (cache.has(file)) return cache.get(file).data;
  const entry = await ghRead(file);
  cache.set(file, entry);
  return entry.data;
}

/**
 * Modifie une liste de façon sûre.
 * `change(liste)` renvoie la nouvelle liste, ou lève une erreur pour annuler.
 */
export function updateList(file, change, message) {
  const run = async () => {
    if (STORE_MODE === 'local') {
      const next = change(localRead(file));
      fs.writeFileSync(path.join(ROOT, file), JSON.stringify(next, null, 2), 'utf-8');
      return next;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = attempt === 0 && cache.has(file) ? cache.get(file) : await ghRead(file);
      const next = change([...current.data]);
      const sha = await ghWrite(file, next, current.sha, message);
      if (sha) {
        cache.set(file, { data: next, sha });
        return next;
      }
      cache.delete(file); // conflit : on relit et on recommence
    }
    throw new Error(`Impossible d'enregistrer ${file} (conflits répétés).`);
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

/** Diagnostic : vérifie que la clé GitHub permet de lire le dépôt. */
export async function checkStorage() {
  if (STORE_MODE === 'local') return { mode: 'local', ok: false, error: 'GITHUB_TOKEN absent' };
  try {
    cache.clear();
    await readList('workers-extra.json');
    return { mode: 'github', repo: REPO, branch: BRANCH, ok: true };
  } catch (e) {
    return { mode: 'github', repo: REPO, branch: BRANCH, ok: false, error: String(e.message).slice(0, 300) };
  }
}
