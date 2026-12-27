// =========================================================
// Hub — toutes mes applis au même endroit
//   1. Outils + réglages de l'appareil   2. Catalogue des applis
//   3. Compteurs (« à traiter »)   4. Données + synchro (Firebase)
//   5. Notes des applis   6. Écrans   7. Fiche et journal
//   8. Fenêtres (touche retour)   9. Réglages, familles   10. Clics et démarrage
// Lecture seule sur les autres applis, SAUF leur champ de notes.
// =========================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, query, where, onSnapshot, setDoc, updateDoc
} from "https://www.gstatic.com/firebasejs/12.4.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const VERSION = "0.1.4";
const NOM_APPLI = "app-hub";
const MODE_DEMO = new URLSearchParams(location.search).has("demo");

// ---------- 1. Outils ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ic = (nom, cls = "ic") => `<svg class="${cls}"><use href="#i-${nom}"/></svg>`;
const isoOk = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
const aujIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// Jour = numéro depuis 1970 (UTC) : une différence = un écart en jours, sans souci d'heure d'été
const numero = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
const isoDe = n => new Date(n * 864e5).toISOString().slice(0, 10);
const dansJours = iso => numero(iso) - numero(aujIso());
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const quand = n => n === 0 ? "aujourd'hui" : n === 1 ? "demain" : dateCourte(isoDe(numero(aujIso()) + n));
const dateCourte = iso => `${+iso.slice(8, 10)} ${MOIS[+iso.slice(5, 7) - 1]}`;

let reglages = { theme: "auto", animations: "completes" };
try { reglages = { ...reglages, ...(JSON.parse(localStorage.getItem("hub-reglages")) || {}) }; } catch (e) {}
function changerReglage(cle, val) {
  reglages[cle] = val;
  try { localStorage.setItem("hub-reglages", JSON.stringify(reglages)); } catch (e) {}
}

// ---------- 2. Catalogue ----------
// Nouvelle appli : l'ajouter ici + dans FAMILLES_DEF. id = dossier Firestore ;
// dossier = adresse en ligne si différente ; champ = où sont ses notes (défaut « idees ») ;
// creer : ses notes peuvent être écrites même si son document n'existe pas encore (les autres
// créent leurs données de départ seulement quand il est absent : ne pas le créer à leur place).
const APPLIS = [
  { id: "app-clean-to-go", nom: "Clean to go", but: "Suivi du ménage par pièce", etat: "Terminée", mot: ["tâche à faire", "tâches à faire"] },
  { id: "app-quoi-faire", nom: "Quoi faire", but: "Sorties, événements, adresses", etat: "Terminée", mot: ["sortie bientôt finie", "sorties bientôt finies"], champ: "ameliorations", creer: true },
  { id: "app-caddie", nom: "Caddie", but: "Bons, bons plans, wishlist, abonnements", etat: "En cours", mot: ["bon qui expire", "bons qui expirent"], creer: true },
  { id: "app-rabbit-hole", nom: "Rabbit-hole", but: "Sujets de curiosité à trier", etat: "En cours", mot: ["info à trier", "infos à trier"], dossier: "app-rabbithole" },
  { id: "app-foodix", nom: "Foodix", but: "Recettes, menus, liste de courses", etat: "Terminée" },
  { id: "app-mediatheque", nom: "Médiathèque", but: "Jeux, films, séries, livres", etat: "En cours" },
  { id: "app-lpt", nom: "LPT", but: "Trucs et astuces", etat: "En cours" },
  { id: "app-inventaire", nom: "Inventaire", but: "Où sont rangés mes objets", etat: "En cours" },
  { id: "app-stuff-to-go", nom: "Stuff to go", but: "Affaires à prendre", etat: "En pause" },
  { id: "app-renfo", nom: "Renfo", but: "3 exercices par jour", etat: "En cours", local: "renfo-donnees" },
  { id: "app-rewind", nom: "Rewind", but: "Ce que j'ai fait chaque jour", etat: "En cours", creer: true },
  { id: "app-mood", nom: "Mood", but: "Quoi écouter selon la situation", etat: "En cours", creer: true },
  { id: "app-knot", nom: "Nœuds", but: "Répertoire de nœuds de corde", etat: "En cours", creer: true },
  { id: "app-jp", nom: "JP", but: "Bibliothèque de jurisprudences", etat: "En cours", creer: true }
];
const appli = id => APPLIS.find(a => a.id === id);
const EN_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const adresse = a => `../${EN_LOCAL ? a.id : a.dossier || a.id}/`;
const image = (a, t) => `<img src="${adresse(a)}icones/icone.svg" width="${t}" height="${t}" alt="">`;

const FAMILLES_DEF = [
  { id: "maison", nom: "Maison", applis: ["app-foodix", "app-clean-to-go", "app-inventaire", "app-caddie"] },
  { id: "loisirs", nom: "Loisirs", applis: ["app-quoi-faire", "app-mediatheque", "app-rabbit-hole", "app-mood"] },
  { id: "quotidien", nom: "Quotidien", applis: ["app-renfo", "app-rewind", "app-lpt", "app-stuff-to-go", "app-knot"] },
  { id: "travail", nom: "Travail", applis: ["app-jp"] }
];
// Chaque appli une seule fois ; une appli oubliée (nouvelle) va dans sa famille de départ, sinon la dernière
function normFamilles(l) {
  if (!Array.isArray(l) || !l.length) l = structuredClone(FAMILLES_DEF);
  const vues = new Set();
  const f = l.map(x => ({
    id: String(x.id || nouvelId()), nom: String(x.nom || ""),
    applis: (Array.isArray(x.applis) ? x.applis : []).filter(i => appli(i) && !vues.has(i) && vues.add(i))
  }));
  APPLIS.forEach(a => { if (vues.has(a.id)) return; const d = FAMILLES_DEF.find(x => x.applis.includes(a.id)); (f.find(x => x.id === d?.id) || f[f.length - 1]).applis.push(a.id); });
  return f;
}

// ---------- 3. Compteurs ----------
// brut[id] = données telles que l'appli les range ; chaque calcul rend [{ nom, info, rouge? }], le plus pressé d'abord.
// Règles recopiées des applis (clean : plusFreq / echeance ; quoi-faire : evGenre / finEffective) : à suivre si elles changent.
const brut = {};
function finFreq(n, t) {
  const freq = Math.max(1, parseInt(t.freq, 10) || 7);
  if (t.unite !== "mois") return n + freq * (t.unite === "sem" ? 7 : 1);
  const d = new Date(n * 864e5), jour = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + freq);
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(jour, dernier));
  return Math.round(d / 864e5);
}
const CALCULS = {
  // En retard, ou à faire sous 7 j si le rythme dépasse 1 semaine. En pause : temps gelé.
  "app-clean-to-go": d => {
    const ref = numero(isoOk(d.pause) || aujIso());
    return (d.taches || []).map(t => {
      const fait = isoOk(t.fait), report = isoOk(t.report);
      const r = (report ? numero(report) : fait ? finFreq(numero(fait), t) : ref) - ref;
      const piece = (d.pieces || []).find(p => p.id === t.piece);
      return { r, jamais: !fait && !report, long: finFreq(0, t) > 7, nom: String(t.nom || "") + (piece ? ` (${piece.nom})` : "") };
    }).filter(x => x.r < 0 || (x.long && x.r <= 7)).sort((a, b) => a.r - b.r)
      .map(x => ({ nom: x.nom, rouge: x.r < 0, info: x.r < 0 ? `retard ${-x.r} j` : x.jamais ? "jamais faite" : x.r === 0 ? "aujourd'hui" : x.r === 1 ? "demain" : `dans ${x.r} j` }));
  },
  // Encore à venir, avec une vraie fin (ou un jour unique) sous 14 j. Sans fin connue (film à l'affiche…) : non compté.
  "app-quoi-faire": l => l.filter(e => !e.statut || e.statut === "À voir" || e.statut === "Réservé").map(e => {
    const debut = isoOk(e.debut), unJour = debut && !e.fin && ["Concert / Festival", "Atelier", "Visite"].includes(e.type);
    const fin = isoOk(e.fin) || (unJour ? debut : "");
    return { e, n: fin ? dansJours(fin) : -1 };
  }).filter(x => x.n >= 0 && x.n <= 14).sort((a, b) => a.n - b.n)
    .map(({ e, n }) => ({ nom: String(e.titre || "Sans titre"), info: (e.statut === "Réservé" ? "réservé, " : "") + quand(n), rouge: n <= 2 && e.statut !== "Réservé" })),
  "app-caddie": l => l.map(b => ({ b, n: isoOk(b.expire) ? dansJours(b.expire) : -1 })).filter(x => x.n >= 0 && x.n <= 14).sort((a, b) => a.n - b.n)
    .map(({ b, n }) => ({ nom: [b.magasin, b.valeur].filter(Boolean).join(", "), info: quand(n), rouge: n <= 2 })),
  "app-rabbit-hole": l => [...l].sort((a, b) => (a.cree || 0) - (b.cree || 0)).map(x => ({ nom: String(x.titre || x.lien || "Sans titre"), info: "" }))
};
const illisibles = new Set();   // lecture refusée ou données inattendues : l'appli l'affiche, le reste continue
function aTraiter(a) {
  if (!CALCULS[a.id] || !brut[a.id]) return [];
  try { return CALCULS[a.id](brut[a.id]); }
  catch (e) { console.error(a.id, e); illisibles.add(a.id); return []; }
}
const urgentes = () => APPLIS.map(a => ({ a, l: aTraiter(a) })).filter(x => x.l.length);

// ---------- 4. Données et synchro ----------
// users/{uid}/app-hub/donnees : { familles, idees }. Absent = familles de départ (rien n'est écrit avant un vrai changement).
let familles = normFamilles();
let idees = "";
let recu = false;            // familles reçues au moins une fois : avant, ne pas écrire (écraserait les vraies)
let db = null, auth = null, uid = null, texteCompte = "", metaSynchro = null;
let arrets = [];
const refDonnees = id => doc(db, "users", uid, id, "donnees");
const erreurEcriture = e => { console.error(e); toast("Échec de l'enregistrement"); };

function sauverHub(champs) {
  if (MODE_DEMO) return sauverDemo();
  setDoc(refDonnees(NOM_APPLI), champs, { merge: true }).catch(erreurEcriture);
}

function ecouter() {
  const lire = (ref, id, fn) => arrets.push(onSnapshot(ref, snap => { illisibles.delete(id); fn(snap); planifier(); },
    e => { console.error(id, e); illisibles.add(id); planifier(); }));
  arrets.push(onSnapshot(refDonnees(NOM_APPLI), { includeMetadataChanges: true }, snap => {
    majSynchro(snap.metadata);
    if (!snap.exists() && snap.metadata.fromCache) { if (!recu) GardeFiche.horsLigne(!navigator.onLine); return; }
    recu = true;
    GardeFiche.horsLigne(false);
    const d = snap.exists() ? snap.data() : {};
    familles = normFamilles(d.familles);
    idees = String(d.idees || "");
    NotesIdees.maj(idees);
    if (!glisse && !$("liste-familles").contains(document.activeElement)) dessinerFamilles();
    planifier();
  }, erreurEcriture));
  APPLIS.filter(a => !a.local).forEach(a => lire(refDonnees(a.id), a.id, snap => {
    const d = snap.exists() ? snap.data() : null;
    recevoirNote(a, d ? String(d[a.champ || "idees"] || "") : a.creer && !snap.metadata.fromCache ? "" : null);
    if (a.id === "app-clean-to-go") brut[a.id] = d;
  }));
  const liste = id => snap => { brut[id] = snap.docs.map(x => x.data()); };
  lire(collection(refDonnees("app-quoi-faire"), "evts"), "app-quoi-faire", liste("app-quoi-faire"));
  lire(collection(refDonnees("app-caddie"), "bons"), "app-caddie", liste("app-caddie"));
  lire(query(collection(refDonnees("app-rabbit-hole"), "elements"), where("etat", "==", "boite")), "app-rabbit-hole", liste("app-rabbit-hole"));
}

function demarrerFirebase() {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
  onAuthStateChanged(auth, user => {
    arrets.forEach(f => f()); arrets = [];
    uid = user ? user.uid : null;
    $("ecran-connexion").hidden = !!user; $("appli").hidden = !user;
    if (!user) return;
    texteCompte = `Connecté : ${user.displayName || user.email}`;
    ecouter();
    lireNotesLocales();
    dessiner();
  });
}

async function seConnecter() {
  const fournisseur = new GoogleAuthProvider();
  $("connexion-erreur").hidden = true;
  try { await signInWithPopup(auth, fournisseur); }
  catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") signInWithRedirect(auth, fournisseur);
    else if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") {
      $("connexion-erreur").textContent = "Connexion impossible : " + err.message;
      $("connexion-erreur").hidden = false;
    }
  }
}

function majSynchro(meta) {
  if (meta !== undefined) metaSynchro = meta;
  let classe = "", texte = "Synchronisé";
  if (MODE_DEMO) { classe = "off"; texte = "Mode démo"; }
  else if (!navigator.onLine) { classe = "off"; texte = "Hors ligne"; }
  else if (metaSynchro && metaSynchro.hasPendingWrites) { classe = "attente"; texte = "En attente d'envoi"; }
  $("synchro").className = "synchro " + classe;
  $("synchro").lastElementChild.textContent = texte;
}
addEventListener("online", () => majSynchro());
addEventListener("offline", () => majSynchro());

// Mode démo : données au même format que les vraies applis, rien n'est lu ni écrit ailleurs
function sauverDemo() {
  try { localStorage.setItem("hub-demo", JSON.stringify({ familles, idees, notes })); } catch (e) {}
}
function demarrerDemo() {
  const j = n => isoDe(numero(aujIso()) + n);
  brut["app-clean-to-go"] = {
    pieces: [{ id: "sdb", nom: "Salle de bain" }, { id: "cui", nom: "Cuisine" }],
    taches: [
      { nom: "Nettoyer la douche", piece: "sdb", freq: 1, unite: "sem", fait: j(-9) },
      { nom: "Passer l'aspirateur", freq: 3, unite: "j", fait: j(-4) },
      { nom: "Filtre de la hotte", piece: "cui", freq: 3, unite: "mois", fait: j(-200), report: j(4) },
      { nom: "Vider le compost", piece: "cui", freq: 2, unite: "j", fait: j(0) }
    ]
  };
  brut["app-quoi-faire"] = [
    { titre: "Marché de Noël", type: "Autre", debut: j(-20), fin: j(2), statut: "À voir" },
    { titre: "Concert au Trianon", type: "Concert / Festival", debut: j(6), statut: "Réservé" },
    { titre: "Expo photo au Jeu de Paume", type: "Expo", debut: j(-40), fin: j(13), statut: "À voir" },
    { titre: "Expo déjà vue", type: "Expo", fin: j(3), statut: "Fait" },
    { titre: "Expo dans longtemps", type: "Expo", fin: j(60), statut: "À voir" }
  ];
  brut["app-caddie"] = [{ magasin: "Decathlon", valeur: "10 €", expire: j(3) }, { magasin: "Picard", valeur: "-30 %", expire: j(12) }, { magasin: "Fnac", valeur: "5 €", expire: j(38) }];
  brut["app-rabbit-hole"] = ["Phares automatiques", "Origine du tarot", "Pourquoi les flamants sont roses", "Langue des oiseaux"].map((titre, i) => ({ titre, cree: i }));
  if (new URLSearchParams(location.search).get("demo") === "vide") Object.keys(CALCULS).forEach(id => { brut[id] = []; });   // ?demo=vide : rien à traiter
  let d = null;
  try { d = JSON.parse(localStorage.getItem("hub-demo")); } catch (e) {}
  APPLIS.forEach(a => { notes[a.id] = d?.notes?.[a.id] ?? { "app-clean-to-go": "Rappel pour les filtres de la hotte", "app-foodix": "Trier les courses par rayon" }[a.id] ?? ""; });
  if (d) { familles = normFamilles(d.familles); idees = d.idees || ""; }
  recu = true;
  $("appli").hidden = false;
  texteCompte = "Mode démo : données gardées sur cet appareil.";
  majSynchro(null);
  dessiner();
}

// ---------- 5. Notes des applis ----------
const notes = {};            // id → texte ; null / absent = pas accessible
let attenteNote = null;      // { id, texte, minuteur } : tapé, pas encore enregistré

// Renfo n'a pas de Firebase : même adresse github.io = même localStorage, donc lisible sur le même appareil
function lireNotesLocales() {
  if (MODE_DEMO) return;
  APPLIS.filter(a => a.local).forEach(a => {
    if (attenteNote?.id === a.id) return;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(a.local)); } catch (e) {}
    notes[a.id] = d ? String(d.idees || "") : null;
  });
}
function recevoirNote(a, texte) {
  if (attenteNote?.id === a.id) return;   // je suis en train de l'écrire
  notes[a.id] = texte;
  const z = $("note");
  if (z && z.dataset.note === a.id && document.activeElement !== z) { z.value = texte ?? ""; z.disabled = texte == null; }
}
function envoyerNote() {
  if (!attenteNote) return;
  const { id, texte, minuteur } = attenteNote, a = appli(id);
  clearTimeout(minuteur);
  attenteNote = null;
  if (notes[id] === texte) return;
  notes[id] = texte;
  if (MODE_DEMO) return sauverDemo();
  if (a.local) {
    try {
      const d = JSON.parse(localStorage.getItem(a.local));   // relu juste avant : ne touche que « idees »
      if (d) { d.idees = texte; localStorage.setItem(a.local, JSON.stringify(d)); }
    } catch (e) { erreurEcriture(e); }
    return;
  }
  const champ = { [a.champ || "idees"]: texte };
  (a.creer ? setDoc(refDonnees(id), champ, { merge: true }) : updateDoc(refDonnees(id), champ)).catch(erreurEcriture);
}
document.addEventListener("input", e => {
  const id = e.target.dataset.note;
  if (!id) return;
  if (attenteNote && attenteNote.id !== id) envoyerNote();
  clearTimeout(attenteNote?.minuteur);
  attenteNote = { id, texte: e.target.value, minuteur: setTimeout(envoyerNote, 700) };
});
document.addEventListener("focusout", e => { if (e.target.dataset?.note) envoyerNote(); });

// ---------- 6. Écrans ----------
const grand = matchMedia("(min-width: 900px)");
let choisie = null;          // PC : appli affichée à droite (null = accueil)
let prevu = 0;
function planifier() { if (!prevu) prevu = requestAnimationFrame(() => { prevu = 0; dessiner(); }); }   // 14 réponses d'affilée au démarrage = 1 dessin

const htmlListe = (l, max = Infinity) => `<ul class="liste">${l.slice(0, max).map(x => `<li><span>${esc(x.nom)}</span>${x.info ? `<span class="${x.rouge ? "rouge" : ""}">${esc(x.info)}</span>` : ""}</li>`).join("")}${l.length > max ? `<li><span class="dim">et ${l.length - max} de plus</span></li>` : ""}</ul>`;
const compte = (a, n) => `${n} ${a.mot[n > 1 ? 1 : 0]}`;
const badge = l => l.length ? `<span class="nb">${l.length}</span>` : "";

function dessiner() {
  if ($("appli").hidden) return;
  if (grand.matches) dessinerPC(); else dessinerTel();
}
function htmlFamilles(taille) {
  const nbs = familles.filter(f => f.applis.length);
  const classe = i => {   // 3 + 1 (ou 1 + 3) à la suite : une seule rangée
    const n = nbs[i].applis.length, s = nbs[i + 1]?.applis.length, p = nbs[i - 1]?.applis.length;
    return n === 3 && s === 1 || n === 1 && p === 3 ? "l" + n : "";
  };
  return `<div class="familles">${nbs.map((f, i) => `<section class="famille ${classe(i)}"><h2>${esc(f.nom) || "Sans nom"}</h2><div>${f.applis.map(id => {
      const a = appli(id);
      return `<button class="app" type="button" data-appli="${id}">${image(a, taille)}<span>${a.nom}</span></button>`;
    }).join("")}</div></section>`).join("")}</div>`;
}
function dessinerTel() {
  const u = urgentes();
  $("contenu").innerHTML = (u.length ? `<div class="urgent">${u.map(({ a, l }) => `<button class="li" type="button" data-appli="${a.id}">${image(a, 32)}<span><b>${a.nom}</b><small class="duo"><i>${esc(l[0].nom)}</i>${l[0].info ? `<i>&nbsp;· ${esc(l[0].info)}</i>` : ""}</small></span><span class="gros">${l.length}</span></button>`).join("")}</div>` : "") + htmlFamilles(52);
}
function dessinerPC() {
  const y = $("volet").scrollTop;
  $("volet").innerHTML = `<h1>Hub</h1>
    <button class="li" type="button" data-accueil aria-current="${!choisie}">${ic("accueil")}<span><b>Accueil</b></span></button>
    ${familles.filter(f => f.applis.length).map(f => `<h2>${esc(f.nom) || "Sans nom"}</h2>${f.applis.map(id => {
      const a = appli(id);
      return `<button class="li" type="button" data-appli="${id}" aria-current="${choisie === id}">${image(a, 26)}<span><b>${a.nom}</b></span>${badge(aTraiter(a))}</button>`;
    }).join("")}`).join("")}
    <div class="bas"><button class="li" type="button" data-ouvrir="notes">${ic("notes")}<span><b>Notes</b></span></button>
    <button class="li" type="button" data-ouvrir="reglages">${ic("reglages")}<span><b>Réglages</b></span></button></div>`;
  $("volet").scrollTop = y;
  if (choisie) return montrerFiche($("contenu"), choisie, 76);
  const u = urgentes();
  $("contenu").innerHTML = (u.length ? `<h1>À traiter</h1>` + `<div class="cartes">${u.map(({ a, l }) =>
    `<button class="carte" type="button" data-appli="${a.id}"><div>${image(a, 40)}<h2>${a.nom}</h2>${badge(l)}</div>${htmlListe(l, l.length > 4 ? 3 : 4)}</button>`).join("")}</div>` : "") + htmlFamilles(56);
}
grand.addEventListener("change", () => { envoyerNote(); choisie = null; if (couchePop) fermerCouche(couchePop); $("contenu").innerHTML = ""; dessiner(); });

// ---------- 7. Fiche et journal ----------
function htmlFiche(a, taille, croix) {
  const texte = attenteNote?.id === a.id ? attenteNote.texte : notes[a.id];
  return `<div class="fiche" data-fiche="${a.id}"><div class="fiche-tete">${image(a, taille)}<div><h2>${a.nom}</h2><span class="dim">${a.but}</span></div>
    ${croix ? `<button class="bi" type="button" data-fermer aria-label="Fermer">${ic("fermer")}</button>` : ""}</div>
    <a class="ouvrir" href="${adresse(a)}" target="_blank" rel="noopener">${ic("ouvrir")}Ouvrir</a>
    <div data-zone="traiter">${htmlTraiter(a)}</div>
    <h3>Notes<button class="bi" type="button" data-copier="${a.id}" aria-label="Copier les notes">${ic("copier")}</button></h3>
    <textarea class="note" id="note" data-note="${a.id}" aria-label="Notes de ${a.nom}" ${texte == null ? "disabled" : ""}
      placeholder="${texte != null ? "Idées d'amélioration…" : a.local ? "Notes gardées sur le téléphone" : "Notes pas encore disponibles"}">${esc(texte ?? "")}</textarea>
    <div class="journal" data-zone="journal">${htmlJournal(a)}</div></div>`;
}
function htmlTraiter(a) {
  if (illisibles.has(a.id)) return `<h3 class="rouge">Données illisibles pour le moment</h3>`;
  const l = aTraiter(a);
  return l.length ? `<h3>${compte(a, l.length)}</h3>${htmlListe(l)}` : "";
}
// Fiche déjà à l'écran : on ne refait que « à traiter » (sinon la note en cours de frappe et le défilement sautent)
function montrerFiche(boite, id, taille, croix) {
  const a = appli(id), f = boite.querySelector(".fiche");
  if (f && f.dataset.fiche === id) { f.querySelector('[data-zone="traiter"]').innerHTML = htmlTraiter(a); return; }
  envoyerNote();
  boite.innerHTML = htmlFiche(a, taille, croix);
  boite.scrollTop = 0;
  chargerJournal(a);
}

const journaux = {};         // id → { versions: [{ titre, lignes }], tout } ou "erreur"
function lireJournal(md) {
  const versions = [];
  md.split(/\r?\n/).forEach(l => {
    const t = l.match(/^##\s+(.*)/), p = l.match(/^\s*[-*]\s+(.*)/);
    if (t) versions.push({ titre: t[1].replace(/^v(?=\d)/, ""), lignes: [] });
    else if (versions.length && l.trim() && !/^#/.test(l)) versions[versions.length - 1].lignes.push((p ? p[1] : l.trim()).replace(/\*\*|`/g, ""));
  });
  return versions;
}
async function chargerJournal(a) {
  try {
    const r = await fetch(adresse(a) + "CHANGELOG.md", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    journaux[a.id] = { versions: lireJournal(await r.text()), tout: false };
  } catch (e) { if (!journaux[a.id]) journaux[a.id] = "erreur"; }
  majJournal(a);
}
function majJournal(a) {
  document.querySelectorAll(`[data-fiche="${a.id}"] [data-zone="journal"]`).forEach(z => { z.innerHTML = htmlJournal(a); });
}
function htmlJournal(a) {
  const j = journaux[a.id], etat = `<span class="dim">${a.etat}</span>`;
  if (!j) return `<h3>Version…${etat}</h3>`;
  if (j === "erreur" || !j.versions.length) return `<h3>Version${etat}</h3><p>Journal indisponible hors ligne.</p>`;
  const ul = v => `<ul>${v.lignes.map(l => `<li>${esc(l)}</li>`).join("")}</ul>`;
  const [v, ...avant] = j.versions;
  return `<h3>Version ${esc(v.titre)}${etat}</h3>${ul(v)}` + (!avant.length ? "" : j.tout
    ? avant.map(x => `<h4>${esc(x.titre)}</h4>${ul(x)}`).join("")
    : `<button class="lien" type="button" data-journal="${a.id}">Versions précédentes</button>`);
}

// ---------- 8. Fenêtres ----------
// Une couche = { fermer, jeton }. Retour Android et croix passent par le même chemin.
const couches = [];
let couchePop = null, rechargerApres = false;
function ouvrirCouche(fermer) {
  const c = { fermer };
  c.jeton = GardeFiche.ouvrir(() => { retirer(c); return true; });
  couches.push(c);
  return c;
}
function retirer(c) {
  const i = couches.indexOf(c);
  if (i < 0) return;
  couches.splice(i, 1);
  c.fermer();
  if (!couches.length && rechargerApres) location.reload();
}
function fermerCouche(c = couches[couches.length - 1]) { if (c) { GardeFiche.fermer(c.jeton); retirer(c); } }

function ouvrirPop() {
  if (couchePop) return;
  $("voile").hidden = false;
  couchePop = ouvrirCouche(() => { envoyerNote(); couchePop = null; $("voile").hidden = true; $("pop").innerHTML = ""; });
}
function ouvrirAppli(id) {
  if (grand.matches) {
    if (couchePop) fermerCouche(couchePop);
    envoyerNote();
    choisie = id; dessiner();
    document.querySelector(".page").scrollTop = 0;
    return;
  }
  ouvrirPop();
  montrerFiche($("pop"), id, 52, true);
}
function ouvrirNotes() {
  envoyerNote();
  lireNotesLocales();
  ouvrirPop();
  // Avec une note d'abord ; le reste ensuite, pour pouvoir en écrire une
  const l = [...APPLIS].sort((a, b) => !!notes[b.id] - !!notes[a.id]);
  $("pop").innerHTML = `<div class="fiche-tete"><div><h2>Notes</h2></div><button class="bi" type="button" data-fermer aria-label="Fermer">${ic("fermer")}</button></div>
    ${l.map(a => `<button class="li" type="button" data-appli="${a.id}" data-vers-note>${image(a, 32)}<span><b>${a.nom}</b>${notes[a.id] ? `<small>${esc(notes[a.id].trim().split("\n")[0])}</small>` : ""}</span></button>`).join("")}`;
  $("pop").scrollTop = 0;
}
function ouvrirEcran(id) {
  $(id).hidden = false;
  $(id).scrollTop = 0;
  ouvrirCouche(() => { $(id).hidden = true; if (id === "ecran-familles") dessiner(); });
}

let minToast = null;
function toast(texte, bouton, fn) {
  $("toast-texte").textContent = texte;
  $("toast-btn").hidden = !bouton;
  $("toast-btn").textContent = bouton || "";
  $("toast-btn").onclick = () => { $("toast").hidden = true; fn(); };
  $("toast").hidden = false;
  clearTimeout(minToast);
  minToast = setTimeout(() => { $("toast").hidden = true; }, bouton ? 6000 : 2600);
}

// ---------- 9. Réglages, familles ----------
ReglagesCommuns.init({
  appli: NOM_APPLI, nom: "Hub", version: VERSION,
  classes: { titre: "groupe-titre", groupe: "groupe", ligne: "rangee", valeur: "valeur", segments: "seg",
    boutons: "rangee", bouton: "btn", tete: "plein-tete", teteTitre: "", retour: "bi", corps: "plein-corps", panneau: "" },
  icone: nom => nom === "chevron" ? ic("chevron") : "",
  theme: { lire: () => reglages.theme, changer: v => { changerReglage("theme", v); window.appliquerTheme(v); } },
  nomNotes: "Notes du Hub",
  notes: () => NotesIdees.ouvrir(idees, t => { if (!peutEcrire()) return; idees = t; sauverHub({ idees }); }),
  compte: { info: () => texteCompte, synchro: $("bloc-synchro"), deconnecter: MODE_DEMO ? null : () => { fermerCouche(); signOut(auth); } },
  reinit: { cles: ["hub-reglages"] },
  apres: () => majSynchro()
});
function dessinerReglages() {
  ReglagesCommuns.dessiner($("reglages-communs"), {
    avant: [{ titre: "Hub", lignes: [{ nom: "Familles", valeur: () => String(familles.length), ouvrir: () => { dessinerFamilles(); ouvrirEcran("ecran-familles"); } }] }],
    affichage: [{ nom: "Animations", choix: [["completes", "Complètes"], ["simples", "Simples"]], lire: () => reglages.animations,
      changer: v => { changerReglage("animations", v); document.documentElement.classList.toggle("anim-simples", v === "simples"); } }]
  });
}
function peutEcrire() {
  if (recu) return true;
  toast("Hors ligne : attends le réseau pour modifier");
  return false;
}
function sauverFamilles() { sauverHub({ familles }); dessinerFamilles(); dessiner(); }

function dessinerFamilles() {
  $("liste-familles").innerHTML = familles.map((f, i) => `<div class="fam-tete" data-famille="${f.id}">
      <input value="${esc(f.nom)}" data-nom="${f.id}" maxlength="30" aria-label="Nom de la famille" placeholder="Nom de la famille">
      ${i ? `<button class="bi" type="button" data-monter="${f.id}" aria-label="Monter ${esc(f.nom)}">${ic("monter")}</button>` : ""}
      ${familles.length > 1 ? `<button class="bi" type="button" data-retirer="${f.id}" aria-label="Retirer ${esc(f.nom)}">${ic("corbeille")}</button>` : ""}
    </div>${f.applis.map(id => { const a = appli(id); return `<div class="fam-app" data-id="${id}">${image(a, 34)}<span>${a.nom}</span><div class="poignee" aria-hidden="true">${ic("poignee")}</div></div>`; }).join("")}`).join("");
}
$("liste-familles").addEventListener("change", e => {
  const f = familles.find(x => x.id === e.target.dataset.nom);
  if (!f) return;
  if (!peutEcrire()) { e.target.value = f.nom; return; }
  f.nom = e.target.value.trim();
  sauverHub({ familles }); dessiner();   // pas de redessin de l'écran : le champ suivant garde le clavier
});

// Glisser une appli : l'ordre à l'écran devient l'ordre enregistré ; sa famille = le titre juste au-dessus
let glisse = false;
$("liste-familles").addEventListener("pointerdown", e => {
  const boite = $("liste-familles"), ecran = $("ecran-familles");
  const ligne = e.target.closest(".poignee")?.closest(".fam-app");
  if (!ligne || glisse || e.button || !peutEcrire()) return;
  e.preventDefault();
  document.activeElement?.blur();
  glisse = true;
  const doigt = e.pointerId, prisA = e.clientY - ligne.getBoundingClientRect().top;
  const anime = reglages.animations !== "simples" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let decalage = 0, y = e.clientY, boucle = 0;
  ligne.classList.add("glisse");
  const suivre = () => {
    decalage = y - prisA - (ligne.getBoundingClientRect().top - decalage);
    ligne.style.transform = `translateY(${decalage}px)`;
  };
  const placer = () => {
    suivre();
    const milieu = y - prisA + ligne.offsetHeight / 2;
    const autres = [...boite.children].filter(x => x !== ligne);
    // après la dernière rangée dont le milieu est au-dessus ; jamais avant le 1er titre
    let cible = autres[0];
    for (const x of autres) { const r = x.getBoundingClientRect(); if (r.top + r.height / 2 < milieu) cible = x; }
    if (ligne.previousElementSibling === cible) return;
    const avant = new Map(autres.map(x => [x, x.offsetTop]));
    cible.after(ligne);
    if (anime) for (const [x, haut] of avant) {
      const ecart = haut - x.offsetTop;
      if (ecart) x.animate([{ transform: `translateY(${ecart}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" });
    }
    suivre();
  };
  const defiler = () => {   // près d'un bord : l'écran avance tout seul
    const v = y < 90 ? -9 : y > innerHeight - 70 ? 9 : 0;
    if (v) { ecran.scrollTop += v; placer(); }
    boucle = requestAnimationFrame(defiler);
  };
  const bouger = ev => { if (ev.pointerId === doigt) { ev.preventDefault(); y = ev.clientY; placer(); } };
  const lacher = ev => {
    if (ev.pointerId !== doigt) return;
    cancelAnimationFrame(boucle);
    document.removeEventListener("pointermove", bouger);
    document.removeEventListener("pointerup", lacher);
    document.removeEventListener("pointercancel", lacher);
    ligne.style.transition = anime ? "transform .15s ease-out" : "";
    ligne.style.transform = "translateY(0)";
    setTimeout(() => {
      glisse = false;
      const parId = new Map(familles.map(f => [f.id, { ...f, applis: [] }]));
      let f = null;
      for (const x of boite.children) {
        if (x.dataset.famille) f = parId.get(x.dataset.famille);
        else if (f) f.applis.push(x.dataset.id);
      }
      familles = normFamilles([...parId.values()]);
      sauverFamilles();
    }, anime ? 160 : 0);
  };
  document.addEventListener("pointermove", bouger, { passive: false });
  document.addEventListener("pointerup", lacher);
  document.addEventListener("pointercancel", lacher);
  boucle = requestAnimationFrame(defiler);
});

function retirerFamille(id) {
  const avant = structuredClone(familles), i = familles.findIndex(f => f.id === id), [f] = familles.splice(i, 1);
  familles[Math.max(0, i - 1)].applis.push(...f.applis);   // ses applis rejoignent la famille voisine
  sauverFamilles();
  toast("Famille retirée", "Annuler", () => { familles = avant; sauverFamilles(); });
}

// ---------- 10. Clics et démarrage ----------
document.addEventListener("click", e => {
  if (e.target === $("voile")) return fermerCouche(couchePop);
  const c = e.target.closest("button");
  if (!c) return;
  const d = c.dataset;
  if (d.appli) {
    ouvrirAppli(d.appli);
    if ("versNote" in d) $("note")?.focus();
    return;
  }
  if ("accueil" in d) { envoyerNote(); choisie = null; return dessiner(); }
  if ("fermer" in d) return fermerCouche();
  if (d.ouvrir === "notes") return ouvrirNotes();
  if (d.ouvrir === "reglages") { dessinerReglages(); return ouvrirEcran("ecran-reglages"); }
  if (d.journal) { journaux[d.journal].tout = true; return majJournal(appli(d.journal)); }
  if (d.copier) {
    const texte = $("note").value;
    if (texte) navigator.clipboard.writeText(texte).then(() => toast("Notes copiées"), () => toast("Copie impossible"));
    return;
  }
  if (c.id === "btn-connexion") return seConnecter();
  if (c.id === "btn-famille" || d.monter || d.retirer) {
    if (!peutEcrire()) return;
    if (d.retirer) return retirerFamille(d.retirer);
    if (d.monter) {
      const i = familles.findIndex(f => f.id === d.monter);
      familles.splice(i - 1, 0, ...familles.splice(i, 1));
      return sauverFamilles();
    }
    familles.push({ id: nouvelId(), nom: "", applis: [] });
    sauverFamilles();
    $("liste-familles").querySelector(`[data-nom="${familles[familles.length - 1].id}"]`).focus();
  }
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && couches.length) { e.preventDefault(); fermerCouche(); } });

// Clavier ouvert : le voile suit la partie visible, la fiche garde sa taille
function majVue() {
  const r = document.documentElement.style, v = window.visualViewport;
  if (v) { r.setProperty("--vv-haut", v.offsetTop + "px"); r.setProperty("--vv-h", v.height + "px"); }
  r.setProperty("--h-ecran", innerHeight + "px");
}
window.visualViewport?.addEventListener("resize", majVue);
window.visualViewport?.addEventListener("scroll", majVue);
addEventListener("resize", majVue);
majVue();

// Retour sur l'appli : le jour a pu changer, et Renfo a pu écrire ses notes
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return envoyerNote();
  lireNotesLocales(); dessiner();
});
addEventListener("pagehide", envoyerNote);

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  const avaitUneVersion = !!navigator.serviceWorker.controller;
  let dejaRecharge = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!avaitUneVersion || dejaRecharge) return;
    dejaRecharge = true;
    envoyerNote();
    if (GardeFiche.ouverte() || document.activeElement?.dataset?.note) rechargerApres = true; else location.reload();
  });
}

// Rechargé avec une fiche ouverte : son repère reste dans l'historique et la touche retour ne fermerait plus rien
if (history.state?.gf) history.replaceState(null, "");

if (MODE_DEMO) demarrerDemo(); else demarrerFirebase();
