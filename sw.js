// Service worker : copie des fichiers pour ouvrir l'appli sans réseau.
// À CHAQUE NOUVELLE VERSION : changer le numéro ci-dessous.
const CACHE = "hub-v0.1.1";
const LIBS = "hub-libs";   // bibliothèques à version fixe, gardées entre les versions

const FICHIERS = [
  "./", "index.html", "style.css", "app.js", "champs-mobile.js", "garde-fiche.js", "notes-idees.js", "reglages-communs.js",
  "CHANGELOG.md", "firebase-config.js", "manifest.json", "icones/icone.svg", "icones/icone-192.png"
];
const LIBS_DEPART = ["app", "auth", "firestore"].map(m => `https://www.gstatic.com/firebasejs/12.4.0/firebase-${m}.js`);
const FIXES = ["www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];
const bonne = rep => rep && (rep.ok || rep.type === "opaque");

// « reload » : GitHub laisse garder un fichier 10 min sans revérifier.
self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: "reload" }))))
      .then(() => caches.open(LIBS)).then(c => Promise.all(LIBS_DEPART.map(u =>
        c.match(u).then(d => d || fetch(u).then(rep => bonne(rep) && c.put(u, rep))).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

// PIÈGE : toutes mes applis partagent les mêmes caches (même adresse github.io).
// N'effacer QUE ceux du Hub, sinon les autres applis ne s'ouvrent plus hors ligne.
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(noms => Promise.all(noms.filter(n => n.startsWith("hub-") && n !== CACHE && n !== LIBS).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Copie « opaque » refusée à une demande cors (module) : sinon page blanche.
  if (FIXES.includes(url.hostname)) {
    e.respondWith(
      caches.match(req).then(copie => (copie && !(copie.type === "opaque" && req.mode === "cors")) ? copie : fetch(req).then(rep => {
        if (bonne(rep)) { const clone = rep.clone(); caches.open(LIBS).then(c => c.put(req, clone)); }
        return rep;
      }))
    );
    return;
  }

  // Réseau d'abord, copie si hors ligne ou au bout de 3 s. Vaut aussi pour les icônes
  // et CHANGELOG.md des autres applis (../app-…). req.url et pas req : obligatoire pour une page.
  if (url.origin === location.origin) {
    const reseau = fetch(req.url, { cache: "no-cache" }).then(rep => {
      if (!url.search && bonne(rep)) { const clone = rep.clone(); caches.open(CACHE).then(c => c.put(req, clone)); }
      return rep;
    });
    const copie = () => caches.match(req, { ignoreSearch: true });
    const attente = new Promise(ok => setTimeout(ok, 3000)).then(copie).then(c => c || reseau);
    e.respondWith(Promise.race([reseau, attente]).catch(() => copie().then(c => c || Response.error())));
    e.waitUntil(reseau.catch(() => {}));
  }
});
