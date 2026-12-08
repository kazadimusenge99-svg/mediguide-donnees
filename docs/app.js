/* MédiGuide – version web (Windows, Mac, tablette) installable et utilisable hors connexion.
   Données : les mêmes fichiers que l'application Android (dépôt mediguide-donnees). */
"use strict";

const BASE_DONNEES = "https://raw.githubusercontent.com/kazadimusenge99-svg/mediguide-donnees/main/";
const $ = (s) => document.querySelector(s);
const contenu = $("#contenu");
let D = null;          // meds.json
let ACT = null;        // actualites.json
let CAS = null;        // cas_cliniques.json
let IDX = null;        // index de recherche

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fmt = (x) => {
  if (x == null || isNaN(x)) return "";
  const a = Math.abs(x);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  return Number(x.toFixed(d)).toLocaleString("fr-FR", { maximumFractionDigits: d });
};
const nombre = (s) => { const v = parseFloat(String(s ?? "").replace(",", ".").trim()); return isNaN(v) ? null : v; };
const sto = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};
const COUL = { ok: "var(--ok)", attention: "var(--attention)", danger: "var(--danger)" };
const PICTO = { thermometre: "🌡️", poumons: "🫁", coeur: "❤️", cerveau: "🧠", psy: "🧠", estomac: "🫃", goutte: "💧", bebe: "👶",
  grossesse: "🤰", oeil: "👁️", os: "🦴", rein: "🫘", moustique: "🦟", virus: "🦠", bacterie: "🦠", alerte: "⚠️", globe: "🌍",
  glucometre: "🩸", ruban: "🎗️", pomme: "🍎", seringue: "💉", comprime: "💊", balance: "⚖️", sirene: "🚨", pansement: "🩹",
  ver: "🪱", eclair: "⚡", cellule: "🔬", patient: "🧑", peau: "🖐️", oreille: "👂", douleur: "🤕", masque: "😷", savon: "🧼",
  bouclier: "🛡️", stethoscope: "🩺", trousse: "🧰", sang: "🩸", toux: "😮‍💨" };
const picto = (n) => PICTO[n] || "🩺";
const enceinte = () => sto.get("sexe", "") === "F" && sto.get("enceinte", false) === true;
const resumePatient = () => {
  const p = poids(), a = nombre(sto.get("age-ans", "")), mo = nombre(sto.get("age-mois", ""));
  const t = a == null && mo == null ? null : (a || 0) * 12 + (mo || 0);
  return [p ? fmt(p) + " kg" : "", t == null ? "" : t < 24 ? t + " mois" : Math.floor(t / 12) + " ans", sto.get("sexe", ""), enceinte() ? "enceinte" : ""].filter(Boolean).join(" · ");
};
const poids = () => { const p = nombre(sto.get("poids", "")); return p && p > 0 && p < 300 ? p : null; };

// ---------------------------------------------------------------------------
// Chargement des données (réseau d'abord, puis cache du navigateur)
// ---------------------------------------------------------------------------
async function charger(nom) {
  try {
    const r = await fetch(BASE_DONNEES + nom, { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    sto.set("maj-" + nom, new Date().toISOString());
    return j;
  } catch (e) {
    const c = await caches.match(BASE_DONNEES + nom).catch(() => null);
    if (c) return c.json();
    throw e;
  }
}

async function demarrer() {
  try {
    [D, ACT, CAS] = await Promise.all([charger("meds.json"), charger("actualites.json").catch(() => null), charger("cas_cliniques.json").catch(() => null)]);
  } catch (e) {
    contenu.innerHTML = `<div class="fiche"><h1>Données indisponibles</h1><p>Connectez l'ordinateur à Internet pour le premier chargement de MédiGuide. Ensuite, l'application fonctionne hors connexion.</p></div>`;
    return;
  }
  if (!ACT) ACT = { dateActualites: D.dateActualites, dateIsoActualites: D.dateIsoActualites, actualites: D.actualites || [] };
  if (!CAS) CAS = { casCliniques: D.casCliniques || [] };
  preparer();
  const maj = sto.get("maj-meds.json", null);
  $("#etatDonnees").innerHTML = `Données v${esc(D.version)} · ${esc(D.dateMiseAJour || "")}<br>${D.medicaments.length} médicaments · ${D.pathologies.length} pathologies` +
    (maj ? `<br>Vérifié le ${new Date(maj).toLocaleDateString("fr-FR")}` : "") + (navigator.onLine ? "" : "<br>Hors connexion");
  window.addEventListener("hashchange", router);
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cible]");
    if (b) document.getElementById(b.dataset.cible)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  new MutationObserver(outilsFiche).observe(contenu, { childList: true });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) quitterPleinEcran(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("plein-ecran")) quitterPleinEcran(); });
  appliquerZoom();
  router();
  setTimeout(prechargerImages, 4000);
}

// ---------------------------------------------------------------------------
// Index et recherche classée (portage de Classement.kt)
// ---------------------------------------------------------------------------
const MOTS_VIDES = new Set("de du des la le les l d et ou a au aux en un une avec sans chez par pour sur dans qui que est j il elle mal".split(" "));
const decouper = (t) => norm(t).split(/[^a-z0-9]+/).filter(Boolean);
function mots(q) { const t = [...new Set(decouper(q))]; const u = t.filter((m) => !MOTS_VIDES.has(m)); return u.length ? u : t; }
function racine(m) {
  for (const s of ["iques", "ique", "ites", "ite", "euses", "euse", "eux", "aux", "es", "s", "x", "e"])
    if (m.length > s.length + 3 && m.endsWith(s)) return m.slice(0, -s.length);
  return m;
}
function qualite(m, j) {
  if (j === m) return 1;
  if (m.length >= 2 && j.startsWith(m)) return m.length >= 4 ? 0.9 : 0.7;
  if (m.length >= 4) {
    const rm = racine(m);
    if (rm.length >= 4 && racine(j) === rm) return 0.85;
    let c = 0; while (c < j.length && c < m.length && j[c] === m[c]) c++;
    if (c >= 5 && c >= m.length - 2) return 0.75;
    if (j.includes(m)) return 0.5;
  }
  return 0;
}
const meilleure = (m, jetons) => { let q = 0; for (const j of jetons) { const v = qualite(m, j); if (v > q) { q = v; if (q >= 1) break; } } return q; };

function classer(elements, ms, champsDe, nomDe, bonusDe) {
  if (!ms.length) return [];
  const minimum = ms.length >= 3 ? Math.ceil(ms.length / 2) : 1;
  const phrase = ms.join(" ");
  const res = [];
  for (const e of elements) {
    const cs = champsDe(e);
    let total = 0, n = 0;
    for (const m of ms) {
      let b = 0;
      for (const [jetons, poidsChamp] of cs) { const q = meilleure(m, jetons); if (q > 0) b = Math.max(b, q * poidsChamp); }
      if (b > 0) { total += b; n++; }
    }
    if (n < minimum) continue;
    if (ms.length >= 2 && cs.slice(0, 3).some(([j]) => ms.every((m) => meilleure(m, j) > 0))) total += 3;
    total *= bonusDe ? bonusDe(e) : 1;
    const nn = decouper(nomDe(e)).join(" ");
    if (nn.startsWith(phrase)) total += 8; else if (nn.includes(phrase)) total += 4;
    total += n * 10;
    res.push({ e, s: total, n, l: nn.length });
  }
  res.sort((a, b) => b.s - a.s || a.l - b.l);
  if (!res.length) return res;
  const top = res[0].s;
  for (const r of res) r.niveau = r.n === ms.length && r.s >= top * 0.8 ? 3 : r.n === ms.length && r.s >= top * 0.55 ? 2 : 1;
  return res;
}
const LIB_NIV = { 3: "Très probable", 2: "Probable", 1: "Possible" };
const badge = (n) => `<span class="badge b${n}">${LIB_NIV[n]}</span>`;

function preparer() {
  D.classesParId = Object.fromEntries(D.classes.map((c) => [c.id, c]));
  D.catParId = Object.fromEntries((D.categoriesPathologies || []).map((c) => [c.id, c]));
  D.pathoParId = Object.fromEntries(D.pathologies.map((p) => [String(p.id), p]));
  D.medParDci = Object.fromEntries(D.medicaments.map((m) => [m.dci, m]));
  D.usage = {};
  for (const p of D.pathologies) for (const d of p.medicaments || []) D.usage[d] = (D.usage[d] || 0) + 1;
  D.medicaments.sort((a, b) => a.dci.localeCompare(b.dci, "fr"));
  D.pathologies.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const L = (a) => (a || []).join(" ");
  IDX = {
    med: (m, plusieurs) => [[decouper(m.dci), 10], [decouper(m.noms), 9], [decouper(m.motsCles), 6], [decouper(m.famille), 5], [decouper(L(m.indications)), 4]],
    patho: (p, plusieurs) => [[decouper(p.nom), plusieurs ? 7 : 10], [decouper(p.synonymes), 7], [decouper(L(p.signes)), plusieurs ? 6 : 4], [decouper(p.resume), 2.5], [decouper(L(p.diagnostic)), 1], [decouper((p.paraclinique || []).map((e) => e.examen).join(" ")), 1]],
    sympt: (s) => [[decouper(s.nom), 10], [decouper((s.orientations || []).map((o) => o.indice).join(" ")), 4], [decouper(s.resume), 3]],
  };
}
const rechMed = (ms, liste = D.medicaments) => classer(liste, ms, (m) => IDX.med(m), (m) => m.dci, (m) => 1 + 0.015 * Math.min(D.usage[m.dci] || 0, 20));
const rechPatho = (ms, liste = D.pathologies) => classer(liste, ms, (p) => IDX.patho(p, ms.length >= 2), (p) => p.nom, (p) => 1 + 0.12 * (Math.min(Math.max(p.frequence || 1, 1), 3) - 1));
const rechSympt = (ms) => classer(D.symptomes || [], ms, IDX.sympt, (s) => s.nom);

// ---------------------------------------------------------------------------
// Doses par kilo dans un texte (portage de DispensaireScreen.kt)
// ---------------------------------------------------------------------------
const RE_KG = /(\d+(?:[  ]\d{3})*(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[  ]\d{3})*(?:[.,]\d+)?))?\s*(mg|ml|g|µg|UI)\/kg(\/j|\/h)?/g;
const num = (s) => parseFloat(s.replace(/[  ]/g, "").replace(",", "."));
function texteDoses(t, p, gras = true) {
  let html = "";
  const calc = p != null && p <= 35;
  let pos = 0;
  const i = t.indexOf(" : ");
  const debut = gras && i > 0 && i <= 60 ? i : 0;
  const ajouter = (fin) => {
    if (pos < debut) { const f = Math.min(fin, debut); html += `<b>${esc(t.slice(pos, f))}</b>`; pos = f; }
    if (pos < fin) { html += esc(t.slice(pos, fin)); pos = fin; }
  };
  if (calc) {
    for (const m of t.matchAll(RE_KG)) {
      ajouter(m.index + m[0].length);
      const bas = num(m[1]), haut = m[2] ? num(m[2]) : null, u = m[3], j = m[4] || "";
      const v = haut != null ? `${fmt(bas * p)}–${fmt(haut * p)} ${u}` : `${fmt(bas * p)} ${u}`;
      html += ` <span class="calc">→ ${v}${j}</span>`;
    }
  }
  ajouter(t.length);
  return html;
}

// ---------------------------------------------------------------------------
// Routeur
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Fiche en plein écran et taille du texte (surtout pour l'ordinateur)
// ---------------------------------------------------------------------------
const ROUTES_FICHE = ["med", "patho", "sympt", "disp", "rep", "sem", "mat", "exam", "proto", "score"];
const ZOOMS = [0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
function appliquerZoom() { document.documentElement.style.setProperty("--zoom-fiche", sto.get("zoom-fiche", 1)); }
function changerZoom(sens) {
  const z = sto.get("zoom-fiche", 1), i = ZOOMS.indexOf(ZOOMS.reduce((a, b) => Math.abs(b - z) < Math.abs(a - z) ? b : a));
  sto.set("zoom-fiche", ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + sens))]);
  appliquerZoom();
}
function entrerPleinEcran() {
  document.body.classList.add("plein-ecran");
  document.documentElement.requestFullscreen?.().catch(() => { /* refusé : on garde la mise en page agrandie */ });
  majBoutonsFiche();
  window.scrollTo(0, 0);
}
function quitterPleinEcran() {
  document.body.classList.remove("plein-ecran");
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  majBoutonsFiche();
}
function majBoutonsFiche() {
  const pe = document.body.classList.contains("plein-ecran");
  document.querySelectorAll(".outils-fiche .bt-pe").forEach((b) => { b.textContent = pe ? "✕ Quitter le plein écran" : "⛶ Plein écran"; b.title = pe ? "Revenir à l'affichage normal (Échap)" : "Afficher la fiche sur tout l'écran"; });
}
function outilsFiche() {
  const route = location.hash.split("/")[1] || "";
  const fiche = ROUTES_FICHE.includes(route) ? [...contenu.querySelectorAll(".fiche")].find((f) => f.querySelector("h1")) : null;
  if (!fiche) { if (document.body.classList.contains("plein-ecran")) quitterPleinEcran(); return; }
  if (fiche.querySelector(".outils-fiche")) return;
  const barre = document.createElement("div");
  barre.className = "outils-fiche";
  barre.innerHTML = `<button class="bt-zoom" data-z="-1" title="Texte plus petit">A−</button><button class="bt-zoom grand" data-z="1" title="Texte plus grand">A+</button>
    <button class="bt-pe"></button><button class="bt-imp" title="Imprimer la fiche">🖨️</button>`;
  barre.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.z) changerZoom(+b.dataset.z);
    else if (b.classList.contains("bt-pe")) document.body.classList.contains("plein-ecran") ? quitterPleinEcran() : entrerPleinEcran();
    else if (b.classList.contains("bt-imp")) window.print();
  });
  fiche.prepend(barre);
  majBoutonsFiche();
}

function router() {
  const [, route = "accueil", a = "", b = ""] = location.hash.split("/");
  document.querySelectorAll(".menu a").forEach((x) => x.classList.toggle("actif", x.dataset.r === route ||
    (x.dataset.r === "medicaments" && route === "med") || (x.dataset.r === "pathologies" && route === "patho") ||
    (x.dataset.r === "symptomes" && route === "sympt") || (x.dataset.r === "dispensaire" && route === "disp") || (x.dataset.r === "reperes" && route === "rep") || (x.dataset.r === "semiologie" && route === "sem") || (x.dataset.r === "materiel" && route === "mat") || (x.dataset.r === "examens" && route === "exam") ||
    (x.dataset.r === "scores" && route === "score") || (x.dataset.r === "protocoles" && route === "proto")));
  $("#menu").classList.remove("ouvert");
  if (route !== "recherche") $("#champRecherche").value = "";
  const r = decodeURIComponent(a), r2 = decodeURIComponent(b);
  const vues = { accueil, recherche, sujet, medicaments, med: medicaments, pathologies, patho: pathologies, symptomes, sympt: symptomes,
    urgences: (r) => { catPatho = "urgences"; filtrePatho = ""; pathologies("pathologies"); },
    dispensaire, disp: dispensaire, reperes, rep: reperes, semiologie, sem: semiologie, materiel, mat: materiel, examens, exam: examens, croissance, partogramme, quiz, protocoles, proto: protocoles, scores, score: scores, cas, apropos, interactions, patient };
  (vues[route] || accueil)(route, r, r2);
  if (route !== "recherche") window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------
// Accueil
// ---------------------------------------------------------------------------
function carteUne(a, grande) {
  const p = D.pathoParId[String(a.pathologie)];
  if (!grande) return `<a class="mini-une" style="background:${esc(a.couleur)}" href="#/sujet">
      <div class="petit" style="color:#fff;opacity:.85;font-weight:700">${esc(a.etiquette)}</div>
      <b style="font-size:16px">${esc(a.icone || "")} ${esc(a.titre)}</b><div style="font-size:13px;margin-top:4px">${esc(a.chiffre)}</div></a>`;
  return `<div class="une" style="background:${esc(a.couleur)}">
      <div class="etq">${esc(a.etiquette)}</div><h2>${esc(a.icone || "")} ${esc(a.titre)}</h2>
      <div>${esc(a.lieu)}</div><div class="chiffre">${esc(a.chiffre)}</div><div>${esc(a.texte)}</div>
      <ul>${(a.details || []).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
      <div class="petit" style="color:#fff;opacity:.85;margin-top:10px">Source : ${esc(a.source)}${p ? ` · <a href="#/patho/${p.id}">Voir la fiche « ${esc(p.nom)} »</a>` : ""}</div></div>`;
}

function accueil() {
  const act = ACT.actualites || [];
  const rp = resumePatient();
  const urgence = [
    ["#/urgences", "🚨", "Urgences vitales", "#B71C1C"],
    ["#/dispensaire", "🧭", "Que faire devant…", "#00695C"],
    ["#/scores", "🧮", "Scores", "#4527A0"],
    ["#/interactions", "⚠️", "Interactions", "#E65100"],
    ["#/patient", "🧑", rp ? "Patient : " + rp : "Patient en cours", "#6A1B9A"],
  ];
  const urg = (D.urgencesRapides || []).map((id) => D.pathoParId[String(id)]).filter(Boolean);
  const rec = sto.get("recents", []).map((k) => k.startsWith("m:") ? D.medicaments.find((m) => String(m.id) === k.slice(2)) && ligneMed(D.medicaments.find((m) => String(m.id) === k.slice(2)))
    : k.startsWith("p:") && D.pathoParId[k.slice(2)] ? lignePatho(D.pathoParId[k.slice(2)]) : "").filter(Boolean).slice(0, 5);
  const explorer = [
    ["#/medicaments", "💊", "Médicaments", `${D.medicaments.length} fiches`],
    ["#/pathologies", "🩺", "Pathologies", `${D.pathologies.length} fiches`],
    ["#/symptomes", "🤒", "Symptômes", `${(D.symptomes || []).length} motifs`],
    ["#/examens", "🧪", "Examens paracliniques", "Quoi demander, quoi attendre"],
    ["#/semiologie", "🔎", "Sémiologie", `${(D.semiologie || []).length} chapitres`],
    ["#/croissance", "📈", "Courbes de croissance", "OMS et Fenton"],
    ["#/partogramme", "🤰", "Partogramme", "Suivi du travail (modèle RDC)"],
    ["#/quiz", "❓", "Quiz et cas cliniques", "Formation"],
  ];
  contenu.innerHTML = `
    <h1>Bienvenue</h1><p class="sous">${D.medicaments.length} médicaments · ${D.pathologies.length} pathologies · ${(D.scores || []).length} scores — tapez en haut un médicament, une maladie, un score ou un examen.</p>
    <div class="urgence">${urgence.map(([h, i, n, c]) => `<a href="${h}" style="--c:${c}"><span>${i}</span><b>${esc(n)}</b></a>`).join("")}</div>
    ${rec.length ? `<h2>🕘 Consultés récemment</h2><div class="liste">${rec.join("")}</div>` : ""}
    ${urg.length ? `<h2>🚑 Fiches d'urgence</h2><div class="liens">${urg.map((p) => `<a class="lien" href="#/patho/${p.id}">${esc(p.nom)}</a>`).join("")}</div>` : ""}
    <h2>Explorer</h2>
    <div class="grille">${explorer.map(([h, i, n, d]) => `<a class="tuile" href="${h}"><span class="ico" style="background:var(--surface2)">${i}</span><b>${n}</b><span class="petit">${d}</span></a>`).join("")}</div>
    ${act.length ? `<h2>🌍 Sujet du jour · ${esc(ACT.dateActualites)}</h2>
      <div class="grille" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">${act.slice(0, 4).map((a) => carteUne(a, false)).join("")}</div>
      <p><a href="#/sujet">Tout lire →</a></p>` : ""}`;
}

// ---------------------------------------------------------------------------
// Recherche globale
// ---------------------------------------------------------------------------
function recherche(_r, q) {
  const ms = mots(q || "");
  if (!ms.length) return accueil();
  const pa = rechPatho(ms), me = rechMed(ms), sy = rechSympt(ms).filter((r) => r.niveau >= 2 || ms.length === 1);
  const bloc = (titre, items, rendu) => items.length ? `<h2>${titre} (${items.length})</h2><div class="liste">${items.slice(0, 25).map(rendu).join("")}</div>` : "";
  const ou = outilsTrouves(q);
  contenu.innerHTML = `<h1>Résultats pour « ${esc(q)} »</h1><p class="sous">Classés du plus probable au moins probable.</p>` +
    (ou.length ? `<h2>Outils, scores et protocoles (${ou.length})</h2><div class="liste">${ou.slice(0, 8).map(([h, i, t, st]) => `<a class="ligne" href="${h}"><span class="ico" style="background:var(--surface2)">${i}</span><span class="txt"><b>${esc(t)}</b><span>${esc(st)}</span></span></a>`).join("")}</div>` : "") +
    [[pa, () => bloc("Pathologies", pa, (r) => lignePatho(r.e, null, r.niveau)), 2], [me, () => bloc("Médicaments", me, (r) => ligneMed(r.e)), 1], [sy, () => bloc("Symptômes", sy, (r) => ligneSympt(r.e)), 0]]
      .sort((a, b) => ((b[0][0]?.n || 0) - (a[0][0]?.n || 0)) || ((b[0][0]?.s || 0) - (a[0][0]?.s || 0)) || b[2] - a[2]).map((x) => x[1]()).join("") +
    examensTrouves(q) +
    (!pa.length && !me.length && !sy.length && !ou.length ? `<p>Aucun résultat. Essayez un autre mot (nom commercial, DCI, symptôme).</p>` : "");
}

const OUTILS_RECH = [
  ["#/interactions", "⚠️", "Interactions médicamenteuses", "Outil", "interactions association contre-indication grossesse"],
  ["#/patient", "🧑", "Patient en cours", "Poids, âge, sexe, grossesse, valeurs normales", "patient poids age sexe enceinte normes normales valeurs frequence"],
  ["#/croissance", "📈", "Courbes de croissance", "Outil", "croissance z-score poids taille malnutrition fenton"],
  ["#/partogramme", "🤰", "Partogramme", "Outil", "partogramme travail accouchement dilatation col ligne alerte action bcf contractions maternite"],
  ["#/protocoles", "🚨", "Protocoles d'urgence", "Outil", "protocoles urgence reanimation"],
  ["#/scores", "🧮", "Scores médicaux", "Outil", "scores echelles"],
  ["#/dispensaire", "🧭", "Que faire devant…", "Outil", "conduite pratique dispensaire"],
  ["#/examens", "🧪", "Examens paracliniques", "Outil", "examens biologie laboratoire imagerie"],
  ["#/reperes", "🩺", "Repères cliniques", "Signes vitaux, couveuse, besoins hydriques, surveillance des épidémies", "signes vitaux normaux frequence tension temperature couveuse besoins hydriques nouveau-ne surveillance epidemie notification declaration simr definition de cas seuil alerte"],
  ["#/semiologie", "🔎", "Sémiologie", "Examen clinique par appareil", "semiologie examen clinique signes syndromes inspection palpation percussion auscultation interrogatoire observation"],
  ["#/materiel", "💉", "Matériel et consommables", "Cathéters, sondes, fils, oxygène", "materiel catheter abbocath sonde fil suture aiguille seringue oxygene masque bavu"],
  ["#/quiz", "❓", "Quiz", "Formation", "quiz formation images ecg radio"],
  ["#/cas", "🎓", "Cas cliniques", "Formation", "cas cliniques"],
];
function outilsTrouves(q) {
  const ms = sansAccent(q).split(/\s+/).filter((m) => m.length >= 2);
  if (!ms.length) return [];
  const res = [];
  const test = (titre, texte) => ms.every((m) => sansAccent(titre).includes(m)) ? 2 : ms.every((m) => sansAccent(titre + " " + texte).includes(m)) ? 1 : 0;
  OUTILS_RECH.forEach(([h, i, t, st, k]) => { const r = test(t, k); if (r) res.push([h, i, t, st, r]); });
  (D.scores || []).forEach((x) => { const r = test(x.nom + " " + x.id, x.description || ""); if (r) res.push(["#/score/" + encodeURIComponent(x.id), "🧮", x.nom, "Score", r]); });
  (D.protocoles || []).forEach((x) => { const r = test(x.nom, x.public || ""); if (r) res.push(["#/proto/" + encodeURIComponent(x.id), "🚨", x.nom, "Protocole d'urgence pas à pas", r]); });
  (D.dispensaire || []).forEach((c) => { const r = test(c.titre, c.intro || ""); if (r) res.push(["#/disp/" + encodeURIComponent(c.id), picto(c.pictogramme), c.titre, "Que faire devant…", r]); });
  (D.examens || []).forEach((c) => { const r = test(c.titre, c.intro || ""); if (r) res.push(["#/exam/" + encodeURIComponent(c.id), "🧪", c.titre, "Examens paracliniques", r]); });
  (D.reperes || []).forEach((c) => { const r = test(c.titre, c.intro || ""); if (r) res.push(["#/rep/" + encodeURIComponent(c.id), picto(c.pictogramme), c.titre, "Repères cliniques", r]); });
  (D.semiologie || []).forEach((c) => { const r = test(c.titre, c.intro + " " + c.blocs.map((b) => (b.titre || "") + " " + (b.lignes || []).map((l) => l[0]).join(" ")).join(" ")); if (r) res.push(["#/sem/" + encodeURIComponent(c.id), picto(c.pictogramme), c.titre, "Sémiologie", r]); });
  (D.materiel || []).forEach((c) => { const r = test(c.titre, c.intro + " " + c.blocs.map((b) => b.titre).join(" ")); if (r) res.push(["#/mat/" + encodeURIComponent(c.id), picto(c.pictogramme), c.titre, "Matériel et consommables", r]); });
  return res.sort((a, b) => b[4] - a[4]);
}

const sansAccent = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function examensTrouves(q) {
  const ms = sansAccent(q).split(/\s+/).filter((m) => m.length >= 3);
  if (!ms.length) return "";
  const res = [];
  (D.examens || []).forEach((c) => c.blocs.forEach((b) => (b.lignes || []).forEach((l) => { const t = sansAccent(l.join(" ")); if (ms.every((m) => t.includes(m))) res.push({ c, b, l }); })));
  if (!res.length) return "";
  return `<h2>Examens paracliniques (${res.length})</h2>` + res.slice(0, 12).map(({ c, b, l }) => `<p class="petit" style="margin:10px 0 2px"><a href="#/exam/${encodeURIComponent(c.id)}">${esc(c.titre)}</a> › ${esc(b.titre || "")}</p>` +
    blocDisp({ type: "tableau", titre: "", colonnes: b.colonnes, lignes: [l] }, c.couleur, false)).join("");
}

// ---------------------------------------------------------------------------
// Lignes de liste
// ---------------------------------------------------------------------------
function ligneMed(m, actif) {
  const c = D.classesParId[m.classe];
  return `<a class="ligne${actif ? " actif" : ""}" href="#/med/${m.id}"><span class="ico" style="background:var(--surface2)">${esc(c?.icone || "💊")}</span>
    <span class="txt"><b>${esc(m.dci)}</b><span>${esc(m.noms || c?.nom || "")}</span></span></a>`;
}
function lignePatho(p, actif, niveau) {
  const c = D.catParId[p.categorie];
  return `<a class="ligne${actif ? " actif" : ""}" href="#/patho/${p.id}"><span class="ico" style="background:${esc(c?.couleur || "#00695C")}22">${esc(c?.icone || "🩺")}</span>
    <span class="txt"><b>${esc(p.nom)}</b><span>${esc(c?.nom || "")}</span></span>${niveau ? badge(niveau) : ""}</a>`;
}
function ligneSympt(s, actif) {
  return `<a class="ligne${actif ? " actif" : ""}" href="#/sympt/${encodeURIComponent(s.id)}"><span class="ico" style="background:${esc(s.couleur)}22">${picto(s.pictogramme)}</span>
    <span class="txt"><b>${esc(s.nom)}</b><span>${esc(s.resume)}</span></span></a>`;
}
const liste = (titre, arr, ico, cls = "") => arr && arr.length ? `<div class="section ${cls}"><h3>${ico} ${esc(titre)}</h3><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";

// ---------------------------------------------------------------------------
// Médicaments
// ---------------------------------------------------------------------------
let filtreMed = "", classeMed = "", grossesseMed = false;
const GROSSESSE = { ok: ["Utilisable pendant la grossesse", "var(--ok)"], prudence: ["Grossesse : prudence (selon le trimestre ou si nécessaire)", "var(--attention)"],
  eviter: ["Grossesse : à éviter", "var(--danger)"], ci: ["Grossesse : contre-indiqué", "var(--danger)"] };
const badgeGrossesse = (m) => GROSSESSE[m.grossesseStatut] ? `<span class="etiquette" style="background:${GROSSESSE[m.grossesseStatut][1]}">🤰 ${GROSSESSE[m.grossesseStatut][0]}</span>` : "";
function reglesEntre(g1, g2) {
  return ((D.interactions || {}).regles || []).filter((r) => (g1.includes(r.a) && g2.includes(r.b)) || (g1.includes(r.b) && g2.includes(r.a)));
}
const GRAV = { ci: ["Contre-indiquée", "var(--danger)"], majeure: ["À éviter ou à adapter", "#E65100"], prudence: ["Précaution", "var(--attention)"] };
function carteInteraction(r, titre) {
  const [lib, coul] = GRAV[r.gravite] || GRAV.prudence;
  return `<div class="section" style="border-left:5px solid ${coul}"><div><span class="etiquette" style="background:${coul}">${lib}</span> <b>${titre}</b></div>
    <div style="margin-top:4px">${esc(r.effet)}</div><div style="margin-top:4px"><b>Conduite :</b> ${esc(r.conduite)}</div></div>`;
}
function interactionsDuMed(m) {
  const g = m.groupesInteraction || [], G = (D.interactions || {}).groupes || {};
  const rs = ((D.interactions || {}).regles || []).filter((r) => g.includes(r.a) || g.includes(r.b));
  if (!rs.length) return "";
  const ordre = { ci: 0, majeure: 1, prudence: 2 };
  rs.sort((x, y) => ordre[x.gravite] - ordre[y.gravite]);
  return `<div class="section"><h3>⚠️ Interactions à connaître (${rs.length})</h3>${rs.map((r) => carteInteraction(r, "avec : " + esc(G[g.includes(r.a) ? r.b : r.a] || ""))).join("")}
    <p class="petit"><a href="#/interactions">Vérifier une association précise →</a></p></div>`;
}
const blocNote = (cle) => `<div class="section"><h3>📝 Mes notes</h3><textarea data-note="${esc(cle)}" rows="3" placeholder="Note personnelle (protocole du service, produit disponible…). Enregistrée sur cet appareil uniquement." style="width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid #bbb;font:inherit">${esc(sto.get("note-" + cle, ""))}</textarea></div>`;
document.addEventListener("input", (e) => { const c = e.target?.dataset?.note; if (c) sto.set("note-" + c, e.target.value); });
function medicaments(route, id) {
  const m = route === "med" ? D.medicaments.find((x) => String(x.id) === id) : null;
  const ms = mots(filtreMed);
  let l = D.medicaments.filter((x) => (!classeMed || x.classe === classeMed || (x.autresClasses || []).includes(classeMed)) && (!grossesseMed || x.grossesseStatut === "ok"));
  l = ms.length ? rechMed(ms, l).map((r) => r.e) : l;
  // Classe découpée en sections (ex. Toux : antitussifs, mucolytiques, expectorants)
  const secs = !ms.length && classeMed ? D.classesParId[classeMed]?.sections || [] : [];
  const listeHtml = secs.length
    ? secs.map((s) => { const g = l.filter((x) => x.sousClasse === s); return g.length ? `<h3 class="sous-section">${esc(s)} (${g.length})</h3>${g.map((x) => ligneMed(x, m && x.id === m.id)).join("")}` : ""; }).join("") +
      l.filter((x) => !secs.includes(x.sousClasse)).map((x) => ligneMed(x, m && x.id === m.id)).join("")
    : l.map((x) => ligneMed(x, m && x.id === m.id)).join("");
  contenu.innerHTML = `<div class="deux${m ? " avec-detail" : ""}"><div class="col-liste">
      <h1>Médicaments</h1><p class="sous">${l.length} fiches</p>
      <input class="filtre" id="fMed" placeholder="Filtrer (DCI, nom commercial, famille, indication)…" value="${esc(filtreMed)}">
      <div class="puces"><button class="puce${grossesseMed ? " actif" : ""}" id="pGross">🤰 Utilisables pendant la grossesse</button><button class="puce${classeMed ? "" : " actif"}" data-c="">Toutes</button>${D.classes.map((c) => `<button class="puce${classeMed === c.id ? " actif" : ""}" data-c="${esc(c.id)}">${esc(c.icone)} ${esc(c.nom)}</button>`).join("")}</div>
      <div class="liste">${listeHtml}</div></div>
    <div>${m ? ficheMed(m) : `<div class="fiche"><p class="sous">Choisissez un médicament dans la liste.</p></div>`}</div></div>`;
  const f = $("#fMed");
  f.addEventListener("input", () => { filtreMed = f.value; medicaments(route, id); const g = $("#fMed"); g.focus(); g.setSelectionRange(g.value.length, g.value.length); });
  contenu.querySelectorAll(".puce[data-c]").forEach((b) => b.addEventListener("click", () => { classeMed = b.dataset.c; medicaments(route, id); }));
  $("#pGross").addEventListener("click", () => { grossesseMed = !grossesseMed; medicaments(route, id); });
}

function blocCalcul(c) {
  const p = poids();
  const regle = `${fmt(c.doseKg)}${c.doseKgMax ? " à " + fmt(c.doseKgMax) : ""} ${c.unite}/kg${c.doseMax ? ` (max ${fmt(c.doseMax)} ${c.unite})` : ""}`;
  if (p == null) return `<div class="dose"><b>${esc(c.titre)}</b><div>Règle : ${esc(regle)} · ${esc(c.frequence)}</div><div class="petit">Saisissez le poids en haut de la page pour obtenir la dose.</div></div>`;
  const borne = (d) => Math.max(c.doseMin ?? -Infinity, Math.min(c.doseMax ?? Infinity, d));
  const b1 = p * c.doseKg, b2 = c.doseKgMax ? p * c.doseKgMax : null;
  const d1 = borne(b1); let d2 = b2 != null ? borne(b2) : null; if (d2 != null && d2 <= d1) d2 = null;
  const pres = (c.presentations || []).map((pr) => {
    const q1 = d1 / pr.dose * pr.par, q2 = d2 != null ? d2 / pr.dose * pr.par : null;
    return `<li>${esc(pr.nom)} : ${fmt(q1)}${q2 != null ? " à " + fmt(q2) : ""} ${esc(pr.unite)}</li>`;
  }).join("");
  const plaf = c.doseMax && (b2 ?? b1) > c.doseMax ? `<div><b>Attention : dose plafonnée à ${fmt(c.doseMax)} ${esc(c.unite)} par prise.</b></div>` : "";
  return `<div class="dose"><b>${esc(c.titre)}</b> <span class="petit">(${esc(regle)})</span>
    <div class="val">${fmt(d1)}${d2 != null ? " à " + fmt(d2) : ""} ${esc(c.unite)}</div><div>${esc(c.frequence)} · pour ${fmt(p)} kg</div>${plaf}
    ${pres ? `<div style="margin-top:6px"><b>Soit :</b><ul style="margin:2px 0 0;padding-left:20px">${pres}</ul></div>` : ""}${c.note ? `<div class="petit">${esc(c.note)}</div>` : ""}</div>`;
}

const noterRecent = (k) => sto.set("recents", [k, ...sto.get("recents", []).filter((x) => x !== k)].slice(0, 12));
function ficheMed(m) {
  noterRecent("m:" + m.id);
  const c = D.classesParId[m.classe];
  const pathos = D.pathologies.filter((p) => (p.medicaments || []).includes(m.dci));
  return `<div class="fiche"><div class="tete"><span class="ico" style="background:var(--surface2)">${esc(c?.icone || "💊")}</span>
      <div><h1>${esc(m.dci)}</h1><div class="sous" style="margin:0">${esc(m.noms)}</div></div></div>
    <div class="petit">${esc(c?.nom || "")} · ${esc(m.formes)}</div>
    ${enceinte() && ["ci", "eviter", "prudence"].includes(m.grossesseStatut) ? `<div class="section ${m.grossesseStatut === "prudence" ? "" : "danger"}"><h3>🤰 Patiente enceinte : ${m.grossesseStatut === "ci" ? "contre-indiqué" : m.grossesseStatut === "eviter" ? "à éviter" : "prudence"}</h3><div>${esc(m.grossesse || "")}</div></div>` : ""}
    ${m.famille || m.mecanisme ? `<div class="section"><h3>🔬 Famille et mécanisme d'action</h3>${m.famille ? `<div><b>Famille :</b> ${esc(m.famille)}</div>` : ""}<div>${esc(m.mecanisme || "")}</div></div>` : ""}
    ${(m.calculs || []).length ? `<h3>🧮 Calcul de la dose</h3>${m.calculs.map(blocCalcul).join("")}` : ""}
    ${liste("Indications", m.indications, "✅")}
    ${liste("Posologie adulte", m.posologieAdulte, "🧑")}
    ${liste("Posologie enfant", m.posologieEnfant, "👶")}
    ${liste("Contre-indications", m.contreIndications, "⛔", "danger")}
    ${liste("Précautions", m.precautions, "⚠️")}
    ${liste("Effets indésirables", m.effetsIndesirables, "💢")}
    ${m.grossesse ? `<div class="section"><h3>🤰 Grossesse et allaitement</h3>${badgeGrossesse(m)}<div>${esc(m.grossesse)}</div></div>` : ""}
    ${interactionsDuMed(m)}
    ${(m.marquesRdc || []).length ? `<div class="section"><h3>🇨🇩 Noms commerciaux autorisés en RDC (${m.marquesRdc.length})</h3><div class="liens">${m.marquesRdc.map((x) => `<span class="lien">${esc(x)}</span>`).join("")}</div><div class="petit" style="margin-top:6px">Source : répertoire des AMM de l'ACOREP (février 2026). Vérifier le dosage sur la boîte.</div></div>` : ""}
    ${pathos.length ? `<div class="section"><h3>🩺 Utilisé dans</h3><div class="liens">${pathos.map((p) => `<a class="lien" href="#/patho/${p.id}">${esc(p.nom)}</a>`).join("")}</div></div>` : ""}
    ${blocNote("med-" + m.id)}
  </div>`;
}

// ---------------------------------------------------------------------------
// Pathologies
// ---------------------------------------------------------------------------
let filtrePatho = "", catPatho = "";
function pathologies(route, id) {
  const p = route === "patho" ? D.pathoParId[id] : null;
  const ms = mots(filtrePatho);
  let l = D.pathologies.filter((x) => !catPatho || x.categorie === catPatho || (x.autresCategories || []).includes(catPatho));
  const classes = ms.length ? rechPatho(ms, l) : l.map((e) => ({ e }));
  contenu.innerHTML = `<div class="deux${p ? " avec-detail" : ""}"><div class="col-liste">
      <h1>Pathologies</h1><p class="sous">${classes.length} fiches</p>
      <input class="filtre" id="fPatho" placeholder="Filtrer, ou taper des signes (ex. fièvre toux)…" value="${esc(filtrePatho)}">
      <div class="puces"><button class="puce${catPatho ? "" : " actif"}" data-c="">Toutes</button>${(D.categoriesPathologies || []).map((c) => `<button class="puce${catPatho === c.id ? " actif" : ""}" data-c="${esc(c.id)}">${esc(c.icone)} ${esc(c.nom)}</button>`).join("")}</div>
      ${catPatho === "urgences" && !ms.length ? `<div class="liste"><a class="ligne" href="#/protocoles"><span class="ico" style="background:#FDE7E7">🚨</span><span class="txt"><b>Protocoles pas à pas (${(D.protocoles || []).length})</b><span>RCP, choc, convulsions, hémorragie du post-partum, éclampsie…</span></span></a></div>` : ""}
      <div class="liste">${classes.map((r) => lignePatho(r.e, p && r.e.id === p.id, r.niveau)).join("")}</div></div>
    <div>${p ? fichePatho(p) : `<div class="fiche"><p class="sous">Choisissez une pathologie dans la liste.</p></div>`}</div></div>`;
  const f = $("#fPatho");
  f.addEventListener("input", () => { filtrePatho = f.value; pathologies(route, id); const g = $("#fPatho"); g.focus(); g.setSelectionRange(g.value.length, g.value.length); });
  contenu.querySelectorAll(".puce").forEach((b) => b.addEventListener("click", () => { catPatho = b.dataset.c; pathologies(route, id); }));
}

const IMG_EXAMEN = (n) => `img/examens/${encodeURIComponent(n)}.webp`;
function paraclinique(p) {
  const ex = p.paraclinique || [];
  if (!ex.length) return "";
  const cr = D.creditsImages || {}, lg = D.legendesImages || {};
  const fig = (n, e) => {
    const c = cr[n];
    const leg = lg[n] || "Schéma annoté MédiGuide (illustration pédagogique)";
    const credit = c ? `${esc(c.auteur)} — ${esc(c.licence)} — <a href="${esc(c.source)}" target="_blank" rel="noopener">Wikimedia Commons</a>` : "MédiGuide";
    return `<figure class="ex-fig"><a href="${IMG_EXAMEN(n)}" target="_blank" rel="noopener"><img src="${IMG_EXAMEN(n)}" loading="lazy" alt="${esc(leg)}"></a>
      <figcaption><b>${esc(leg)}</b><br><span>${credit}</span></figcaption></figure>`;
  };
  return `<div class="section"><h3>🧪 Examens paracliniques : résultats en faveur du diagnostic</h3><div class="examens">${ex.map((e) => {
      const imgs = e.images || (e.image ? [e.image] : []);
      return `<div class="ex-ligne"><div class="ex-nom">${esc(e.examen)}</div><div class="ex-res">${esc(e.resultat)}</div>
      ${imgs.length ? `<div class="ex-galerie">${imgs.map((n) => fig(n, e)).join("")}</div>${imgs.length > 1 ? `<div class="petit">${imgs.length} images — faire défiler →</div>` : ""}` : ""}</div>`;
    }).join("")}</div><p class="petit">Images réelles : Wikimedia Commons, licences libres (auteur et licence sous chaque image). Schémas : MédiGuide.</p></div>`;
}
// Aspect clinique : photos réelles typiques (rougeole, mpox, gale, kwashiorkor…), légende française et crédit
const IMG_CLINIQUE = (n) => `img/cliniques/${n}.webp`;
// Lien vers une autre partie de MédiGuide (évite de répéter un contenu qui existe déjà ailleurs)
function lienInterne(l) {
  const t = {
    patho: () => { const p = D.pathoParId[String(l.id)]; return p && ["#/patho/" + p.id, "🩺 " + p.nom]; },
    sympt: () => { const x = (D.symptomes || []).find((y) => y.id === l.id); return x && ["#/sympt/" + encodeURIComponent(x.id), "🤒 " + x.nom]; },
    score: () => { const x = (D.scores || []).find((y) => y.id === l.id); return x && ["#/score/" + encodeURIComponent(x.id), "🧮 " + x.nom]; },
    disp: () => { const x = (D.dispensaire || []).find((y) => y.id === l.id); return x && ["#/disp/" + encodeURIComponent(x.id), "🧭 " + x.titre]; },
    exam: () => { const x = (D.examens || []).find((y) => y.id === l.id); return x && ["#/exam/" + encodeURIComponent(x.id), "🧪 " + x.titre]; },
  }[l.type];
  const r = t && t();
  return r ? `<a class="lien" href="${r[0]}">${esc(r[1])}</a>` : "";
}
function galerieClinique(imgs, titre) {
  if (!imgs || !imgs.length) return "";
  const cr = D.creditsImages || {}, lg = D.legendesImages || {};
  return `<div class="section"><h3>📷 ${esc(titre)}</h3><div class="ex-galerie">${imgs.map((n) => {
      const c = cr[n], leg = lg[n] || "";
      const credit = c ? `${esc(c.auteur)} — ${esc(c.licence)} — <a href="${esc(c.source)}" target="_blank" rel="noopener">Wikimedia Commons</a>` : "";
      return `<figure class="ex-fig"><a href="${IMG_CLINIQUE(n)}" target="_blank" rel="noopener"><img src="${IMG_CLINIQUE(n)}" loading="lazy" alt="${esc(leg)}"></a>
        <figcaption><b>${esc(leg)}</b><br><span>${credit}</span></figcaption></figure>`;
    }).join("")}</div>${imgs.length > 1 ? `<div class="petit">${imgs.length} images — faire défiler →</div>` : ""}
    <p class="petit">Photos à visée pédagogique : l'aspect varie selon la couleur de peau et le stade de la maladie.</p></div>`;
}
// Maladie à notification immédiate (SIMR) : renvoi vers la rubrique « Surveillance des épidémies »
function bandeauSurveillance(p) {
  const ch = (D.reperes || []).find((c) => (c.pathologies || []).includes(p.id));
  return ch ? `<a class="bandeau-surv" href="#/rep/${encodeURIComponent(ch.id)}">📢 <b>Maladie à notification immédiate</b> : notifier tout cas suspect à la zone de santé dans les 24 h. <u>Définition de cas et seuil d'alerte</u></a>` : "";
}
const aspectClinique = (p) => galerieClinique(p.imagesCliniques, "Aspect clinique typique");
function fichePatho(p) {
  noterRecent("p:" + p.id);
  const c = D.catParId[p.categorie];
  const meds = (p.medicaments || []).map((d) => D.medParDci[d]).filter(Boolean);
  return `<div class="fiche"><div class="tete"><span class="ico" style="background:${esc(c?.couleur || "#00695C")}22">${esc(c?.icone || "🩺")}</span>
      <div><h1>${esc(p.nom)}</h1><div class="sous" style="margin:0">${esc(c?.nom || "")}${p.synonymes ? " · " + esc(p.synonymes) : ""}</div></div></div>
    <nav class="sommaire">${[["s-diag", "Diagnostic"], ["s-ttt", "Traitement"], (p.paraclinique || []).length ? ["s-para", "Examens"] : null, ["s-grav", "Gravité"]]
      .filter(Boolean).map(([id, n]) => `<button data-cible="${id}">${n}</button>`).join("")}</nav>
    ${bandeauSurveillance(p)}
    <p>${esc(p.resume)}</p>
    ${p.physiopathologie ? `<div class="section"><h3>🔬 Physiopathologie</h3><div>${esc(p.physiopathologie)}</div></div>` : ""}
    ${liste("Signes cliniques", p.signes, "🧑")}
    ${aspectClinique(p)}
    <div id="s-diag">${liste("Diagnostic", p.diagnostic, "🔎")}</div>
    <div id="s-ttt">${liste("Traitement", p.traitement, "💊", "ok")}
    ${meds.length ? `<div class="section"><h3>💊 Médicaments</h3><div class="liens">${meds.map((m) => `<a class="lien" href="#/med/${m.id}">${esc(m.dci)}</a>`).join("")}</div></div>` : ""}</div>
    <div id="s-para">${paraclinique(p)}</div>
    <div id="s-grav">${liste("Signes de gravité", p.gravite, "🚩", "danger")}</div>
    ${liste("Prévention", p.prevention, "🛡️")}
    ${blocNote("patho-" + p.id)}
  </div>`;
}

// ---------------------------------------------------------------------------
// Symptômes
// ---------------------------------------------------------------------------
function symptomes(route, id) {
  const s = route === "sympt" ? (D.symptomes || []).find((x) => x.id === id) : null;
  contenu.innerHTML = `<div class="deux${s ? " avec-detail" : ""}"><div class="col-liste"><h1>Symptômes</h1>
      <p class="sous">Partir d'un motif de consultation pour orienter le diagnostic.</p>
      <div class="liste">${(D.symptomes || []).map((x) => ligneSympt(x, s && x.id === s.id)).join("")}</div></div>
    <div>${s ? ficheSympt(s) : `<div class="fiche"><p class="sous">Choisissez un symptôme.</p></div>`}</div></div>`;
}
function ficheSympt(s) {
  const or = (s.orientations || []).map((o) => { const p = D.pathoParId[String(o.pathologie)]; return p ? `<a class="ligne" href="#/patho/${p.id}"><span class="txt"><b>${esc(p.nom)}</b><span>${esc(o.indice)}</span></span></a>` : ""; }).join("");
  return `<div class="fiche"><div class="tete"><span class="ico" style="background:${esc(s.couleur)}22">${picto(s.pictogramme)}</span><h1>${esc(s.nom)}</h1></div>
    <p>${esc(s.resume)}</p>${liste("Signes d'alarme : référer", s.alarme, "🚩", "danger")}${liste("Questions à poser", s.questions, "❓")}
    ${liste("Examens", s.examens, "🧪")}${or ? `<h3>🧭 Orientations diagnostiques</h3><div class="liste">${or}</div>` : ""}${liste("Conduite à tenir", s.conduite, "✅", "ok")}</div>`;
}

// ---------------------------------------------------------------------------
// Dispensaire
// ---------------------------------------------------------------------------
const estAttention = (c) => /^(attention|remarque)/i.test(c);
function blocDisp(b, coul, calc = true) {
  const p = calc ? poids() : null;
  const titre = b.titre ? `<h3 style="color:${esc(coul)}">${esc(b.titre)}</h3>` : "";
  if (b.type === "images") return galerieClinique(b.noms, b.titre || "Photos");
  if (b.type === "liens") return titre + `<div class="section"><div class="liens">${b.liens.map(lienInterne).filter(Boolean).join("")}</div></div>`;
  if (b.type === "liste") return titre + `<div class="section"><ul>${b.elements.map((e) => `<li>${texteDoses(e, p)}</li>`).join("")}</ul></div>`;
  if (b.type === "tableau") {
    let corps;
    if (b.colonnes.length >= 4) {
      corps = b.lignes.map((l) => `<div class="carte-tab"><div class="titre" style="background:${esc(coul)}1a;color:${esc(coul)}">${esc(l[0])}</div>
        <div class="corps-c">${b.colonnes.slice(1).map((c, j) => { const v = l[j + 1] || ""; return !v || v === "—" || estAttention(c) ? "" : `<span class="lab">${esc(c)}</span><span>${texteDoses(v, /^adulte/i.test(c) ? null : p, false)}</span>`; }).join("")}</div>
        ${b.colonnes.map((c, j) => j > 0 && estAttention(c) && l[j] && l[j] !== "—" ? `<div class="att">⚠ ${esc(l[j])}</div>` : "").join("")}</div>`).join("");
    } else {
      corps = `<table class="tab"><thead><tr style="background:${esc(coul)}22">${b.colonnes.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
        <tbody>${b.lignes.map((l) => `<tr>${l.map((c) => `<td>${texteDoses(c, p, false)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    }
    return titre + corps + (b.note ? `<p class="petit">${esc(b.note)}</p>` : "");
  }
  return titre + `<p>${texteDoses(b.texte || "", p, false)}</p>`;
}
// Sections faites de chapitres : « Que faire devant… », « Repères cliniques », « Matériel et consommables »
const SECTIONS_CHAP = {
  dispensaire: { cle: "dispensaire", chap: "disp", titre: "Que faire devant…",
    sous: "Conduites pratiques au centre de santé, devant un signe ou une situation. Saisissez le poids en haut de la page pour voir les doses calculées.",
    pied: "Repères OMS/PCIME et MSF. En cas de différence, l'ordinogramme national et la notice du produit font foi." },
  reperes: { cle: "reperes", chap: "rep", titre: "Repères cliniques",
    sous: "Signes vitaux normaux selon l'âge ; couveuse et besoins hydriques du nouveau-né ; surveillance des épidémies (notification, définitions de cas, seuils d'alerte).",
    pied: "Valeurs de référence OMS, PCIME et sociétés savantes. Voir aussi « Patient en cours » pour les valeurs de l'âge du patient." },
  semiologie: { cle: "semiologie", chap: "sem", titre: "Sémiologie",
    sous: "L'examen clinique pas à pas : interrogatoire, examen par appareil, signes à rechercher, syndromes et check-lists.",
    pied: "Plan inspiré des manuels de sémiologie médicale par appareil (dont B. Coustet, Sémiologie médicale) ; textes rédigés pour MédiGuide et adaptés au contexte de la RDC." },
  materiel: { cle: "materiel", chap: "mat", titre: "Matériel et consommables",
    sous: "Choisir la bonne taille de cathéter, de sonde, de fil ou de masque, et bien utiliser le petit matériel.",
    pied: "Le matériel stérile est à usage unique. Les tailles sont indicatives : adapter au patient." },
};
function sectionChapitres(sec, id) {
  const liste = D[sec.cle] || [];
  const ch = id ? liste.find((x) => x.id === id) : null;
  if (!ch) {
    // Chapitres regroupés par sous-section (champ « groupe »)
    const tuile = (c) => `<a class="tuile" href="#/${sec.chap}/${encodeURIComponent(c.id)}"><span class="ico" style="background:${esc(c.couleur)}22">${picto(c.pictogramme)}</span><b>${esc(c.titre)}</b><span class="petit">${esc(c.intro.slice(0, 90))}…</span></a>`;
    const groupes = [];
    liste.forEach((c) => { const g = c.groupe || ""; let e = groupes.find((x) => x.g === g); if (!e) groupes.push(e = { g, l: [] }); e.l.push(c); });
    contenu.innerHTML = `<h1>${esc(sec.titre)}</h1><p class="sous">${esc(sec.sous)}</p>
      ${liste.length ? groupes.map((e) => `${e.g ? `<h2>${esc(e.g)}</h2>` : ""}<div class="grille">${e.l.map(tuile).join("")}</div>`).join("") : `<p class="sous">Section disponible après la prochaine mise à jour des données.</p>`}
      <p class="petit" style="margin-top:20px">${esc(sec.pied)}</p>`;
    return;
  }
  const p = poids();
  const avecKg = ch.blocs.some((b) => [...(b.elements || []), ...(b.lignes || []).flat(), b.texte || ""].some((t) => /\/kg/.test(t)));
  contenu.innerHTML = `<p><a href="#/${sec.cle}">← ${esc(sec.titre)}</a></p><div class="fiche">
    <div class="tete"><span class="ico" style="background:${esc(ch.couleur)}22">${picto(ch.pictogramme)}</span><h1>${esc(ch.titre)}</h1></div>
    <div class="section" style="background:${esc(ch.couleur)}1a"><b>${esc(ch.intro)}</b></div>
    ${avecKg ? `<div class="alerte-poids">${p == null ? "Saisissez le poids de l'enfant en haut de la page pour voir les doses calculées." : p <= 35 ? `Doses calculées pour <b>${fmt(p)} kg</b> (en couleur). Vérifiez toujours la dose maximale.` : `Poids de ${fmt(p)} kg : utilisez les doses adultes (pas de calcul par kilo au-delà de 35 kg).`}</div>` : ""}
    ${ch.blocs.map((b) => blocDisp(b, ch.couleur)).join("")}
    ${(ch.pathologies || []).length ? blocDisp({ type: "liens", titre: "Fiches des maladies concernées", liens: ch.pathologies.map((id) => ({ type: "patho", id })) }, ch.couleur) : ""}</div>`;
}
const dispensaire = (route, id) => sectionChapitres(SECTIONS_CHAP.dispensaire, route === "disp" ? id : null);
const reperes = (route, id) => sectionChapitres(SECTIONS_CHAP.reperes, route === "rep" ? id : null);
const semiologie = (route, id) => sectionChapitres(SECTIONS_CHAP.semiologie, route === "sem" ? id : null);
const materiel = (route, id) => sectionChapitres(SECTIONS_CHAP.materiel, route === "mat" ? id : null);

// ---------------------------------------------------------------------------
// Examens paracliniques (même structure que « Que faire devant… », sans calcul de doses)
// ---------------------------------------------------------------------------
function examens(route, id) {
  const chs = D.examens || [];
  const ch = route === "exam" ? chs.find((x) => x.id === id) : null;
  if (!ch) {
    contenu.innerHTML = `<h1>Examens paracliniques</h1><p class="sous">Examens à demander selon la pathologie, résultats attendus et valeurs normales de biologie.</p>
      <input id="filtreEx" class="filtre" type="search" placeholder="Chercher une pathologie ou un examen (ex. : paludisme, créatinine, CRP)…" style="width:100%;padding:10px;margin:8px 0 14px;border-radius:10px;border:1px solid #ccc;font-size:15px">
      <div id="resEx"></div>
      <div class="grille" id="grilleEx">${chs.map((c) => `<a class="tuile" href="#/exam/${encodeURIComponent(c.id)}"><span class="ico" style="background:${esc(c.couleur)}22">${picto(c.pictogramme)}</span><b>${esc(c.titre)}</b><span class="petit">${esc(c.intro.slice(0, 90))}…</span></a>`).join("")}</div>
      <p class="petit" style="margin-top:20px">Repères OMS, MSF et références de biologie usuelles (adulte). Les normes du laboratoire imprimées sur le résultat font foi.</p>`;
    const sans = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    $("#filtreEx").addEventListener("input", (e) => {
      const q = sans(e.target.value.trim());
      $("#grilleEx").style.display = q.length < 2 ? "" : "none";
      if (q.length < 2) { $("#resEx").innerHTML = ""; return; }
      const res = [];
      chs.forEach((c) => c.blocs.forEach((b) => (b.lignes || []).forEach((l) => { if (sans(l.join(" ") + " " + (b.titre || "")).includes(q)) res.push({ c, b, l }); })));
      $("#resEx").innerHTML = res.length ? res.slice(0, 40).map(({ c, b, l }) => blocDisp({ type: "tableau", titre: "", colonnes: b.colonnes, lignes: [l] }, c.couleur, false)
        .replace('<div class="carte-tab">', `<div class="carte-tab"><div class="petit" style="padding:4px 10px">${esc(c.titre)} › ${esc(b.titre || "")}</div>`)
        .replace("<table", `<p class="petit">${esc(c.titre)} › ${esc(b.titre || "")}</p><table`)).join("") : `<p class="sous">Aucun résultat.</p>`;
    });
    return;
  }
  contenu.innerHTML = `<p><a href="#/examens">← Examens paracliniques</a></p><div class="fiche">
    <div class="tete"><span class="ico" style="background:${esc(ch.couleur)}22">${picto(ch.pictogramme)}</span><h1>${esc(ch.titre)}</h1></div>
    <div class="section" style="background:${esc(ch.couleur)}1a"><b>${esc(ch.intro)}</b></div>
    ${ch.blocs.map((b) => blocDisp(b, ch.couleur, false)).join("")}</div>`;
}

// ---------------------------------------------------------------------------
// Protocoles d'urgence (avec minuteurs)
// ---------------------------------------------------------------------------
let minuteur = null;
function protocoles(route, id) {
  const pr = route === "proto" ? (D.protocoles || []).find((x) => x.id === id) : null;
  if (!pr) {
    contenu.innerHTML = `<h1>Protocoles d'urgence</h1><p class="sous">Conduites étape par étape, avec minuteurs.</p>
      <div class="liste">${(D.protocoles || []).map((x) => `<a class="ligne" href="#/proto/${encodeURIComponent(x.id)}"><span class="ico" style="background:${esc(x.couleur)}22">${esc(x.icone)}</span><span class="txt"><b>${esc(x.nom)}</b><span>${esc(x.public || "")}</span></span></a>`).join("")}</div>`;
    return;
  }
  const lienP = D.pathoParId[String(pr.pathologie)];
  contenu.innerHTML = `<p><a href="#/protocoles">← Protocoles</a></p><h1>${esc(pr.icone)} ${esc(pr.nom)}</h1><p class="sous">${esc(pr.public || "")}${lienP ? ` · <a href="#/patho/${lienP.id}">Fiche « ${esc(lienP.nom)} »</a>` : ""}</p>
    ${pr.etapes.map((e, i) => `<div class="etape"><span class="num" style="background:${esc(pr.couleur)}">${i + 1}</span><div style="flex:1"><b>${esc(e.titre)}</b><div>${esc(e.texte)}</div>
      ${e.minuteur ? `<button class="bouton second" data-t="${e.minuteur}" style="margin-top:8px">⏱ Minuteur ${Math.round(e.minuteur / 60) >= 1 ? fmt(e.minuteur / 60) + " min" : e.minuteur + " s"}</button> <span class="petit" id="t${i}"></span>` : ""}</div></div>`).join("")}`;
  contenu.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => {
    clearInterval(minuteur);
    let reste = +b.dataset.t; const aff = b.nextElementSibling;
    const tic = () => { aff.textContent = reste > 0 ? `${Math.floor(reste / 60)}:${String(reste % 60).padStart(2, "0")}` : "⏰ Temps écoulé"; if (reste-- <= 0) clearInterval(minuteur); };
    tic(); minuteur = setInterval(tic, 1000);
  }));
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------
let specScore = "";
function scores(route, id) {
  const sc = route === "score" ? (D.scores || []).find((x) => x.id === id) : null;
  if (!sc) {
    const l = (D.scores || []).filter((x) => !specScore || x.specialite === specScore);
    contenu.innerHTML = `<h1>Scores médicaux</h1><p class="sous">${l.length} scores et formules</p>
      <div class="puces"><button class="puce${specScore ? "" : " actif"}" data-c="">Tous</button>${(D.specialitesScores || []).map((c) => `<button class="puce${specScore === c.id ? " actif" : ""}" data-c="${esc(c.id)}">${esc(c.icone)} ${esc(c.nom)}</button>`).join("")}</div>
      <div class="liste">${l.map((x) => `<a class="ligne" href="#/score/${encodeURIComponent(x.id)}"><span class="txt"><b>${esc(x.nom)}</b><span>${esc(x.description)}</span></span></a>`).join("")}</div>`;
    contenu.querySelectorAll(".puce").forEach((b) => b.addEventListener("click", () => { specScore = b.dataset.c; scores(route, id); }));
    return;
  }
  const entete = `<p><a href="#/scores">← Scores</a></p><div class="fiche"><h1>${esc(sc.nom)}</h1><p class="sous">${esc(sc.description)}</p>`;
  const pied = `${sc.note ? `<div class="section"><div class="petit">${esc(sc.note)}</div></div>` : ""}<p class="petit">Source : ${esc(sc.source || "")}</p></div>`;
  if (sc.type === "formule") { contenu.innerHTML = entete + formule(sc.id) + `<div id="resF"></div>` + pied; brancherFormule(sc.id); return; }
  contenu.innerHTML = entete + sc.items.map((it, i) => `<div class="score-item"><b>${esc(it.titre)}</b>${it.options.map((o, j) =>
      `<label class="option"><input type="radio" name="i${i}" value="${o.points}"><span>${esc(o.texte)} <span class="petit">(${fmt(o.points)})</span></span></label>`).join("")}</div>`).join("") +
    `<div id="resS"></div>` + pied;
  const maj = () => {
    const ch = sc.items.map((_, i) => contenu.querySelector(`input[name=i${i}]:checked`));
    const n = ch.filter(Boolean).length;
    const tot = ch.reduce((s, x) => s + (x ? +x.value : 0), 0);
    const it = (sc.interpretation || []).find((r) => tot >= r.min - 1e-9 && tot <= r.max + 1e-9);
    $("#resS").innerHTML = `<div class="resultat" style="background:${COUL[it?.niveau] || "var(--primaire)"}"><b style="font-size:20px">Total : ${fmt(tot)}</b>
      ${n < sc.items.length ? `<span class="petit" style="color:#fff"> (${n}/${sc.items.length} critères renseignés)</span>` : ""}<div>${esc(it?.texte || "")}</div></div>`;
  };
  contenu.querySelectorAll("input[type=radio]").forEach((r) => r.addEventListener("change", maj));
  maj();
}
const CHAMPS_F = {
  imc: [["a", "Poids (kg)"], ["b", "Taille (cm)"]], surface: [["a", "Poids (kg)"], ["b", "Taille (cm)"]],
  cockcroft: [["a", "Âge (ans)"], ["b", "Poids (kg)"], ["c", "Créatinine (µmol/l)"], ["s", "Sexe"]],
  ckdepi: [["a", "Âge (ans)"], ["c", "Créatinine (µmol/l)"], ["s", "Sexe"]],
  calcemie: [["a", "Calcémie mesurée (mmol/l)"], ["b", "Albumine (g/l)"]],
  trouanionique: [["a", "Sodium Na⁺ (mmol/l)"], ["b", "Chlore Cl⁻ (mmol/l)"], ["c", "Bicarbonates HCO₃⁻ (mmol/l)"]],
  qtc: [["a", "QT mesuré (ms)"], ["b", "Fréquence cardiaque (/min)"], ["s", "Sexe"]],
  schwartz: [["a", "Taille (cm)"], ["c", "Créatinine (µmol/l)"]],
  saag: [["a", "Albumine du sérum (g/l)"], ["b", "Albumine de l'ascite (g/l)"]],
  osmolarite: [["a", "Sodium Na⁺ (mmol/l)"], ["b", "Glycémie (mmol/l)"], ["c", "Urée (mmol/l)"], ["d", "Osmolarité mesurée (mOsm/l, facultatif)"]],
};
function formule(id) {
  return (CHAMPS_F[id] || []).map(([k, l]) => k === "s"
    ? `<label class="champ">${l}<select id="f_s"><option value="h">Homme</option><option value="f">Femme</option></select></label>`
    : `<label class="champ">${l}<input id="f_${k}" inputmode="decimal" value="${k === "b" && /Poids/.test(l) || k === "a" && /Poids/.test(l) ? esc(sto.get("poids", "")) : ""}"></label>`).join("");
}
function stadeRenal(v) {
  return v >= 90 ? ["Fonction rénale normale (G1)", "ok"] : v >= 60 ? ["Diminution légère (G2)", "ok"] : v >= 45 ? ["Diminution légère à modérée (G3a)", "attention"]
    : v >= 30 ? ["Diminution modérée à sévère (G3b)", "attention"] : v >= 15 ? ["Diminution sévère (G4)", "danger"] : ["Insuffisance rénale terminale (G5)", "danger"];
}
function brancherFormule(id) {
  const calc = () => {
    const v = (k) => nombre($("#f_" + k)?.value), f = $("#f_s")?.value === "f";
    const a = v("a"), b = v("b"), c = v("c");
    let r = null;
    if (id === "imc" && a > 0 && b > 30) { const x = a / (b / 100) ** 2; r = [fmt(x), "kg/m²", ...(x < 16 ? ["Maigreur sévère (dénutrition)", "danger"] : x < 18.5 ? ["Maigreur", "attention"] : x < 25 ? ["Corpulence normale", "ok"] : x < 30 ? ["Surpoids", "attention"] : x < 35 ? ["Obésité modérée (classe I)", "attention"] : x < 40 ? ["Obésité sévère (classe II)", "danger"] : ["Obésité morbide (classe III)", "danger"])]; }
    if (id === "surface" && a > 0 && b > 0) r = [fmt(Math.sqrt(a * b / 3600)), "m²", "Surface corporelle (Mosteller)", "ok"];
    if (id === "cockcroft" && a > 0 && b > 0 && c > 0) { const x = (140 - a) * b * (f ? 1.04 : 1.23) / c; const [t, n] = stadeRenal(x); r = [fmt(x), "ml/min", t + " — adapter les doses des médicaments éliminés par le rein", n]; }
    if (id === "ckdepi" && a > 0 && c > 0) { const scr = c / 88.4, k = f ? 0.7 : 0.9, al = f ? -0.241 : -0.302; const x = 142 * Math.min(scr / k, 1) ** al * Math.max(scr / k, 1) ** -1.2 * 0.9938 ** a * (f ? 1.012 : 1); const [t, n] = stadeRenal(x); r = [fmt(x), "ml/min/1,73 m²", t, n]; }
    if (id === "calcemie" && a > 0 && b > 0) { const x = a + 0.02 * (40 - b); r = [fmt(x), "mmol/l", ...(x < 1.9 ? ["Hypocalcémie sévère", "danger"] : x < 2.2 ? ["Hypocalcémie", "attention"] : x <= 2.6 ? ["Calcémie normale", "ok"] : x < 3 ? ["Hypercalcémie", "attention"] : ["Hypercalcémie sévère (urgence)", "danger"])]; }
    if (id === "trouanionique" && a > 0 && b != null && c != null) { const x = a - (b + c); r = [fmt(x), "mmol/l", ...(x > 16 ? ["Trou anionique élevé : acidocétose, acidose lactique, insuffisance rénale, intoxication", "danger"] : x < 8 ? ["Trou anionique bas (hypoalbuminémie fréquente)", "attention"] : ["Trou anionique normal (si acidose : perte digestive ou rénale de bicarbonates)", "ok"])]; }
    const d = v("d");
    if (id === "qtc" && a > 0 && b > 20) { const x = a / Math.sqrt(60 / b), lim = f ? 460 : 440; r = [fmt(Math.round(x)), "ms", ...(x > 500 ? ["QT très allongé : risque de torsades de pointes — arrêter les médicaments en cause, corriger potassium et magnésium", "danger"] : x > lim ? ["QT allongé : éviter les médicaments qui allongent le QT, contrôler l'ECG", "attention"] : ["QT corrigé normal", "ok"])]; }
    if (id === "schwartz" && a > 30 && c > 0) { const x = 36.5 * a / c; const [t, n] = stadeRenal(x); r = [fmt(x), "ml/min/1,73 m²", t + " (enfant de 1 à 17 ans)", n]; }
    if (id === "saag" && a > 0 && b != null && b >= 0) { const x = a - b; r = [fmt(x), "g/l", ...(x >= 11 ? ["Gradient élevé : hypertension portale (cirrhose, insuffisance cardiaque)", "attention"] : ["Gradient bas : tuberculose péritonéale, cancer, syndrome néphrotique, pancréatite", "attention"])]; }
    if (id === "osmolarite" && a > 0 && b != null && c != null) { const x = 2 * a + b + c; const trou = d > 0 ? d - x : null; r = [fmt(Math.round(x)), "mOsm/l" + (trou != null ? ` · trou osmolaire ${fmt(Math.round(trou))}` : ""), ...(trou != null && trou > 10 ? ["Trou osmolaire élevé : méthanol, éthylène glycol, éthanol, mannitol", "danger"] : x > 320 ? ["Hyperosmolarité sévère (coma hyperosmolaire)", "danger"] : x > 295 ? ["Hyperosmolarité", "attention"] : x < 275 ? ["Hypo-osmolarité (hyponatrémie)", "attention"] : ["Osmolarité normale", "ok"])]; }
    $("#resF").innerHTML = r ? `<div class="resultat" style="background:${COUL[r[3]]}"><b style="font-size:20px">${r[0]} ${r[1]}</b><div>${esc(r[2])}</div></div>` : "";
  };
  contenu.querySelectorAll("input,select").forEach((x) => x.addEventListener("input", calc));
  calc();
}

// ---------------------------------------------------------------------------
// Interactions médicamenteuses et grossesse
// ---------------------------------------------------------------------------
let filtreInter = "";
function interactions() {
  const ids = sto.get("inter", []);
  const choisis = ids.map((i) => D.medicaments.find((m) => m.id === i)).filter(Boolean);
  const alertes = [];
  for (let i = 0; i < choisis.length; i++) for (let j = i + 1; j < choisis.length; j++)
    reglesEntre(choisis[i].groupesInteraction || [], choisis[j].groupesInteraction || []).forEach((r) => alertes.push([r, choisis[i], choisis[j]]));
  const ordre = { ci: 0, majeure: 1, prudence: 2 };
  alertes.sort((x, y) => ordre[x[0].gravite] - ordre[y[0].gravite]);
  const ms = mots(filtreInter);
  const prop = ms.length ? rechMed(ms).map((r) => r.e).filter((m) => !ids.includes(m.id)).slice(0, 8) : [];
  contenu.innerHTML = `<h1>⚠️ Interactions médicamenteuses</h1><p class="sous">Choisissez 2 médicaments ou plus : l'application signale les associations dangereuses et le statut pendant la grossesse.</p>
    <input class="filtre" id="fInter" placeholder="Ajouter un médicament (DCI ou nom commercial)…" value="${esc(filtreInter)}">
    <div class="liste">${prop.map((m) => `<a class="ligne" href="javascript:void 0" data-add="${m.id}"><span class="ico" style="background:var(--surface2)">➕</span><span class="txt"><b>${esc(m.dci)}</b><span>${esc(m.noms || "")}</span></span></a>`).join("")}</div>
    <div class="liens" style="margin:12px 0">${choisis.map((m) => `<span class="lien">${esc(m.dci)} <a href="javascript:void 0" data-del="${m.id}" title="Retirer">✕</a></span>`).join("")}</div>
    ${choisis.length >= 2 ? (alertes.length ? `<h2>${alertes.length} interaction${alertes.length > 1 ? "s" : ""} à connaître</h2>` + alertes.map(([r, a, b]) => carteInteraction(r, esc(a.dci) + " + " + esc(b.dci))).join("")
      : `<div class="section ok"><b>Aucune interaction majeure répertoriée entre ces médicaments.</b></div>`) : `<p class="sous">Ajoutez au moins deux médicaments.</p>`}
    ${choisis.length ? `<h2>🤰 ${enceinte() ? "Patiente enceinte : statut de chaque médicament" : "Pendant la grossesse"}</h2>` + choisis.map((m) => `<div class="section"><b><a href="#/med/${m.id}">${esc(m.dci)}</a></b> ${badgeGrossesse(m)}<div>${esc(m.grossesse || "")}</div></div>`).join("") : ""}
    <p class="petit" style="margin-top:16px">${esc((D.interactions || {}).note || "")}</p>
    ${choisis.length ? `<button class="bouton second" id="viderInter">Tout effacer</button>` : ""}`;
  const f = $("#fInter");
  f.addEventListener("input", () => { filtreInter = f.value; interactions(); const g = $("#fInter"); g.focus(); g.setSelectionRange(g.value.length, g.value.length); });
  contenu.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => { sto.set("inter", [...ids, +b.dataset.add]); filtreInter = ""; interactions(); }));
  contenu.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => { sto.set("inter", ids.filter((i) => i !== +b.dataset.del)); interactions(); }));
  $("#viderInter")?.addEventListener("click", () => { sto.set("inter", []); interactions(); });
}

// ---------------------------------------------------------------------------
// Patient en cours : poids, âge et valeurs normales selon l'âge
// ---------------------------------------------------------------------------
function patient() {
  const ans = nombre(sto.get("age-ans", "")), mois = nombre(sto.get("age-mois", ""));
  const total = ans == null && mois == null ? null : (ans || 0) * 12 + (mois || 0);
  const n = total == null ? null : (D.normesAge || []).find((x) => total >= x.moisMin && total < x.moisMax);
  contenu.innerHTML = `<h1>🧑 Patient en cours</h1><p class="sous">Le poids sert au calcul des doses ; l'âge affiche les valeurs normales ; une grossesse déclenche les alertes sur les fiches et les interactions. Rien n'est envoyé : ces données restent sur cet appareil.</p>
    <div class="fiche"><label class="champ">Poids (kg)<input id="pPoids" inputmode="decimal" value="${esc(sto.get("poids", ""))}"></label>
    <label class="champ">Âge : années<input id="pAns" inputmode="numeric" value="${esc(sto.get("age-ans", ""))}"></label>
    <label class="champ">Âge : mois (en plus)<input id="pMois" inputmode="numeric" value="${esc(sto.get("age-mois", ""))}"></label>
    <label class="champ">Sexe<select id="pSexe"><option value="">—</option><option value="F" ${sto.get("sexe", "") === "F" ? "selected" : ""}>Féminin</option><option value="M" ${sto.get("sexe", "") === "M" ? "selected" : ""}>Masculin</option></select></label>
    ${sto.get("sexe", "") === "F" ? `<label class="champ"><span><input type="checkbox" id="pEnceinte" ${enceinte() ? "checked" : ""}> Enceinte (alertes sur les fiches et les interactions)</span></label>` : ""}
    <button class="bouton second" id="pEffacer">Effacer le patient</button></div>
    ${n ? `<h2>Valeurs normales : ${esc(n.libelle)}</h2><div class="fiche"><table class="tab"><tbody>${n.valeurs.map(([k, v]) => `<tr><th style="text-align:left">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>
      <p class="petit">Repères OMS/PCIME et biologie pédiatrique usuelle. Voir aussi <a href="#/rep/signes-vitaux">Signes vitaux normaux</a> et <a href="#/exam/valeurs-enfant">Valeurs normales de l'enfant</a>.</p>`
      : `<p class="sous">Saisissez l'âge pour afficher les signes vitaux et les valeurs biologiques normales.</p>`}`;
  const maj = (id, cle) => $(id).addEventListener("change", () => { sto.set(cle, $(id).value.trim()); const ch = $("#poids"); if (ch && cle === "poids") ch.value = $(id).value.trim(); patient(); });
  maj("#pPoids", "poids"); maj("#pAns", "age-ans"); maj("#pMois", "age-mois"); maj("#pSexe", "sexe");
  $("#pEnceinte")?.addEventListener("change", (e) => { sto.set("enceinte", e.target.checked); patient(); });
  $("#pEffacer").addEventListener("click", () => { ["poids", "age-ans", "age-mois", "sexe"].forEach((k) => sto.set(k, "")); sto.set("enceinte", false); const ch = $("#poids"); if (ch) ch.value = ""; patient(); });
}

// ---------------------------------------------------------------------------
// Quiz d'images
// ---------------------------------------------------------------------------
function quizImages(groupe) {
  const Q = (D.quizImages || {}).questions || [], Gs = (D.quizImages || {}).groupes || [];
  const melange = (a) => a.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const qs = melange(groupe && groupe !== "tout" ? Q.filter((q) => q.groupe === groupe) : Q).slice(0, 10);
  let i = 0, bons = 0;
  const cle = "images-" + (groupe || "tout");
  const rendre = () => {
    const q = qs[i];
    if (!q) {
      const pc = Math.round(bons / Math.max(qs.length, 1) * 100);
      const m = sto.get("quiz-scores", {}); if (m[cle] == null || pc > m[cle]) { m[cle] = pc; sto.set("quiz-scores", m); }
      contenu.innerHTML = `<p><a href="#/quiz">← Quiz</a></p><div class="fiche" style="text-align:center"><h1>${pc >= 80 ? "🏆" : pc >= 50 ? "👍" : "📚"} ${bons} / ${qs.length}</h1>
        <button class="bouton" id="rejouer">Rejouer</button> <a class="bouton second" href="#/quiz">Autres quiz</a></div>`;
      $("#rejouer").addEventListener("click", () => quizImages(groupe));
      return;
    }
    const memes = [...new Set(Q.filter((x) => x.groupe === q.groupe && x.reponse !== q.reponse).map((x) => x.reponse))];
    const autres = [...new Set(Q.filter((x) => x.groupe !== q.groupe).map((x) => x.reponse))];
    const options = melange([q.reponse, ...melange(memes).concat(melange(autres)).slice(0, 3)]);
    contenu.innerHTML = `<p><a href="#/quiz">← Quiz</a> · Images · ${esc(Gs.find((g) => g.id === q.groupe)?.nom || "")}</p><div class="fiche">
      <div class="petit">Image ${i + 1} / ${qs.length} · score ${bons}</div><h2 style="margin-top:8px">Quel est le diagnostic ?</h2>
      <img id="imgQ" src="img/quiz/${encodeURIComponent(q.image)}.webp" alt="Image à reconnaître" style="width:100%;max-width:640px;max-height:60vh;object-fit:contain;background:#000;border-radius:8px;display:block;margin:8px 0">
      ${options.map((o) => `<button class="choix" data-o="${esc(o)}">${esc(o)}</button>`).join("")}<div id="expl"></div></div>`;
    contenu.querySelectorAll("[data-o]").forEach((b) => b.addEventListener("click", () => {
      contenu.querySelectorAll("[data-o]").forEach((x) => { x.disabled = true; if (x.dataset.o === q.reponse) x.classList.add("bon"); });
      const ok = b.dataset.o === q.reponse; if (ok) bons++; else b.classList.add("faux");
      $("#imgQ").src = IMG_EXAMEN(q.image);
      $("#expl").innerHTML = `<p>${ok ? "✅ <b>Bonne réponse.</b>" : "❌ <b>Réponse : " + esc(q.reponse) + ".</b>"} ${esc((D.legendesImages || {})[q.image] || "")} — les signes sont fléchés sur l'image.</p>
        <button class="bouton" id="suiv">${i + 1 < qs.length ? "Image suivante" : "Voir le résultat"}</button>`;
      $("#suiv").addEventListener("click", () => { i++; rendre(); window.scrollTo(0, 0); });
    }));
  };
  rendre();
}

// ---------------------------------------------------------------------------
// Images disponibles hors connexion : préchargement en arrière-plan (mis en cache par le service worker)
// ---------------------------------------------------------------------------
async function prechargerImages() {
  if (!navigator.onLine || !("caches" in window) || sto.get("images-version", 0) === D.version) return;
  const noms = new Set();
  D.pathologies.forEach((p) => (p.paraclinique || []).forEach((e) => (e.images || (e.image ? [e.image] : [])).forEach((n) => noms.add("img/examens/" + n + ".webp"))));
  ((D.quizImages || {}).questions || []).forEach((q) => noms.add("img/quiz/" + q.image + ".webp"));
  D.pathologies.forEach((p) => (p.imagesCliniques || []).forEach((n) => noms.add("img/cliniques/" + n + ".webp")));
  let echecs = 0;
  for (const u of noms) {
    try { if (!(await caches.match(u))) { const r = await fetch(u); if (!r.ok) echecs++; } } catch { echecs++; }
  }
  if (!echecs) sto.set("images-version", D.version);
}

// ---------------------------------------------------------------------------
// Sujet du jour
// ---------------------------------------------------------------------------
function sujet() {
  const a = ACT.actualites || [];
  contenu.innerHTML = `<h1>🌍 Sujet du jour</h1><p class="sous">${esc(ACT.dateActualites || "")} · tendances de santé dans le monde, renouvelées chaque matin</p>
    ${a.length ? carteUne(a[0], true) : "<p>Pas de sujet disponible.</p>"}
    ${a.length > 1 ? `<h2>Autres sujets et alertes du jour</h2>${a.slice(1).map((x) => carteUne(x, true)).join("")}` : ""}`;
}

// ---------------------------------------------------------------------------
// Cas cliniques
// ---------------------------------------------------------------------------
function cas(_r, id) {
  const l = CAS.casCliniques || [];
  const c = l.find((x) => x.id === id);
  if (!c) {
    contenu.innerHTML = `<h1>🎓 Cas cliniques</h1><p class="sous">Nouvelle série chaque semaine${CAS.dateIsoCas ? " · " + esc(new Date(CAS.dateIsoCas).toLocaleDateString("fr-FR")) : ""}</p>
      <div class="liste">${l.map((x) => `<a class="ligne" href="#/cas/${encodeURIComponent(x.id)}"><span class="txt"><b>${esc(x.titre)}</b><span>${esc(x.niveau)} · ${esc(x.theme)}</span></span></a>`).join("")}</div>`;
    return;
  }
  let etape = 0;
  const rendre = () => {
    const faites = c.etapes.slice(0, etape);
    const e = c.etapes[etape];
    contenu.innerHTML = `<p><a href="#/cas">← Cas cliniques</a></p><div class="fiche"><h1>${esc(c.titre)}</h1><p class="sous">${esc(c.niveau)} · ${esc(c.theme)}</p>
      <div class="section">${esc(c.presentation)}</div>
      ${faites.map((f) => `${f.info ? `<div class="section">${esc(f.info)}</div>` : ""}<p><b>${esc(f.question)}</b></p><div class="choix bon">✔ ${esc(f.options[f.bonne])}</div><p class="petit">${esc(f.explication)}</p>`).join("")}
      ${e ? `${e.info ? `<div class="section">${esc(e.info)}</div>` : ""}<p><b>${esc(e.question)}</b></p>${e.options.map((o, i) => `<button class="choix" data-i="${i}">${esc(o)}</button>`).join("")}<div id="expl"></div>`
          : `<div class="section ok"><h3>Conclusion</h3>${esc(c.conclusion)}</div><p class="petit">Source : ${esc(c.source)}</p>${D.pathoParId[String(c.pathologie)] ? `<a class="bouton" href="#/patho/${c.pathologie}">Voir la fiche</a>` : ""}`}</div>`;
    contenu.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => {
      const i = +b.dataset.i;
      contenu.querySelectorAll("[data-i]").forEach((x) => { x.disabled = true; if (+x.dataset.i === e.bonne) x.classList.add("bon"); });
      if (i !== e.bonne) b.classList.add("faux");
      $("#expl").innerHTML = `<p>${i === e.bonne ? "✅ <b>Bonne réponse.</b>" : "❌ <b>Pas tout à fait.</b>"} ${esc(e.explication)}</p><button class="bouton" id="suiv">Continuer</button>`;
      $("#suiv").addEventListener("click", () => { etape++; rendre(); });
    }));
  };
  rendre();
}

// ---------------------------------------------------------------------------
// À propos
// ---------------------------------------------------------------------------
function apropos() {
  contenu.innerHTML = `<div class="fiche"><h1>À propos de MédiGuide</h1>
    <p>Aide-mémoire clinique pour les professionnels de santé de la RDC : médicaments essentiels, pathologies, symptômes, dispensaire, protocoles d'urgence, scores et cas cliniques.</p>
    <p>Cette version web s'installe sur Windows, Mac ou tablette (bouton « Installer » ou menu du navigateur → « Installer MédiGuide »). Elle fonctionne hors connexion et se met à jour automatiquement dès que l'ordinateur est connecté.</p>
    <p><b>Données :</b> version ${esc(D.version)} du ${esc(D.dateMiseAJour || "")}.</p>
    <p class="petit">Sources principales : OMS (Liste des médicaments essentiels, PCIME, directives), MSF (Guide clinique et thérapeutique), programmes nationaux de la RDC. Cet outil ne remplace pas le jugement clinique ; en cas de doute, se référer aux protocoles nationaux et à la notice des produits.</p>
    <button class="bouton" id="majD">Vérifier les mises à jour</button> <span id="majTxt" class="petit"></span></div>`;
  $("#majD").addEventListener("click", async () => { $("#majTxt").textContent = "Vérification…"; try { await demarrer(); } catch { $("#majTxt").textContent = "Pas de connexion."; } });
}

// ---------------------------------------------------------------------------
// En-tête : recherche, poids, menu, installation, hors connexion
// ---------------------------------------------------------------------------
let tempo = null;
$("#champRecherche").addEventListener("input", (e) => {
  clearTimeout(tempo);
  tempo = setTimeout(() => { const q = e.target.value.trim(); if (D) location.hash = q ? "#/recherche/" + encodeURIComponent(q) : "#/accueil"; }, 220);
});
const cp = $("#champPoids");
cp.value = sto.get("poids", "");
cp.addEventListener("input", () => { sto.set("poids", cp.value.replace(/[^\d.,]/g, "")); if (D) router(); cp.focus(); });
$("#boutonMenu").addEventListener("click", () => $("#menu").classList.toggle("ouvert"));
let invite = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); invite = e; $("#boutonInstaller").hidden = false; });
$("#boutonInstaller").addEventListener("click", async () => { if (!invite) return; invite.prompt(); await invite.userChoice; invite = null; $("#boutonInstaller").hidden = true; });
if ("serviceWorker" in navigator) {
  // Une nouvelle version publiée remplace l'ancienne : on recharge une fois pour l'afficher tout de suite.
  const dejaControle = !!navigator.serviceWorker.controller;
  let recharge = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (dejaControle && !recharge) { recharge = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
}


// ---------------------------------------------------------------------------
// Courbes de croissance : OMS (0–5 ans) et Fenton (prématurés, 22–50 semaines)
// ---------------------------------------------------------------------------
const NORMES = {};
async function normes(nom) {
  if (!NORMES[nom]) NORMES[nom] = await fetch(`croissance_${nom}.json`).then((r) => r.json());
  return NORMES[nom];
}
function lmsA(t, x) {
  if (!t || !t.length || x < t[0][0] - 1e-9 || x > t[t.length - 1][0] + 1e-9) return null;
  let i = 0; while (i < t.length - 1 && t[i + 1][0] <= x + 1e-9) i++;
  const p = t[i]; if (i === t.length - 1 || Math.abs(p[0] - x) < 1e-9) return p;
  const q = t[i + 1], k = (x - p[0]) / (q[0] - p[0]);
  return [x, p[1] + k * (q[1] - p[1]), p[2] + k * (q[2] - p[2]), p[3] + k * (q[3] - p[3])];
}
const valZ = ([, L, M, S], z) => Math.abs(L) < 1e-9 ? M * Math.exp(S * z) : M * (1 + L * S * z) ** (1 / L);
function zScore(lms, x, restreint) {
  const [, L, M, S] = lms;
  const z = Math.abs(L) < 1e-9 ? Math.log(x / M) / S : ((x / M) ** L - 1) / (L * S);
  if (!restreint) return z;
  if (z > 3) { const s3 = valZ(lms, 3); return 3 + (x - s3) / (s3 - valZ(lms, 2)); }
  if (z < -3) { const s3 = valZ(lms, -3); return -3 + (x - s3) / (valZ(lms, -2) - s3); }
  return z;
}
function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989422804014327 * Math.exp(-z * z / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}
const texteCentile = (z) => { const p = phi(z) * 100; return p < 1 ? "< 1er percentile" : p > 99 ? "> 99e percentile" : `${Math.max(1, Math.floor(p))}e percentile`; };
const texteZ = (z) => (z >= 0 ? "+" : "−") + Math.abs(z).toFixed(1).replace(".", ",");
function interpOms(ind, z) {
  if (ind === "poidsAge") return z < -3 ? ["Insuffisance pondérale sévère", "danger"] : z < -2 ? ["Insuffisance pondérale", "attention"] : z > 2 ? ["Poids élevé pour l'âge : interpréter avec le poids pour la taille", "attention"] : ["Normal", "ok"];
  if (ind === "tailleAge") return z < -3 ? ["Retard de croissance sévère (malnutrition chronique)", "danger"] : z < -2 ? ["Retard de croissance (malnutrition chronique)", "attention"] : z > 3 ? ["Très grande taille : rechercher une cause endocrinienne", "attention"] : ["Normal", "ok"];
  if (ind === "pcAge") return z < -3 ? ["Microcéphalie sévère", "danger"] : z < -2 ? ["Microcéphalie : surveiller le développement", "attention"] : z > 3 ? ["Macrocéphalie sévère : rechercher une hydrocéphalie", "danger"] : z > 2 ? ["Macrocéphalie : surveiller (fontanelle, développement)", "attention"] : ["Normal", "ok"];
  return z < -3 ? ["Émaciation sévère (malnutrition aiguë sévère)", "danger"] : z < -2 ? ["Émaciation (malnutrition aiguë modérée)", "attention"] : z > 3 ? ["Obésité", "danger"] : z > 2 ? ["Surpoids", "attention"] : z > 1 ? ["Risque de surpoids", "ok"] : ["Normal", "ok"];
}
function interpFenton(ind, z) {
  const p = phi(z) * 100;
  if (ind === "pc") return p < 3 ? ["Périmètre crânien < 3e percentile : microcéphalie, rechercher une cause (infection congénitale, asphyxie)", "danger"] : p < 10 ? ["Petit périmètre crânien (< 10e percentile) : surveiller", "attention"] : p > 97 ? ["Périmètre crânien > 97e percentile : rechercher une hydrocéphalie (fontanelle, échographie)", "danger"] : p > 90 ? ["Grand périmètre crânien (> 90e percentile) : surveiller", "attention"] : ["Normal (entre le 10e et le 90e percentile)", "ok"];
  return p < 3 ? ["Très petit pour l'âge gestationnel (< 3e percentile) : retard de croissance sévère, risque d'hypoglycémie et d'hypothermie", "danger"] : p < 10 ? ["Petit pour l'âge gestationnel (< 10e percentile) : hypotrophie, surveiller glycémie, température et alimentation", "attention"] : p > 97 ? ["Très gros pour l'âge gestationnel (> 97e percentile) : rechercher un diabète maternel, surveiller la glycémie", "attention"] : p > 90 ? ["Gros pour l'âge gestationnel (> 90e percentile) : surveiller la glycémie", "attention"] : ["Eutrophe (entre le 10e et le 90e percentile)", "ok"];
}
function graphique(t, x, v, zl, coul) {
  const W = 560, H = 260, g = 40, b = 28;
  const x0 = t[0][0], x1 = t[t.length - 1][0];
  const ys = t.flatMap((p) => [valZ(p, zl[0]), valZ(p, zl[zl.length - 1])]).concat([v]);
  const y0 = Math.min(...ys) * 0.97, y1 = Math.max(...ys) * 1.03;
  const X = (a) => g + (a - x0) / (x1 - x0) * (W - g - 10), Y = (a) => H - b - (a - y0) / (y1 - y0) * (H - b - 10);
  const pas = Math.max(1, Math.floor(t.length / 120));
  const ligne = (z) => t.filter((_, i) => i % pas === 0 || i === t.length - 1).map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(valZ(p, z)).toFixed(1)}`).join("");
  const cl = (z) => Math.abs(z) < 0.01 ? "var(--ok)" : Math.abs(z) > 2.5 || Math.abs(z) > 1.8 && Math.abs(z) < 1.9 ? "var(--danger)" : "var(--attention)";
  const ticks = (a, c, n) => Array.from({ length: n + 1 }, (_, i) => a + (c - a) * i / n);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:640px;background:var(--surface);border-radius:12px;border:1px solid var(--bord)">
    ${ticks(y0, y1, 4).map((a) => `<line x1="${g}" x2="${W - 10}" y1="${Y(a)}" y2="${Y(a)}" stroke="var(--bord)"/><text x="${g - 4}" y="${Y(a) + 4}" font-size="10" text-anchor="end" fill="var(--texte2)">${fmt(a)}</text>`).join("")}
    ${ticks(x0, x1, 6).map((a) => `<text x="${X(a)}" y="${H - 10}" font-size="10" text-anchor="middle" fill="var(--texte2)">${fmt(a)}</text>`).join("")}
    ${zl.map((z) => `<path d="${ligne(z)}" fill="none" stroke="${cl(z)}" stroke-width="${Math.abs(z) < 0.01 ? 2 : 1.3}" opacity=".85"/>`).join("")}
    <circle cx="${X(x)}" cy="${Y(v)}" r="6" fill="${coul}" stroke="#fff" stroke-width="2"/></svg>`;
}
let etatCr = { mode: "oms", sexe: "garcon" };
async function croissance() {
  const [oms, fen] = await Promise.all([normes("oms"), normes("fenton")]);
  const champ = (k, l, u, aide, val = "") => `<label class="champ">${l}${u ? ` (${u})` : ""}<input id="c_${k}" inputmode="decimal" value="${esc(etatCr[k] ?? val)}">${aide ? `<span class="petit">${aide}</span>` : ""}</label>`;
  const puce = (k, v, l) => `<button class="puce${etatCr[k] === v ? " actif" : ""}" data-k="${k}" data-v="${v}">${l}</button>`;
  const fenton = etatCr.mode === "fenton";
  contenu.innerHTML = `<h1>📈 Courbes de croissance</h1><p class="sous">${fenton ? "Prématurés : courbes de Fenton (22 à 50 semaines d'âge post-menstruel)" : "Normes OMS, de la naissance à 5 ans"}</p>
    <div class="puces">${puce("mode", "oms", "Enfant 0–5 ans (OMS)")}${puce("mode", "fenton", "Prématuré (Fenton)")}</div>
    <div class="puces">${puce("sexe", "garcon", "Garçon")}${puce("sexe", "fille", "Fille")}</div>
    <div class="grille" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0 16px">
    ${fenton ? champ("sa", "Âge post-menstruel", "semaines", "22 à 50") + champ("j", "Jours en plus", "0–6", "") + champ("pg", "Poids", "g", "") + champ("lf", "Longueur", "cm", "") + champ("pcf", "Périmètre crânien", "cm", "")
             : champ("age", "Âge", "mois", "Ex. 7,5 pour 7 mois et demi") + champ("terme", "Terme de naissance (facultatif)", "SA", "Âge corrigé jusqu'à 24 mois") + champ("p", "Poids", "kg", "", sto.get("poids", "")) + champ("t", "Longueur ou taille", "cm", "Couché avant 2 ans") + champ("pc", "Périmètre crânien (facultatif)", "cm", "")}
    </div><div id="resCr"></div>
    <p class="petit">${fenton ? "Courbes : 3e, 10e, 50e, 90e et 97e percentiles. Source : Fenton TR et al., courbes de croissance des prématurés de 3e génération (2025), Université de Calgary, licence CC BY-NC-ND 4.0." : "Z-score : écart à la médiane de référence OMS (−2 à +2 : zone normale). Courbes −3, −2, 0, +2, +3. Source : OMS, Normes de croissance de l'enfant (2006)."}</p>`;
  contenu.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { etatCr[b.dataset.k] = b.dataset.v; croissance(); }));
  const calc = () => {
    contenu.querySelectorAll("input[id^=c_]").forEach((i) => (etatCr[i.id.slice(2)] = i.value));
    const n = (k, a, c) => { const v = nombre(etatCr[k]); return v != null && v >= a && v <= c ? v : null; };
    const res = [];
    if (fenton) {
      const sa = n("sa", 22, 50), j = n("j", 0, 6) || 0, age = sa != null ? Math.min(Math.floor(sa) + j / 7, 50) : null;
      const T = fen.indicateurs[etatCr.sexe];
      const aj = (ind, titre, u, v) => { if (age == null || v == null) return; const l = lmsA(T[ind], age); if (!l) return; const z = zScore(l, v, false); res.push({ titre, u, v, z, x: age, t: T[ind], i: interpFenton(ind, z), f: true, axe: "semaines" }); };
      aj("poids", "Poids", "g", n("pg", 200, 8000)); aj("longueur", "Longueur", "cm", n("lf", 20, 70)); aj("pc", "Périmètre crânien", "cm", n("pcf", 15, 50));
    } else {
      const am = n("age", 0, 60), sa = n("terme", 22, 42);
      const ac = am != null && sa != null && sa < 37 && am < 24 ? Math.max(am - (40 - sa) * 7 / 30.4375, 0) : am;
      const T = oms.indicateurs[etatCr.sexe], p = n("p", 0.3, 60), h = n("t", 30, 130), c = n("pc", 20, 60);
      const aj = (ind, titre, u, axe, x, v, r) => { if (x == null || v == null || !T[ind]) return; const l = lmsA(T[ind], x); if (!l) return; const z = zScore(l, v, r); res.push({ titre, u, v, z, x, t: T[ind], i: interpOms(ind, z), axe }); };
      aj("poidsAge", "Poids pour l'âge", "kg", "âge (mois)", ac, p, true);
      aj("tailleAge", "Taille pour l'âge", "cm", "âge (mois)", ac, h, false);
      if (ac != null && ac < 24) aj("poidsTaille02", "Poids pour la longueur", "kg", "longueur (cm)", h, p, true); else aj("poidsTaille25", "Poids pour la taille", "kg", "taille (cm)", h, p, true);
      if (p != null && h != null) aj("imcAge", "IMC pour l'âge", "kg/m²", "âge (mois)", ac, p / (h / 100) ** 2, true);
      aj("pcAge", "Périmètre crânien pour l'âge", "cm", "âge (mois)", ac, c, false);
      if (ac != null && am != null && Math.abs(ac - am) > 0.01) res.unshift({ info: `Âge corrigé utilisé : ${fmt(ac)} mois` });
    }
    $("#resCr").innerHTML = res.length ? res.map((r) => r.info ? `<p><b style="color:var(--primaire)">${r.info}</b></p>` : `<div class="fiche" style="margin:14px 0">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${r.titre} : ${fmt(r.v)} ${r.u}</b><span class="badge" style="color:#fff;background:${COUL[r.i[1]]}">${r.f ? texteCentile(r.z) : "z = " + texteZ(r.z)}</span></div>
        <div style="color:${COUL[r.i[1]]};font-weight:600;margin:6px 0">${esc(r.i[0])}</div>
        ${graphique(r.t, r.x, r.v, r.f ? [-1.8808, -1.2816, 0, 1.2816, 1.8808] : [-3, -2, 0, 2, 3], COUL[r.i[1]])}
        <div class="petit">${r.f ? `z = ${texteZ(r.z)} · ` : ""}axe horizontal : ${r.axe}</div></div>`).join("")
      : `<p class="petit">Saisissez le sexe, l'âge et au moins une mesure.</p>`;
  };
  contenu.querySelectorAll("input[id^=c_]").forEach((i) => i.addEventListener("input", calc));
  calc();
}

// ---------------------------------------------------------------------------
// Partogramme (modèle de la fiche nationale RDC : phase active à partir de 4 cm, zones verte, jaune et rouge)
// ---------------------------------------------------------------------------
const PARTO_CLE = "partogramme";
const partoEtat = () => sto.get(PARTO_CLE, { nom: "", debut: "", obs: [] });
const minutes = (h) => { const m = /^(\d{1,2})[:hH.](\d{2})$/.exec(String(h || "").trim()); return m ? +m[1] * 60 + +m[2] : null; };
function partoHeures(e, o) { // heures écoulées depuis le début de la phase active (passage de minuit géré)
  const d = minutes(e.debut), t = minutes(o.heure); if (d == null || t == null) return null;
  return ((t - d + 1440) % 1440) / 60;
}
function partoZone(e, x, dil) {
  const prem = e.obs.map((o) => ({ x: partoHeures(e, o), d: nombre(o.dil) })).filter((o) => o.x != null && o.d != null).sort((a, b) => a.x - b.x)[0];
  if (!prem || x == null || dil == null) return null;
  const d0 = Math.min(Math.max(prem.d, 4), 10), t = x - prem.x;
  return dil >= 10 || dil >= d0 + t ? "verte" : dil >= d0 + t - 4 ? "jaune" : "rouge";
}
function partoGraphe(e) {
  const W = 640, H = 300, g = 46, dr = 12, haut = 14, bas = 40, X = (h) => g + (h / 14) * (W - g - dr), Y = (c) => haut + ((10 - c) / 6) * (H - haut - bas);
  const obs = e.obs.map((o) => ({ ...o, x: partoHeures(e, o), d: nombre(o.dil) })).filter((o) => o.x != null && o.d != null).sort((a, b) => a.x - b.x);
  const d0 = obs.length ? Math.min(Math.max(obs[0].d, 4), 10) : 4, x0 = obs.length ? obs[0].x : 0;
  const A = (c) => x0 + (c - d0), B = (c) => x0 + 4 + (c - d0); // heure sur la ligne d'alerte et sur la ligne d'action pour une dilatation c
  const P = (pts, c) => `<polygon points="${pts.map(([h, c2]) => `${X(h)},${Y(c2)}`).join(" ")}" fill="${c}"/>`;
  const zones = P([[0, 4], [0, 10], [A(10), 10], [A(d0), d0], [A(d0), 4]], "#2E7D3226")
    + P([[A(d0), 4], [A(d0), d0], [A(10), 10], [B(10), 10], [B(d0), d0], [B(d0), 4]], "#F9A82538")
    + P([[B(d0), 4], [B(d0), d0], [B(10), 10], [30, 10], [30, 4]], "#C628282E");
  let grille = "";
  for (let h = 0; h <= 14; h++) grille += `<line x1="${X(h)}" y1="${Y(10)}" x2="${X(h)}" y2="${Y(4)}" stroke="var(--bord)"/><text x="${X(h)}" y="${Y(4) + 16}" font-size="11" text-anchor="middle" fill="var(--texte2)">${h}</text>`;
  for (let c = 4; c <= 10; c++) grille += `<line x1="${X(0)}" y1="${Y(c)}" x2="${X(14)}" y2="${Y(c)}" stroke="var(--bord)"/><text x="${g - 8}" y="${Y(c) + 4}" font-size="11" text-anchor="end" fill="var(--texte2)">${c}</text>`;
  const L = (f, c, t) => `<line x1="${X(f(d0))}" y1="${Y(d0)}" x2="${X(f(10))}" y2="${Y(10)}" stroke="${c}" stroke-width="2.5"/>${f(10) <= 14 ? `<text x="${X(f(10)) + 4}" y="${Y(10) + 12}" font-size="11" fill="${c}" font-weight="700">${t}</text>` : ""}`;
  const coul = { verte: "#2E7D32", jaune: "#F9A825", rouge: "#C62828" };
  const pts = obs.map((o) => `<circle cx="${X(o.x)}" cy="${Y(Math.min(o.d, 10))}" r="5" fill="${coul[partoZone(e, o.x, o.d)] || "var(--primaire)"}" stroke="#fff" stroke-width="1.5"/>`).join("");
  const trace = obs.length > 1 ? `<polyline points="${obs.map((o) => `${X(o.x)},${Y(Math.min(o.d, 10))}`).join(" ")}" fill="none" stroke="var(--texte)" stroke-width="1.5"/>` : "";
  const id = "cp" + Math.random().toString(36).slice(2, 7);
  return `<svg viewBox="0 0 ${W} ${H}" class="parto-svg" role="img" aria-label="Courbe de dilatation">
    <defs><clipPath id="${id}"><rect x="${X(0)}" y="${Y(10)}" width="${X(14) - X(0)}" height="${Y(4) - Y(10)}"/></clipPath></defs>
    <g clip-path="url(#${id})">${zones}${L(A, "#F57F17", "Alerte")}${L(B, "#C62828", "Action")}</g>${grille}${trace}${pts}
    <text x="${(W + g) / 2}" y="${H - 6}" font-size="12" text-anchor="middle" fill="var(--texte2)">Heures depuis le début de la phase active</text>
    <text x="12" y="${(H - bas + haut) / 2}" font-size="12" text-anchor="middle" fill="var(--texte2)" transform="rotate(-90 12 ${(H - bas + haut) / 2})">Dilatation (cm)</text></svg>`;
}
function partoBcf(e) {
  const W = 640, H = 150, g = 46, dr = 12, haut = 10, bas = 22, X = (h) => g + (Math.min(h, 14) / 14) * (W - g - dr), Y = (b) => haut + ((180 - Math.max(80, Math.min(b, 200))) / 100) * (H - haut - bas);
  const obs = e.obs.map((o) => ({ x: partoHeures(e, o), b: nombre(o.bcf) })).filter((o) => o.x != null && o.b != null).sort((a, b) => a.x - b.x);
  let grille = `<rect x="${X(0)}" y="${Y(160)}" width="${X(14) - X(0)}" height="${Y(110) - Y(160)}" fill="#2E7D3218"/>`;
  for (const b of [100, 110, 140, 160, 180]) grille += `<line x1="${X(0)}" y1="${Y(b)}" x2="${X(14)}" y2="${Y(b)}" stroke="var(--bord)" stroke-width="${b === 110 || b === 160 ? 1.6 : 1}"/><text x="${g - 8}" y="${Y(b) + 4}" font-size="11" text-anchor="end" fill="var(--texte2)">${b}</text>`;
  for (let h = 0; h <= 14; h++) grille += `<line x1="${X(h)}" y1="${Y(180)}" x2="${X(h)}" y2="${Y(80)}" stroke="var(--bord)" stroke-width=".6"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="parto-svg" role="img" aria-label="Bruits du cœur fœtal">${grille}
    ${obs.length > 1 ? `<polyline points="${obs.map((o) => `${X(o.x)},${Y(o.b)}`).join(" ")}" fill="none" stroke="var(--texte)" stroke-width="1.5"/>` : ""}
    ${obs.map((o) => `<circle cx="${X(o.x)}" cy="${Y(o.b)}" r="4" fill="${o.b < 110 || o.b > 160 ? "#C62828" : "#2E7D32"}"/>`).join("")}
    <text x="${g}" y="${H - 4}" font-size="11" fill="var(--texte2)">BCF (battements/min) — zone verte : 110 à 160</text></svg>`;
}
function partoAlertes(e) {
  const al = [], obs = e.obs.map((o) => ({ ...o, x: partoHeures(e, o) })).sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
  const der = [...obs].reverse().find((o) => nombre(o.dil) != null);
  if (der) {
    const z = partoZone(e, der.x, nombre(der.dil));
    if (z === "verte") al.push(["ok", "Zone verte : la dilatation progresse normalement. Poursuivre la surveillance."]);
    if (z === "jaune") al.push(["attention", "Zone jaune : la ligne d'alerte est franchie (progression plus lente que 1 cm/h). Rechercher la cause (contractions insuffisantes, vessie pleine, position, disproportion), réévaluer dans l'heure ; au centre de santé : référer maintenant vers l'hôpital."]);
    if (z === "rouge") al.push(["danger", "Zone rouge : la ligne d'action est franchie. Décision médicale immédiate : examen complet, recherche d'une disproportion ; ocytocine seulement sans obstacle ni utérus cicatriciel ; sinon césarienne."]);
  }
  for (const o of obs) {
    const t = o.heure ? `${o.heure} : ` : "", b = nombre(o.bcf), p = nombre(o.pouls), te = nombre(o.temp), [s, d] = String(o.ta || "").split("/").map(nombre);
    if (b != null && (b < 110 || b > 160)) al.push(["danger", `${t}BCF à ${b}/min : anomalie du rythme cardiaque fœtal (normal 110 à 160). Décubitus latéral gauche, perfusion, arrêter l'ocytocine, réécouter après la contraction ; persistance : extraction rapide.`]);
    if (o.liq === "M") al.push(["attention", `${t}liquide méconial : surveiller les BCF de près, préparer la réanimation du nouveau-né.`]);
    if (o.liq === "S") al.push(["danger", `${t}liquide teinté de sang : rechercher un décollement placentaire ou une rupture utérine.`]);
    if (te != null && te >= 38) al.push(["danger", `${t}température ${te} °C : infection (chorioamniotite ?) : antibiotiques, voir la fiche Accouchement.`]);
    if (p != null && p > 100) al.push(["attention", `${t}pouls à ${p}/min : rechercher une hémorragie, une infection, une déshydratation.`]);
    if ((s != null && s >= 140) || (d != null && d >= 90)) al.push(["danger", `${t}TA ${o.ta} : rechercher une pré-éclampsie (protéinurie, signes de gravité).`]);
    if (nombre(o.cu) != null && nombre(o.cu) > 5) al.push(["attention", `${t}${o.cu} contractions en 10 min : hypercinésie (si ocytocine : la réduire ou l'arrêter).`]);
  }
  return al;
}
function partogramme() {
  const e = partoEtat();
  const sauver = () => sto.set(PARTO_CLE, e);
  const LIQ = { "": "—", I: "I : membranes intactes", C: "C : liquide clair", M: "M : méconial", S: "S : teinté de sang", A: "A : absent" };
  const ENG = { "": "—", M: "M : mobile", A: "A : amorcé", F: "F : fixé", E: "E : engagé", D: "D : descendu (dégagement)" };
  const al = partoAlertes(e);
  const obs = e.obs.map((o, i) => ({ ...o, i, x: partoHeures(e, o) })).sort((a, b) => (a.x ?? 99) - (b.x ?? 99));
  contenu.innerHTML = `<div class="fiche parto">
    <h1>🤰 Partogramme</h1><p class="sous">Surveillance de la phase active du travail, sur le modèle de la fiche nationale de la RDC : phase active à partir de 4 cm, zones verte, jaune et rouge</p>
    <div class="grille parto-ident" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:0 16px">
      <label class="champ">Patiente (nom ou n° de dossier)<input id="p_nom" value="${esc(e.nom)}"><span class="petit">Enregistré seulement sur cet appareil</span></label>
      <label class="champ">Début de la phase active (heure)<input id="p_debut" placeholder="ex. 08:30" value="${esc(e.debut)}"><span class="petit">Heure du 1er toucher à 4 cm ou plus</span></label>
    </div>
    ${al.length ? `<div class="parto-alertes">${al.map(([n, t]) => `<div class="parto-al" style="border-color:${COUL[n]};color:${COUL[n]}">${esc(t)}</div>`).join("")}</div>` : ""}
    <h3>Dilatation du col</h3>${partoGraphe(e)}
    <p class="petit">La ligne d'alerte part du premier toucher de la phase active et suit une progression de 1 cm par heure ; la ligne d'action est 4 heures à sa droite. Points : vert = zone verte, jaune = entre les deux lignes, rouge = au-delà de la ligne d'action.</p>
    <h3>Bruits du cœur fœtal</h3>${partoBcf(e)}
    <h3>Observations</h3>
    <div class="parto-table"><table><thead><tr><th>Heure</th><th>Dilat. (cm)</th><th>Engag.</th><th>BCF</th><th>CU /10 min</th><th>Durée (s)</th><th>Liquide</th><th>Pouls</th><th>TA</th><th>T °C</th><th>Diurèse (ml)</th><th>Ocytocine, médicaments</th><th class="no-imp"></th></tr></thead><tbody>
    ${obs.map((o) => `<tr><td>${esc(o.heure)}${o.x != null ? `<div class="petit">H+${fmt(o.x)}</div>` : ""}</td><td>${esc(o.dil)}</td><td>${esc(o.eng || "")}</td><td>${esc(o.bcf)}</td><td>${esc(o.cu)}</td><td>${esc(o.duree)}</td><td>${esc(o.liq || "")}</td><td>${esc(o.pouls)}</td><td>${esc(o.ta)}</td><td>${esc(o.temp)}</td><td>${esc(o.diur)}</td><td>${esc(o.med)}</td><td class="no-imp"><button class="puce" data-suppr="${o.i}" title="Supprimer">✕</button></td></tr>`).join("") || `<tr><td colspan="13" class="petit">Aucune observation. Ajoutez la première ci-dessous.</td></tr>`}
    </tbody></table></div>
    <div class="no-imp">
    <h3>Ajouter une observation</h3>
    <div class="grille" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:0 12px">
      <label class="champ">Heure<input id="o_heure" placeholder="ex. 10:30"></label>
      <label class="champ">Dilatation (cm)<input id="o_dil" inputmode="decimal"><span class="petit">Toutes les 4 h</span></label>
      <label class="champ">Engagement<select id="o_eng">${Object.entries(ENG).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="champ">BCF (/min)<input id="o_bcf" inputmode="numeric"><span class="petit">Toutes les 30 min</span></label>
      <label class="champ">Contractions en 10 min<input id="o_cu" inputmode="numeric"><span class="petit">Toutes les 30 min</span></label>
      <label class="champ">Durée des contractions (s)<input id="o_duree" inputmode="numeric"></label>
      <label class="champ">Liquide amniotique<select id="o_liq">${Object.entries(LIQ).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="champ">Pouls (/min)<input id="o_pouls" inputmode="numeric"><span class="petit">Toutes les 30 min</span></label>
      <label class="champ">TA (ex. 120/80)<input id="o_ta"><span class="petit">Toutes les 4 h</span></label>
      <label class="champ">Température (°C)<input id="o_temp" inputmode="decimal"><span class="petit">Toutes les 2 à 4 h</span></label>
      <label class="champ">Diurèse (ml)<input id="o_diur" inputmode="numeric"></label>
      <label class="champ">Ocytocine, médicaments, perfusion<input id="o_med"></label>
    </div>
    <div class="puces"><button class="puce actif" id="p_ajout">＋ Ajouter</button><button class="puce" id="p_imp">🖨️ Imprimer</button><button class="puce" id="p_neuf">Nouvelle patiente</button></div>
    </div>
    <p class="petit">Outil d'aide : il ne remplace ni la fiche officielle du dossier ni le jugement clinique. Interprétation des zones selon la règle de l'OMS (ligne d'alerte à 1 cm/h, ligne d'action 4 h plus loin). Voir aussi <a href="#/patho/264">Accouchement normal et surveillance du travail</a> et <a href="#/rep/partogramme-rdc">Partogramme national : mode d'emploi</a>.</p>
    </div>`;
  $("#p_nom").addEventListener("change", (ev) => { e.nom = ev.target.value; sauver(); });
  $("#p_debut").addEventListener("change", (ev) => { e.debut = ev.target.value.trim(); sauver(); partogramme(); });
  $("#p_ajout").addEventListener("click", () => {
    const o = {}; ["heure", "dil", "eng", "bcf", "cu", "duree", "liq", "pouls", "ta", "temp", "diur", "med"].forEach((k) => (o[k] = $("#o_" + k).value.trim()));
    if (minutes(o.heure) == null) { alert("Indiquez l'heure de l'observation (ex. 10:30)."); return; }
    if (!e.debut) e.debut = o.heure;
    e.obs.push(o); sauver(); partogramme();
  });
  contenu.querySelectorAll("[data-suppr]").forEach((b) => b.addEventListener("click", () => { e.obs.splice(+b.dataset.suppr, 1); sauver(); partogramme(); }));
  $("#p_imp").addEventListener("click", () => window.print());
  $("#p_neuf").addEventListener("click", () => { if (confirm("Effacer ce partogramme et commencer une nouvelle patiente ?")) { sto.set(PARTO_CLE, { nom: "", debut: "", obs: [] }); partogramme(); } });
}

// ---------------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------------
function quiz(_r, theme, sous) {
  if (theme === "images") return quizImages(sous);
  const themes = D.themesQuiz || [];
  const th = themes.find((t) => t.id === theme);
  if (!theme) {
    const meilleur = sto.get("quiz-scores", {});
    contenu.innerHTML = `<h1>❓ Quiz</h1><p class="sous">${(D.quiz || []).length} questions pour réviser, par thème</p>
      <div class="grille"><a class="tuile" href="#/quiz/tout"><span class="ico" style="background:#00695C22">🎲</span><b>Tous les thèmes</b><span class="petit">10 questions au hasard</span></a>
      <a class="tuile" href="#/quiz/images/tout"><span class="ico" style="background:#4527A022">🖼️</span><b>Quiz d'images</b><span class="petit">ECG, radios, lames… ${((D.quizImages || {}).questions || []).length} images${meilleur["images-tout"] != null ? ` · meilleur score ${meilleur["images-tout"]} %` : ""}</span></a>
      ${((D.quizImages || {}).groupes || []).map((g) => `<a class="tuile" href="#/quiz/images/${encodeURIComponent(g.id)}"><span class="ico" style="background:#4527A022">🖼️</span><b>Images : ${esc(g.nom)}</b><span class="petit">${D.quizImages.questions.filter((q) => q.groupe === g.id).length} images</span></a>`).join("")}
      ${themes.map((t) => { const n = D.quiz.filter((q) => q.theme === t.id).length; return n ? `<a class="tuile" href="#/quiz/${encodeURIComponent(t.id)}"><span class="ico" style="background:${esc(t.couleur)}22">${esc(t.icone)}</span><b>${esc(t.nom)}</b><span class="petit">${n} questions${meilleur[t.id] != null ? ` · meilleur score ${meilleur[t.id]} %` : ""}</span></a>` : ""; }).join("")}</div>`;
    return;
  }
  const qs = (theme === "tout" ? D.quiz : D.quiz.filter((q) => q.theme === theme)).map((q) => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 10);
  let i = 0, bons = 0;
  const rendre = () => {
    const q = qs[i];
    if (!q) {
      const pc = Math.round(bons / qs.length * 100);
      const m = sto.get("quiz-scores", {}); if (m[theme] == null || pc > m[theme]) { m[theme] = pc; sto.set("quiz-scores", m); }
      contenu.innerHTML = `<p><a href="#/quiz">← Quiz</a></p><div class="fiche" style="text-align:center"><h1>${pc >= 80 ? "🏆" : pc >= 50 ? "👍" : "📚"} ${bons} / ${qs.length}</h1>
        <p>${pc >= 80 ? "Excellent !" : pc >= 50 ? "Bien, continuez à réviser." : "Relisez les fiches de ce thème et réessayez."}</p>
        <button class="bouton" id="rejouer">Rejouer</button> <a class="bouton second" href="#/quiz">Autres thèmes</a></div>`;
      $("#rejouer").addEventListener("click", () => quiz(_r, theme));
      return;
    }
    const p = D.pathoParId[String(q.pathologie)];
    contenu.innerHTML = `<p><a href="#/quiz">← Quiz</a> · ${esc(th?.nom || "Tous les thèmes")}</p><div class="fiche">
      <div class="petit">Question ${i + 1} / ${qs.length} · score ${bons}</div><h2 style="margin-top:8px">${esc(q.question)}</h2>
      ${q.options.map((o, k) => `<button class="choix" data-i="${k}">${esc(o)}</button>`).join("")}<div id="expl"></div></div>`;
    contenu.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => {
      const k = +b.dataset.i;
      contenu.querySelectorAll("[data-i]").forEach((x) => { x.disabled = true; if (+x.dataset.i === q.bonne) x.classList.add("bon"); });
      if (k === q.bonne) bons++; else b.classList.add("faux");
      $("#expl").innerHTML = `<p>${k === q.bonne ? "✅ <b>Bonne réponse.</b>" : "❌ <b>Pas tout à fait.</b>"} ${esc(q.explication)}</p>
        ${p ? `<p class="petit"><a href="#/patho/${p.id}">Revoir la fiche « ${esc(p.nom)} »</a></p>` : ""}<button class="bouton" id="suiv">${i + 1 < qs.length ? "Question suivante" : "Voir le résultat"}</button>`;
      $("#suiv").addEventListener("click", () => { i++; rendre(); });
    }));
  };
  rendre();
}

demarrer();
