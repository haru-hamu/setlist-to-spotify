// デモ版の検索結果（demo.js）を作る。見本のセトリを本物のSpotifyで探し、その結果を録っておく。
//   node record_demo.js <アクセストークンの入ったJSON>
// JSONは {"access_token": "..."} の形（期限切れなら先に取り直しておく）。トークンはどこにも書き出さない。
"use strict";
const fs = require("fs");
const S = require("./setlist.js");

// デモ版の見本は1つだけ（読む人は書きかえられない。作者のアカウントで同じセトリから作ったプレイリストを最後に出す）
const SAMPLES = [
  {
    label: "洋楽のライブ",
    artist: "Oasis",
    text: `Oasis 来日公演 セトリ（見本）
SE: Fuckin' in the Bushes
1. Hello
2. Acquiesce
3. Morning Glory
MC
4. Some Might Say
5. Cigarettes & Alcohol
6. Supersonic
7. Talk Tonight（Noel）
8. Half the World Away
9. Live Forever
10. Rock 'n' Roll Star
アンコール
EN1. The Masterplan
EN2. Don't Look Back in Anger
EN3. Wonderwall
EN4. Champagne Supernova
#oasis #セトリ`,
  },
];
// デモで「曲名を直して探し直す」ときに使う正しい曲名（デモ版は見本1つ・書きかえ不可にしたので今は無い）
const FIXES = [];

const tok = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).access_token;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const searches = {};

// 画面に要るところだけ残す
const slim = (t) => ({
  name: t.name,
  uri: t.uri,
  artists: t.artists.map((a) => ({ name: a.name, id: a.id })),
  album: { name: t.album.name, album_type: t.album.album_type },
});

async function search(q, lang) {
  const key = (lang || "ja") + "|" + q;
  if (searches[key]) return searches[key];
  for (;;) {
    const p = new URLSearchParams({ q, type: "track", limit: "10", market: "JP" });
    const r = await fetch("https://api.spotify.com/v1/search?" + p, {
      headers: { Authorization: "Bearer " + tok, "Accept-Language": lang || "ja" },
    });
    if (r.status === 429) { await sleep(Number(r.headers.get("Retry-After") || 2) * 1000 + 300); continue; }
    if (!r.ok) throw new Error("search " + r.status);
    const items = (((await r.json()).tracks || {}).items || []).filter(Boolean).map(slim);
    searches[key] = items;
    return items;
  }
}

(async () => {
  for (const smp of SAMPLES) {
    const { songs } = S.parseSetlist(smp.text, smp.artist);
    const find = S.makeFinder(search, sleep);
    for (const s of songs) {
      const r = await find(s);
      console.log(r.status.padEnd(5), s.title, "=>", r.pick ? r.pick.name : "-");
    }
    // 直した曲名は、覚えたあとの係・覚える前の係の両方で探しておく
    for (const f of FIXES.filter((x) => x.artist === smp.artist)) {
      console.log("fix  ", f.title, "=>", (await find(f)).status, "/", (await S.makeFinder(search, sleep)(f)).status);
    }
  }
  const out = "// デモ版の見本と、それを本物のSpotifyで探した結果（record_demo.js で作る。手で直さない）\n" +
    "window.DEMO = " + JSON.stringify({ samples: SAMPLES, searches }) + ";\n";
  fs.writeFileSync(__dirname + "/demo.js", out);
  console.log("demo.js:", Object.keys(searches).length, "searches,", out.length, "bytes");
})().catch((e) => { console.error(e.message); process.exit(1); });
