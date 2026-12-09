// セトリの文 → 曲のリスト、Spotifyの検索結果 → どの曲を入れるか、を決める部分。
// 画面（app.js）とテスト（test_setlist.js）の両方から使う。Spotifyにはつながない。
(function (root) {
  "use strict";

  // ---------------------------------------------------------------- 文字をそろえる

  function normalize(s) {
    return (s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[’'`´]/g, "")
      .replace(/[\s　・･.,，、。!！?？~〜～\-‐―—–_:：;；/／\\()（）\[\]［］{}｛｝「」『』【】<>＜＞"“”#＃*＊&＆+＋=＝|｜@＠♪☆★◇◆○●]/g, "");
  }

  // 曲名から、比べるときに要らない部分（リマスター・feat.・映画の主題歌の注など）を外す
  function cleanTitle(s) {
    return (s || "")
      .replace(/\s+-\s+.*(remaster|リマスター|version|ver\.|from|edit|mix|live|ライブ|acoustic|instrumental).*$/i, "")
      .replace(/\s*[(（\[［].*?(feat|ft\.|with|remaster|リマスター|from|主題歌|挿入歌|edit|version|ver\.).*?[)）\]］]/gi, "")
      .trim();
  }

  // 終わりの（…）を外した曲名（「Talk Tonight（Noel）」→「Talk Tonight」）。外すと空になるなら元のまま
  function coreTitle(s) {
    const t = cleanTitle(s).replace(/\s*[(（\[［【][^()（）\[\]［］【】]*[)）\]］】]\s*$/, "").trim();
    return t || cleanTitle(s);
  }

  // 原曲ではない版（Spotify側の曲名・アルバム名で見る）
  const ALT_VERSION = /\b(live|acoustic|instrumental|inst|karaoke|off ?vocal|remix|demo|piano ver|orchestra|tv ?size|short ver|cover|unplugged)\b|ライブ|アコースティック|インスト|カラオケ|オフボーカル|リミックス|デモ|弾き語り|ピアノ|オーケストラ|ショート|カバー/i;

  // ---------------------------------------------------------------- セトリを読む

  // 曲ではない行（そのものだけの行）
  const NOT_SONG = /^(se|mc|bgm|opening|ending|encore|en|アンコール|ダブルアンコール|wアンコール|w\.?en|ww?en|本編|本篇|セトリ|セットリスト|set ?list|intro|outro|インスト|session|セッション|メンバー紹介|休憩|転換|~+|〜+|-+|ー+)$/i;

  // 行の頭の番号・印（「1.」「01」「M1」「EN1」「①」「・」など）
  const LEAD = /^\s*(?:(?:en|ｅｎ|アンコール|encore|w ?en|wアンコール|dアンコール|m|ｍ|#|＃|no\.?)\s*)?(?:[0-9０-９]{1,3}(?![0-9０-９])|[①-⑳])\s*[.．。、,，:：)）\]］\-－‐ー_]?\s*|^\s*[・･•\-－‐–—*＊♪☆★◇◆○●▶︎▷→]+\s*/i;

  // 行の終わりの注（「（新曲）」「※初披露」など）
  const NOTE_WORDS = /(新曲|初披露|初公開|披露|久々|ぶり|弾き語り|アコースティック|acoustic|short|ショート|ver\.?|バージョン|メドレー|medley|フル|full|一部|カバー|cover|with|feat|ゲスト|guest|サプライズ)/i;

  function stripNotes(s) {
    let t = s.replace(/\s*[※＊*].*$/, "");
    // 「曲名 w/ ゲスト」のように、後ろに一緒に出た人が付く（w/ ＝ with）
    t = t.replace(/\s+w\/.*$/i, "");
    // 終わりにある（…）［…］のうち、注らしいものだけ外す
    let prev;
    do {
      prev = t;
      t = t.replace(/\s*[(（\[［【]([^()（）\[\]［］【】]*)[)）\]］】]\s*$/, (m, inner) => (NOTE_WORDS.test(inner) ? "" : m));
    } while (t !== prev);
    return t.trim();
  }

  // 区切りの行の印（□■▼▽）。後ろに番号が来るものは曲の行
  const SECTION = /^[□■▼▽]\s*(?![0-9０-９])(.+)$/;

  const DATE = /(20[0-9]{2}|[0-9]{2})\s*[./年\-]\s*[0-9]{1,2}\s*[./月\-]\s*[0-9]{1,2}/;
  const URL = /https?:\/\/\S+/;

  // 戻り値：{ header: 見出しらしい行, songs: [{no, title, artist, encore}] }
  function parseSetlist(text, defaultArtist) {
    const lines = (text || "").replace(/\r/g, "").split("\n");
    const songs = [];
    let header = "";
    let encore = false;
    let sawSong = false;
    // 出た人ごとの区切りの行（「□ Example Band」）の名前。アーティスト欄より先に使う
    let section = "";
    // 朗読・トークなど、曲ではない区切りの中か（出た人の名前の行を曲と読まないため）
    let offSection = false;
    for (let raw of lines) {
      let line = raw.replace(URL, "").trim();
      if (!line) continue;
      // ハッシュタグだけの行・「#」で始まる番号なしの行
      if (/^[#＃]\S/.test(line) && !/^[#＃]\s*[0-9０-９]/.test(line)) continue;
      // 「アンコール」「EN」「-encore-」だけの行＝ここから先はアンコール
      if (/^(en|encore|アンコール|ダブルアンコール|wアンコール|wen|ww?encore)$/i.test(normalize(line))) {
        encore = true;
        offSection = false;
        continue;
      }
      if (/^(en|encore|アンコール|w\s?en)\s*[0-9０-９]/i.test(line)) encore = true;
      // 「EN 曲名」「アンコール：曲名」（番号なし）
      const enNoNum = line.match(/^(?:en|encore|アンコール|w\s?en)\s*[.．:：\-－)）]?\s+(?![0-9０-９])(.+)$/i) || line.match(/^(?:アンコール)\s*[:：]\s*(.+)$/);
      if (enNoNum) {
        encore = true;
        line = enNoNum[1].trim();
      }
      // 「SE：曲名」「BGM：…」「入場SE …」は演奏した曲ではないので飛ばす
      // 区切りの行（「□ 出た人」「■ セットリスト」）
      const sec = line.match(SECTION);
      if (sec) {
        const name = sec[1].trim();
        offSection = false;
        if (/^(en|encore|アンコール|ダブルアンコール)/i.test(normalize(name))) encore = true;
        else if (/セトリ|セットリスト|set ?list|本編|本篇|^第.{1,3}部$|^[0-9０-９一二三四]+部$|^(part|act|day|disc)\s*[0-9０-９ivx]+$/i.test(name)) { /* 見出し・「第一部」など。出た人は変えない */ }
        else if (/朗読|トーク|talk|session|セッション|ゲスト|guest|mc|休憩|転換/i.test(name)) { section = ""; offSection = true; }
        else section = name;
        continue;
      }
      if (offSection) continue;
      if (/^(入場\s*)?(se|bgm|opening\s*se|登場\s*se)\s*[:：\-－]/i.test(line)) continue;
      const hadLead = LEAD.test(line);
      let body = line.replace(LEAD, "").trim();
      // 「22. （EN）曲名」のように、番号の後ろに付いたアンコールの印
      const enMark = body.match(/^[(（\[［【<＜]\s*(en|encore|アンコール|w\s?en|ダブルアンコール)\s*[0-9０-９]*\s*[)）\]］】>＞]\s*(.*)$/i);
      if (enMark) { encore = true; body = enMark[2].trim(); }
      if (!body) continue;
      if (NOT_SONG.test(normalize(body)) || NOT_SONG.test(body)) {
        if (/^(en|encore|アンコール)/i.test(normalize(body))) encore = true;
        continue;
      }
      // 番号の無い最初の行で、日付・ツアー名・「セトリ」を含むものは見出し
      if (!sawSong && !hadLead && (DATE.test(body) || /セトリ|セットリスト|set ?list|tour|ツアー|live|ライブ|公演|@|＠/i.test(body) || /[「『].+[」』]/.test(body))) {
        header = header ? header + " " + body : body;
        continue;
      }
      body = stripNotes(body);
      if (!body) continue;
      // 「曲名 / アーティスト」（フェスのセトリ）
      // 区切りの行で出た人が分かれば、そちらを使う（2組が続けて出たライブで、欄に1組だけ書いても混ざらないように）
      const known = section || defaultArtist;
      let title = body, artist = known;
      const m = body.match(/^(.+?)\s+[\/／]\s+(.+)$/) || body.match(/^(.+?)\s*[\/／]\s*(.+)$/);
      if (m && !known) {
        title = m[1].trim();
        artist = m[2].trim();
      } else if (m && normalize(m[2]) === normalize(known)) {
        title = m[1].trim();
      } else if (m && known && /\s[\/／]\s/.test(body)) {
        // 区切りの行で出た人が分かっているときの「春の歌 / Spring Song」＝日本語と英語の題を並べた1つの曲名
        title = m[1].trim();
      }
      title = title.replace(/^[「『"“]|[」』"”]$/g, "").trim();
      if (!title) continue;
      sawSong = true;
      songs.push({ no: songs.length + 1, title, artist, encore });
    }
    return { header, songs };
  }

  // ---------------------------------------------------------------- 検索結果から選ぶ

  // 何文字直せば同じになるか（レーベンシュタイン距離）
  function editDistance(a, b) {
    a = [...a]; b = [...b];
    if (Math.abs(a.length - b.length) > 2) return 99;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }

  // 「/」で並べた題を1つずつに分けて、そろえた形にする（「/」が無ければ空）
  function slashParts(s) {
    const parts = (s || "").split(/\s*[\/／]\s*/);
    return parts.length < 2 ? [] : parts.map((x) => normalize(coreTitle(x))).filter((x) => x.length >= 2);
  }

  function artistNames(track, aliases) {
    const names = (track.artists || []).map((a) => a.name);
    const extra = (aliases && aliases[track.uri]) || [];
    return names.concat(extra);
  }

  // 1曲の判定。candidates＝Spotifyの検索結果（曲）。aliases＝{uri: [英語の表記のアーティスト名]}
  // 戻り値：{status: "ok"|"check"|"none", pick: 曲 or null, reason}
  function judge(song, candidates, aliases) {
    const wantTitle = normalize(cleanTitle(song.title));
    const wantCore = normalize(coreTitle(song.title));
    const wantArtist = normalize(song.artist);
    const scored = [];
    for (const t of candidates || []) {
      if (!t || !t.uri) continue;
      const got = normalize(cleanTitle(t.name));
      // 「地球儀 - Spinning Globe」のように「 - 」の後ろに英語の副題が付く曲も、前半が合えば同じ曲
      // 「さよーならまたいつか！- Sayonara」のようにハイフンの前に空白が無いものもある
      const head = normalize(cleanTitle(t.name.replace(/\s*[-–—]\s+.*$/, "")));
      // 「Lost / 失くした」「Spring Song / 春の歌」のように、2つの題を「/」で並べた曲名は、どちらかが合えばよい（順番が逆でも）
      const gotParts = [got, head].concat(slashParts(t.name));
      const wantParts = [wantTitle, wantCore].concat(slashParts(song.title)).filter((w) => w.length >= 2);
      const titleOk = gotParts.some((g) => wantParts.includes(g));
      // 少し違う：前の方が同じ、または1字違い（4字以上）・2字違い（10字以上）。「さよならまたいつか」の打ち間違いなど
      const typo = (g) => { const d = editDistance(g, wantCore); return (d <= 1 && wantCore.length >= 4) || (d <= 2 && wantCore.length >= 10); };
      const titleNear = !titleOk && wantTitle.length >= 2 &&
        (normalize(t.name).startsWith(wantTitle) || wantTitle.startsWith(normalize(cleanTitle(t.name))) || [got, head].some(typo));
      const names = artistNames(t, aliases).map(normalize);
      const artistOk = !wantArtist || names.some((n) => n === wantArtist || (n.length >= 3 && wantArtist.includes(n)) || (wantArtist.length >= 3 && n.includes(wantArtist)));
      // 曲名そのものに入っている語（「Live Forever」の Live）は別の版の印にしない
      const lower = (x) => (x || "").normalize("NFKC").toLowerCase();
      const strip = (x) => lower(x).split(lower(cleanTitle(song.title))).join(" ").split(lower(coreTitle(song.title))).join(" ");
      const alt = ALT_VERSION.test(strip(t.name)) || ALT_VERSION.test(strip((t.album && t.album.name) || ""));
      // 点数：曲名 > アーティスト > 原曲 > 検索の順番
      let score = 0;
      if (titleOk) score += 100;
      else if (titleNear) score += 40;
      if (artistOk) score += 50;
      if (!alt) score += 20;
      // 同点を分ける：寄せ集めのアルバム（compilation）より本人のアルバム・シングル、
      // 表記が一字一句同じアーティスト、ひとりで出している曲を先に
      if (!(t.album && t.album.album_type === "compilation")) score += 8;
      if (song.artist && (t.artists || []).some((a) => a.name === song.artist.trim())) score += 4;
      if ((t.artists || []).length === 1) score += 2;
      scored.push({ t, titleOk, titleNear, artistOk, alt, score });
    }
    if (!scored.length) return { status: "none", pick: null, reason: "Spotifyで見つからない", ranked: [] };
    scored.sort((a, b) => b.score - a.score); // sortは安定なので、同点なら検索の順
    const best = scored[0];
    const ranked = scored.map((x) => x.t);
    const out = (status, pick, reason) => ({ status, pick, reason, ranked });
    if (best.titleOk && best.artistOk && !best.alt) return out("ok", best.t, "");
    if (best.titleOk && best.artistOk && best.alt) return out("check", best.t, "原曲が見つからず、別の版（ライブ等）");
    if (best.titleOk && !best.artistOk) return out("check", best.t, "曲名は同じだがアーティストが違う");
    if (best.titleNear && best.artistOk) return out("check", best.t, "曲名が少し違う");
    return out("none", null, "曲名が合う曲が無い");
  }

  // 1曲ずつ探す係を作る。search(q, lang) は Spotify の検索結果（曲の配列）を返す関数。
  // 日本語の表示だとアーティスト名がカタカナ（Oasis→オアシス）になるので、合わないときは英語の表示でも探す。
  // 一度「このアーティストID＝入力したアーティスト」と分かったら覚えて、次の曲からは英語で探し直さない。
  // 入力が略した名前（正式な名前を縮めた呼び方）だと、どちらの表示でも名前が合わない。
  // そのときは曲名だけでも探し、曲名がぴったり合う曲のアーティストを数える。
  // 別々の2曲で同じアーティストが出たら、それを入力した名前の正体として覚え、以後はその正式な名前で探す。
  function makeFinder(search, wait) {
    const known = {}; // 入力したアーティスト名（そろえた形）→ Set(アーティストID)
    const realName = {}; // 入力したアーティスト名（そろえた形）→ Spotifyの正式な名前（略した名前のときだけ）
    const votes = {}; // 入力したアーティスト名（そろえた形）→ {アーティストID: {name, songs: Set(曲名)}}
    const sleep = wait || (() => Promise.resolve());
    function aliasesFor(song, tracks) {
      const ids = known[normalize(song.artist)];
      const out = {};
      if (!ids) return out;
      for (const t of tracks) if ((t.artists || []).some((a) => ids.has(a.id))) out[t.uri] = [song.artist];
      return out;
    }
    function learn(song, pick) {
      if (!pick || !song.artist) return;
      const k = normalize(song.artist);
      known[k] = known[k] || new Set();
      (pick.artists || []).forEach((a) => a.id && known[k].add(a.id));
    }
    // 曲名がぴったり合う曲のアーティストに1票。別々の2曲で票が入ったアーティストを正体として覚える
    function vote(song, tracks) {
      const k = normalize(song.artist);
      const want = normalize(coreTitle(song.title));
      votes[k] = votes[k] || {};
      const seenIds = new Set();
      for (const t of tracks) {
        const got = normalize(cleanTitle(t.name)), head = normalize(cleanTitle(t.name.replace(/\s*[-–—]\s+.*$/, "")));
        if (got !== want && head !== want) continue;
        for (const a of t.artists || []) {
          if (!a.id || seenIds.has(a.id)) continue;
          seenIds.add(a.id);
          const v = (votes[k][a.id] = votes[k][a.id] || { name: a.name, songs: new Set() });
          v.songs.add(want);
        }
      }
      const [best, second] = Object.entries(votes[k]).sort((x, y) => y[1].songs.size - x[1].songs.size);
      // 2曲以上で、2番目より多いときだけ（同じ数なら決めずに次の曲を待つ）
      if (best && best[1].songs.size >= 2 && (!second || second[1].songs.size < best[1].songs.size) && !realName[k]) {
        known[k] = known[k] || new Set();
        known[k].add(best[0]);
        realName[k] = best[1].name;
      }
    }
    async function collect(qs, seen, lang, aliases) {
      let r;
      for (const q of qs) {
        for (const t of await search(q, lang)) {
          if (!t || !t.uri) continue;
          if (lang === "en" && aliases) aliases[t.uri] = (aliases[t.uri] || []).concat(t.artists.map((a) => a.name));
          if (!seen.has(t.uri)) seen.set(t.uri, t);
        }
        await sleep(120);
        r = judge(song0, [...seen.values()], Object.assign(aliasesFor(song0, [...seen.values()]), aliases || {}));
        if (r.status === "ok") return r;
      }
      return r;
    }
    let song0;
    async function findSong(song) {
      song0 = song;
      const seen = new Map();
      const k = normalize(song.artist);
      // 略した名前の正体が分かっていれば、正式な名前で探す
      if (realName[k]) {
        const r = await collect(queries({ title: song.title, artist: realName[k] }), seen);
        if (r.status === "ok") return r;
      }
      let r = await collect(queries(song), seen);
      if (r.status === "ok" || !song.artist) return r;
      const aliases = {};
      r = await collect(queries(song), seen, "en", aliases);
      // 英語の名前で合ったら、そのアーティストIDを覚える（日本語の表示の名前は Spotify の候補にそのまま出す）
      if (r.status === "ok") { learn(song, r.pick); return r; }
      if (realName[k]) return r;
      // 名前がどちらの表示でも合わない：曲名だけで探して、アーティストを数える
      r = await collect(queries({ title: song.title, artist: "" }), seen);
      vote(song, [...seen.values()]);
      return judge(song, [...seen.values()], Object.assign(aliasesFor(song, [...seen.values()]), aliases));
    }
    // 略した名前の正体：{入力した名前: 正式な名前}
    findSong.learned = () => {
      const out = {};
      for (const [k, v] of Object.entries(realName)) out[k] = v;
      return out;
    };
    return findSong;
  }

  // 検索の言葉。曲名とアーティストの両方があれば絞って探す
  function queries(song) {
    const t = coreTitle(song.title).replace(/"/g, "");
    const a = (song.artist || "").replace(/"/g, "");
    const out = [];
    if (a) out.push(`track:${t} artist:${a}`);
    out.push(a ? `${t} ${a}` : t);
    return out;
  }

  // 今日の日付（YYYY-MM-DD）
  function today(d) {
    d = d || new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function defaultPlaylistName(header, artist, d) {
    if (header) return header.slice(0, 90);
    return `${artist ? artist + " " : ""}セトリ ${today(d)}`;
  }

  const api = { normalize, cleanTitle, coreTitle, parseSetlist, judge, queries, makeFinder, defaultPlaylistName, stripNotes };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Setlist = api;
})(this);
