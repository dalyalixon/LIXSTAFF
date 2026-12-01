import { readList, updateList } from './worker-store.mjs';

export const WORKERS_FILE = 'workers-extra.json';
export const DELETED_FILE = 'workers-deleted.json';

const ADMIN_USERS = {
  'c.portella@lixon.net': 'Portella2024!',
  'b.potiaux@lixon.net':  'Potiaux2024!'
};

function checkAuth(username, password) {
  return username && password && ADMIN_USERS[username] === password;
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function fail(res, e) {
  if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
  console.error(e);
  res.status(500).json({ error: "Erreur d'enregistrement, réessayez dans un instant." });
}

export async function addWorkerHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password, worker } = req.body || {};
  if (!checkAuth(username, password)) return res.status(401).json({ error: 'Non autorisé' });
  if (!worker || !worker.matricule || !worker.nom || !worker.prenom || !worker.fonction)
    return res.status(400).json({ error: 'Champs obligatoires manquants (matricule, nom, prenom, fonction)' });

  const entry = {
    matricule: String(worker.matricule).trim(),
    nom:       String(worker.nom).trim().toUpperCase(),
    prenom:    String(worker.prenom).trim().toUpperCase(),
    naissance: worker.naissance || '',
    entree:    worker.entree    || '',
    qualif:    String(worker.qualif || '').trim(),
    fonction:  String(worker.fonction).trim()
  };
  try {
    const workers = await updateList(WORKERS_FILE, list => {
      if (list.some(w => String(w.matricule) === entry.matricule))
        throw new HttpError(409, `Le matricule ${entry.matricule} existe déjà.`);
      return [...list, entry];
    }, `Ajout ouvrier ${entry.matricule} ${entry.nom} ${entry.prenom}`);
    res.status(200).json({ success: true, total: workers.length });
  } catch (e) { fail(res, e); }
}

export async function deleteWorkerHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password, matricule } = req.body || {};
  if (!checkAuth(username, password)) return res.status(401).json({ error: 'Non autorisé' });
  if (!matricule) return res.status(400).json({ error: 'Matricule manquant' });

  try {
    const workers = await updateList(WORKERS_FILE, list => {
      const filtered = list.filter(w => String(w.matricule) !== String(matricule));
      if (filtered.length === list.length) throw new HttpError(404, `Matricule ${matricule} introuvable.`);
      return filtered;
    }, `Suppression ouvrier ${matricule}`);
    res.status(200).json({ success: true, total: workers.length });
  } catch (e) { fail(res, e); }
}

export async function hideWorkerHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password, matricule } = req.body || {};
  if (!checkAuth(username, password)) return res.status(401).json({ error: 'Non autorisé' });
  if (!matricule) return res.status(400).json({ error: 'Matricule manquant' });

  try {
    await updateList(DELETED_FILE, list =>
      list.includes(String(matricule)) ? list : [...list, String(matricule)],
      `Masquage ouvrier ${matricule}`);
    res.status(200).json({ success: true });
  } catch (e) { fail(res, e); }
}

export async function restoreWorkerHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password, matricule } = req.body || {};
  if (!checkAuth(username, password)) return res.status(401).json({ error: 'Non autorisé' });
  if (!matricule) return res.status(400).json({ error: 'Matricule manquant' });

  try {
    await updateList(DELETED_FILE, list => list.filter(m => m !== String(matricule)),
      `Restauration ouvrier ${matricule}`);
    res.status(200).json({ success: true });
  } catch (e) { fail(res, e); }
}

// Sert les listes à jour (remplace les fichiers statiques du même nom).
export async function listHandler(file, res) {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await readList(file));
  } catch (e) {
    console.error(e);
    res.status(500).json([]);
  }
}
