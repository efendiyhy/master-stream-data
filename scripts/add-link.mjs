// Tambah film dari link X ke data.json (dipanggil GitHub Actions, mis. dari Shortcut iPhone).
// Logikanya sama dengan web master-stream (auto.js): fxtwitter -> judul -> IMDb/iTunes/Wikipedia/TVMaze.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const GENRE_ALIAS = { action: ["Aksi"], adventure: ["Petualangan"], animation: ["Animasi"], comedy: ["Komedi"], crime: ["Kriminal"], documentary: ["Dokumenter"],
  drama: ["Drama"], family: ["Keluarga"], fantasy: ["Fantasi"], history: ["Sejarah"], horror: ["Horor"], music: ["Musikal"], musical: ["Musikal"], mystery: ["Misteri"],
  romance: ["Romantis"], thriller: ["Thriller"], "science fiction": ["Sci-Fi"], "sci-fi": ["Sci-Fi"], war: ["Perang"], western: ["Western"], biography: ["Biografi"],
  sport: ["Olahraga"], "action & adventure": ["Aksi", "Petualangan"] };
const GENRE_WORDS = [["horor|horror", "Horor"], ["komedi|comedy", "Komedi"], ["aksi|laga|action", "Aksi"], ["romantis|romance|percintaan", "Romantis"], ["thriller|ketegangan", "Thriller"],
  ["fiksi ilmiah|science fiction", "Sci-Fi"], ["animasi|animated|animation", "Animasi"], ["dokumenter|documentary", "Dokumenter"], ["petualangan|adventure", "Petualangan"],
  ["fantasi|fantasy", "Fantasi"], ["misteri|mystery", "Misteri"], ["kriminal|crime", "Kriminal"], ["perang|war", "Perang"], ["keluarga|family", "Keluarga"],
  ["sejarah|historical|biografi|biographical", "Sejarah"], ["drama", "Drama"]];
const COUNTRY_WORDS = [["indonesia", "Indonesia"], ["malaysia", "Malaysia"], ["korea", "Korea Selatan"], ["jepang|japan", "Jepang"], ["thailand|thai", "Thailand"], ["india", "India"],
  ["tiongkok|cina|china|chinese", "Tiongkok"], ["hong kong", "Hong Kong"], ["amerika|american", "Amerika Serikat"], ["inggris|british", "Inggris"], ["filipina|philippine", "Filipina"],
  ["singapura|singapore", "Singapura"], ["prancis|french", "Prancis"], ["jerman|german", "Jerman"], ["australia", "Australia"]];
const CODES = { ID: "Indonesia", US: "Amerika Serikat", KR: "Korea Selatan", MY: "Malaysia", GB: "Inggris", JP: "Jepang", TH: "Thailand", CN: "Tiongkok", IN: "India", HK: "Hong Kong", TW: "Taiwan", FR: "Prancis", DE: "Jerman", ES: "Spanyol", IT: "Italia", AU: "Australia", CA: "Kanada", PH: "Filipina", SG: "Singapura" };
const UA = { "User-Agent": "Mozilla/5.0 (master-stream-bot)" };

export const tweetId = (u) => (/status(?:es)?\/(\d+)/.exec(u || "") || [])[1];
export function guessTitle(text) {
  const t = String(text || "").replace(/https?:\/\/\S+/g, " ").replace(/[#@]\S+/g, " ").replace(/[\u{1F300}-\u{1FAFF}☀-➿️]/gu, " ");
  const lines = t.split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return { title: "", year: null };
  let l = lines[0].replace(/\s+[-–—]\s*\((?!\s*(?:19|20)\d{2}\s*\))[^)]*\)/g, "").replace(/^\s*(?:nonton|download|streaming)\s+(?:film\s+)?/i, "").replace(/\s*(?:[|•]|\b(?:sub\s*indo|subtitle|nonton|full\s*movie|download)\b).*$/i, ""), year = null;
  const m = /\((\d{4})\)|\b(19\d{2}|20\d{2})\b/.exec(l);
  if (m) { year = parseInt(m[1] || m[2], 10); l = l.slice(0, m.index) + " " + l.slice(m.index + m[0].length); }
  l = l.replace(/[“”"']/g, "").replace(/\s+/g, " ").replace(/^[\s\-|:.,()\[\]]+|[\s\-|:.,()\[\]]+$/g, "");
  if (l.includes("(") && !l.includes(")")) l += ")"; // pangkas ujung tadi ikut membuang ")" penutup
  return { title: l.slice(0, 90), year };
}
const toks = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !["the", "film", "movie"].includes(w));
export function sim(a, b) {
  const A = [...new Set(toks(a))], B = [...new Set(toks(b))];
  if (!A.length || !B.length) return { dice: 0, contain: 0, min: 0 };
  const inter = A.filter((w) => B.includes(w)).length;
  return { dice: (2 * inter) / (A.length + B.length), contain: inter / Math.min(A.length, B.length), min: Math.min(A.length, B.length) };
}
export const yearOk = (a, b) => !a || !b || Math.abs(a - b) <= 1;
function score(q, qy, title, y) {
  const s = sim(q, title);
  if (!(s.dice >= 0.6 || (s.contain >= 0.99 && s.min >= 2 && yearOk(qy, y)))) return 0;
  return s.dice + (qy && y && Math.abs(qy - y) <= 1 ? 0.3 : 0) + (yearOk(qy, y) ? 0 : -0.5);
}
const num = (v) => parseInt(String(v || "").slice(0, 4), 10) || null;
const first = (t) => String(t || "").replace(/\s+/g, " ").slice(0, 220).toLowerCase();
const clip = (t, n = 700) => { t = String(t || "").trim(); if (t.length <= n) return t; const c = t.slice(0, n), k = c.lastIndexOf(". "); return k > n * 0.5 ? c.slice(0, k + 1) : c.replace(/\s+\S*$/, "") + "…"; };
async function getJson(url) { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
const best = (list, fn) => list.reduce((b, x) => { const s = fn(x); return s > b.s ? { s, x } : b; }, { s: 0, x: null });

export function lookup(query, qy, genres) {
  const have = Object.fromEntries(genres.map((g) => [g.toLowerCase(), g]));
  const mapG = (names) => [...new Set((names || []).flatMap((n) => GENRE_ALIAS[String(n).toLowerCase()] || [n]).map((g) => have[String(g).toLowerCase()]).filter(Boolean))];
  const inferG = (t) => mapG(GENRE_WORDS.filter(([p]) => new RegExp(`\\b(?:${p})\\b`).test(first(t))).map((x) => x[1])).slice(0, 3);
  const inferC = (t) => (COUNTRY_WORDS.find(([p]) => new RegExp(`\\b(?:${p})\\b`).test(first(t))) || [, ""])[1];
  const src = {
    async imdb() {
      const q = query.toLowerCase(), d = await getJson(`https://v3.sg.media-imdb.com/suggestion/${/[a-z0-9]/.test(q[0]) ? q[0] : "a"}/${encodeURIComponent(q)}.json`);
      const b = best((d.d || []).filter((x) => x.i?.imageUrl && ["movie", "tvMovie", "tvSeries", "tvMiniSeries", "video"].includes(x.qid)), (x) => score(query, qy, x.l, x.y));
      return b.x && { title: b.x.l, year: b.x.y, score: b.s, poster: b.x.i.imageUrl };
    },
    async itunes() {
      const d = await getJson(`https://itunes.apple.com/search?media=movie&entity=movie&limit=10&country=ID&term=${encodeURIComponent(query)}`);
      const b = best(d.results || [], (x) => score(query, qy, x.trackName, num(x.releaseDate)));
      return b.x && { title: b.x.trackName, year: num(b.x.releaseDate), score: b.s, poster: (b.x.artworkUrl100 || "").replace(/\/\d+x\d+(bb)?\.(jpg|png)/, "/600x900bb.jpg"),
        synopsis: clip(b.x.longDescription || b.x.shortDescription), genres: mapG([b.x.primaryGenreName]) };
    },
    async tvmaze() {
      const d = await getJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`);
      const b = best(d.map((x) => x.show), (x) => score(query, qy, x.name, num(x.premiered)));
      const s = b.x; return s && { title: s.name, year: num(s.premiered), score: b.s, poster: (s.image?.original || s.image?.medium || "").replace("http:", "https:"),
        synopsis: clip((s.summary || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ")), genres: mapG(s.genres), country: CODES[(s.network || s.webChannel)?.country?.code] || "", rating: Math.round((s.rating?.average || 0) * 10) / 10 };
    },
  };
  const wiki = (lang) => async () => {
    const d = await getJson(`https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + " film")}&gsrlimit=5&prop=extracts|pageimages&exintro=1&explaintext=1&exlimit=5&piprop=thumbnail&pithumbsize=500&format=json&origin=*`);
    const pages = Object.values(d.query?.pages || {}).filter((p) => p.extract && /\b(film|movie|serial|series|sinetron|drama)\b/i.test(first(p.extract)));
    const yr = (p) => { const m = /\(.*?((?:19|20)\d{2}).*?\)/.exec(p.title) || /\b((?:19|20)\d{2})\b/.exec(first(p.extract)); return m ? +m[1] : null; };
    const name = (p) => p.title.replace(/\s*\(.*?\)\s*$/, "");
    const b = best(pages, (p) => score(query, qy, name(p), yr(p))), p = b.x, th = p?.thumbnail;
    return p && { title: name(p), year: yr(p), score: b.s, poster: th && th.height > th.width * 1.15 && !/\.svg/i.test(th.source) ? th.source : "",
      synopsis: clip(p.extract), genres: inferG(p.extract), country: inferC(p.extract) };
  };
  return Promise.all([src.imdb(), src.itunes(), wiki("id")(), wiki("en")(), src.tvmaze()].map((p) => p.catch(() => null))).then(([IM, IT, WI, WE, TV]) => {
    const pick = (order, k) => order.map((x) => x?.[k]).find((v) => (Array.isArray(v) ? v.length : v)) ?? (k === "genres" ? [] : "");
    const all = [IM, IT, TV, WI, WE];
    if (!all.some(Boolean)) return null;
    return { title: pick(all, "title"), year: pick(all, "year") || null, poster: pick(all, "poster"), synopsis: pick([WI, IT, WE, TV], "synopsis"),
      genres: pick([IT, TV, WI, WE], "genres"), country: pick([TV, WI, WE], "country"), rating: pick([TV], "rating") || 0 };
  });
}

const allIds = (f) => [f.link, ...(f.alt || []), ...(f.episodes || []).map((e) => e.link)].map(tweetId).filter(Boolean);
/** Film yang judulnya sama (dan tahun tidak bertentangan) dengan salah satu nama di names. */
export function sameTitle(films, names, year) {
  return films.find((f) => names.some((n) => sim(n, f.name).dice >= 0.9 && yearOk(year, f.year))); // hanya yang hampir persis: "X" bukan "X 2"
}

/** opts.alt: judul sama dijadikan "sumber 2" (film.alt); kalau tidak, dilewati. Link yang sama selalu dilewati. */
export async function addLink(data, link, opts = {}) {
  const tid = tweetId(link);
  if (!tid) return "bukan link status X";
  if (data.films.some((f) => allIds(f).includes(tid))) return "sudah ada (link sama)";
  const tw = (await getJson(`https://api.fxtwitter.com/status/${tid}`)).tweet || {};
  const vids = (tw.media?.videos || []);
  if (!vids.length) return "postingan tanpa video";
  const hd = vids.some((v) => (v.width || 0) >= 1280 || (v.height || 0) >= 720);
  const g = guessTitle(tw.text), title = g.title || `Tanpa judul ${tid}`; // shortcut: tidak bisa bertanya judul di latar belakang, ganti manual di web
  const dup = (names, year) => {
    const f = g.title && sameTitle(data.films, names, year);
    if (!f) return null;
    if (!opts.alt) return "judul sama, dilewati: " + f.name;
    (f.alt ||= []).push(link);
    return "sumber 2: " + f.name;
  };
  const d1 = dup([title], g.year); if (d1) return d1;
  const r = g.title ? await lookup(g.title, g.year, data.genres) : null;
  const sm = r ? sim(title, r.title) : null, official = r && (sm.dice >= 0.85 || (sm.contain >= 0.99 && sm.min >= 2));
  const d2 = official && dup([r.title], r.year || g.year); if (d2) return d2;
  const genres = r ? [...r.genres] : [];
  if (hd) { if (!data.genres.includes("HD")) data.genres.push("HD"); genres.push("HD"); }
  data.films.push({ id: "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), link, name: official ? r.title : title, type: "film",
    year: r?.year || g.year || null, country: r?.country || "", genres, poster: r?.poster || "", synopsis: r?.synopsis || "", rating: r?.rating || 0, votes: 0,
    popular: false, recommended: false, added: Date.now() });
  return "ditambahkan: " + (official ? r.title : title) + (r ? "" : " (metadata tidak ketemu)");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = "data.json", data = JSON.parse(fs.readFileSync(file, "utf8"));
  data.films ||= []; data.genres ||= [];
  const links = [...new Set((process.env.LINK || "").match(/https?:\/\/\S+/g) || [])];
  if (!links.length) { console.log("Tidak ada link"); process.exit(1); }
  const alt = /^(1|true|ya)$/i.test(process.env.ALT || "");
  let changed = 0;
  for (const l of links) {
    const msg = await addLink(data, l.replace(/[)\],.;]+$/, ""), { alt }).catch((e) => "gagal: " + e.message);
    console.log(l, "->", msg); if (msg.startsWith("ditambahkan") || msg.startsWith("sumber 2")) changed++;
    if (changed && changed % 10 === 0) fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n"); // simpan berkala bila job terhenti
  }
  if (changed) fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
