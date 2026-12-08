// 画面の動き：Spotifyにログイン → 1曲ずつ探す → 選んだ曲でプレイリストを作る。
// 読み取りと曲の選び方は setlist.js（Spotifyにつながない部分）。
(function () {
  "use strict";
  const S = window.Setlist;
  if (!window.DEMO) window.DEMO = { samples: [], searches: {} }; // demo.js が読めなくても本物の方は動くように
  const API = "https://api.spotify.com/v1";
  const AUTH = "https://accounts.spotify.com/authorize";
  const TOKEN = "https://accounts.spotify.com/api/token";
  const SCOPES = "playlist-modify-private playlist-modify-public";
  // PC（127.0.0.1）は /callback、GitHub Pages はページそのものに戻ってくる（Spotifyのダッシュボードに両方登録する）
  const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  const BASE = LOCAL ? "/" : location.pathname.replace(/[^/]*$/, "");
  const REDIRECT = LOCAL ? location.origin + "/callback" : location.origin + BASE;
  const $ = (id) => document.getElementById(id);
  // デモ版の最後に出すプレイリスト：作者のアカウントで、見本と同じセトリからこのページで作った公開プレイリストのURL（空なら一覧だけ出す）
  const DEMO_PLAYLIST = "";

  let clientId = "";
  let demo = false; // デモ版：ログインせず、見本のセトリを録っておいた検索結果で探す（demo.js）
  let rows = []; // {song, result, choice(uri|""), on}
  let parsedFrom = ""; // rows を読み取ったときのアーティスト＋セトリ（書きかえたら読み直す）
  let searching = false; // 探している間は、途中までの曲でプレイリストを作れないようにする
  const inputNow = () => $("artist").value.trim() + "\n" + $("setlist").value;

  // ---------------------------------------------------------------- 入力を覚えておく（ログインで画面を離れるので）

  const FIELDS = ["artist", "setlist", "name"];
  function saveInputs() {
    const d = {};
    FIELDS.forEach((f) => (d[f] = $(f).value));
    d.pub = $("pub").checked;
    sessionStorage.setItem("setlist_inputs", JSON.stringify(d));
  }
  function loadInputs() {
    try {
      const d = JSON.parse(sessionStorage.getItem("setlist_inputs") || "{}");
      FIELDS.forEach((f) => d[f] != null && ($(f).value = d[f]));
      $("pub").checked = !!d.pub;
    } catch (e) { /* 何もしない */ }
  }

  // ---------------------------------------------------------------- ログイン（PKCE。パスワードはSpotifyの画面で本人が入れる）

  function b64url(bytes) {
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  async function login() {
    if (!clientId) { msg("Client IDが無い。下の「設定」で入れてください。", true); return; }
    saveInputs();
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
    sessionStorage.setItem("pkce_verifier", verifier);
    sessionStorage.setItem("pkce_state", state);
    const q = new URLSearchParams({
      client_id: clientId, response_type: "code", redirect_uri: REDIRECT, scope: SCOPES,
      code_challenge_method: "S256", code_challenge: challenge, state,
    });
    location.href = AUTH + "?" + q;
  }

  async function tokenRequest(body) {
    const r = await fetch(TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
    const j = await r.json();
    if (!r.ok) throw new Error("トークン：" + (j.error_description || j.error || r.status));
    const old = getToken() || {};
    const t = { access_token: j.access_token, refresh_token: j.refresh_token || old.refresh_token, expires_at: Date.now() + (j.expires_in - 60) * 1000 };
    localStorage.setItem("spotify_token", JSON.stringify(t));
    return t;
  }
  function getToken() {
    try { return JSON.parse(localStorage.getItem("spotify_token") || "null"); } catch (e) { return null; }
  }
  async function handleCallback() {
    const p = new URLSearchParams(location.search);
    if (!p.has("code") && !p.has("error")) return;
    history.replaceState(null, "", BASE);
    if (p.get("error")) { msg("ログインしなかった（" + p.get("error") + "）", true); return; }
    if (p.get("state") !== sessionStorage.getItem("pkce_state")) { msg("ログインの確認が合わない。もう一度ログインしてください。", true); return; }
    await tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: REDIRECT, client_id: clientId, code_verifier: sessionStorage.getItem("pkce_verifier") });
    sessionStorage.removeItem("pkce_verifier");
    return true;
  }
  async function accessToken() {
    let t = getToken();
    if (!t) return null;
    if (Date.now() > t.expires_at) {
      if (!t.refresh_token) return null;
      t = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: clientId });
    }
    return t.access_token;
  }
  function logout() {
    localStorage.removeItem("spotify_token");
    showLogin();
  }

  // ---------------------------------------------------------------- Spotifyに聞く（混んでいたら待つ）

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function api(path, opt) {
    opt = opt || {};
    for (let i = 0; i < 5; i++) {
      const tok = await accessToken();
      if (!tok) throw new Error("ログインが切れた。もう一度ログインしてください。");
      const headers = Object.assign({ Authorization: "Bearer " + tok }, opt.headers || {});
      if (opt.body) headers["Content-Type"] = "application/json";
      const r = await fetch(path.startsWith("http") ? path : API + path, { method: opt.method || "GET", headers, body: opt.body ? JSON.stringify(opt.body) : undefined });
      if (r.status === 429) {
        const wait = Number(r.headers.get("Retry-After") || 2);
        msg(`Spotifyが混んでいるので${wait}秒待つ…`);
        await sleep(wait * 1000 + 300);
        continue;
      }
      if (r.status === 401 && i === 0) { const t = getToken(); if (t) { t.expires_at = 0; localStorage.setItem("spotify_token", JSON.stringify(t)); } continue; }
      if (!r.ok) {
        let e = ""; try { e = (await r.json()).error.message; } catch (x) { /* */ }
        throw new Error(`Spotify ${r.status}：${e}`);
      }
      return r.status === 204 ? null : r.json();
    }
    throw new Error("Spotifyが混んでいて進めない。少し待ってからもう一度。");
  }

  async function search(q, lang) {
    const p = new URLSearchParams({ q, type: "track", limit: "10", market: "JP" });
    const j = await api("/search?" + p, lang ? { headers: { "Accept-Language": lang } } : null);
    return (j.tracks && j.tracks.items) || [];
  }

  // デモ版の検索：見本のセトリを本物のSpotifyで探したときの結果を、そのまま返す
  async function demoSearch(q, lang) {
    await sleep(60);
    return (window.DEMO.searches[(lang || "ja") + "|" + q] || []);
  }
  const searchFn = () => (demo ? demoSearch : search);

  // 1曲ずつ探す係（setlist.js）。アーティストの英語名を覚えるので、1回のセトリの間は同じ係を使う
  let findSong = S.makeFinder(searchFn(), sleep);

  // ---------------------------------------------------------------- 画面

  function msg(text, bad) {
    const m = $("msg");
    m.textContent = text || "";
    m.className = bad ? "msg bad" : "msg";
  }
  function showLogin() {
    const t = getToken();
    $("loginState").textContent = t ? "Spotifyにログイン済み" : "Spotifyにまだログインしていない";
    $("loginBtn").hidden = !!t;
    $("logoutBtn").hidden = !t;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const label = (t) => `${t.name} — ${t.artists.map((a) => a.name).join(", ")}（${t.album ? t.album.name : ""}）`;
  const BADGE = { ok: ["ok", "OK"], check: ["check", "確認"], none: ["none", "無い"], wait: ["wait", "…"] };

  function render() {
    const tb = $("rows");
    tb.innerHTML = "";
    rows.forEach((row, i) => {
      const tr = document.createElement("tr");
      const st = row.result ? row.result.status : "wait";
      const [cls, txt] = BADGE[st];
      let pick = "";
      if (row.result) {
        const opts = row.result.ranked.map((t) => `<option value="${esc(t.uri)}"${t.uri === row.choice ? " selected" : ""}>${esc(label(t))}</option>`).join("");
        pick = `<select data-i="${i}" class="pick"><option value="">（入れない）</option>${opts}</select>`;
        if (row.result.reason) pick += `<div class="reason">${esc(row.result.reason)}</div>`;
      }
      tr.innerHTML =
        `<td><input type="checkbox" data-i="${i}" class="on"${row.on ? " checked" : ""}></td>` +
        `<td class="no">${row.song.encore ? "EN" : ""}${i + 1}</td>` +
        `<td><input class="title" data-i="${i}" value="${esc(row.song.title)}"${demo ? " readonly" : ""}>${row.song.artist && row.song.artist !== $("artist").value.trim() ? `<div class="reason">${esc(row.song.artist)}</div>` : ""}</td>` +
        `<td><span class="badge ${cls}">${txt}</span></td>` +
        `<td>${pick}</td>` +
        `<td>${row.result && !demo ? `<button data-i="${i}" class="again small">探し直す</button>` : ""}</td>`;
      tb.appendChild(tr);
    });
    const n = rows.filter((r) => r.on && r.choice).length;
    const c = (s) => rows.filter((r) => r.result && r.result.status === s).length;
    $("summary").textContent = rows.length ? `${rows.length}曲：OK ${c("ok")}・確認 ${c("check")}・無い ${c("none")}　→ 入れるのは ${n}曲` : "";
    $("createBtn").disabled = !n || searching;
    $("result").hidden = !rows.length;
  }

  function demoNote(r) {
    if (demo && r.status === "none" && !r.ranked.length) r.reason = "デモ版では見本の曲だけ探せます";
    return r;
  }

  function setRow(row, r) {
    row.result = r;
    row.choice = r.pick ? r.pick.uri : "";
    row.on = !!r.pick;
  }

  function parse() {
    saveInputs();
    const { header, songs } = S.parseSetlist($("setlist").value, $("artist").value.trim());
    rows = songs.map((song) => ({ song, result: null, choice: "", on: true }));
    parsedFrom = inputNow();
    if (!$("name").value.trim()) $("name").value = S.defaultPlaylistName(header, $("artist").value.trim());
    $("link").hidden = true;
    render();
    msg(songs.length ? `${songs.length}曲を読み取った。合っていれば「Spotifyで探す」。` : "曲が読み取れなかった。", !songs.length);
    return songs.length;
  }

  async function findAll() {
    if ((!rows.length || parsedFrom !== inputNow()) && !parse()) return;
    if (!demo && !getToken()) {
      if (!clientId) { msg("ログインして使うにはClient IDが要る（下の「設定」）。ログインせずに試すなら「デモ版で試す」。", true); return; }
      sessionStorage.setItem("after_login", "find"); await login(); return;
    }
    $("findBtn").disabled = true;
    searching = true;
    findSong = S.makeFinder(searchFn(), sleep);
    try {
      for (let i = 0; i < rows.length; i++) {
        msg(`探している… ${i + 1}/${rows.length}：${rows[i].song.title}`);
        setRow(rows[i], demoNote(await findSong(rows[i].song)));
        render();
      }
      // 略した名前の正体が途中で分かったら、それより前の「確認」「無い」の曲を正式な名前で探し直す
      const learned = findSong.learned();
      if (Object.keys(learned).length) {
        for (let i = 0; i < rows.length; i++) {
          if (rows[i].result && rows[i].result.status === "ok") continue;
          msg(`正式な名前で探し直している… ${rows[i].song.title}`);
          setRow(rows[i], demoNote(await findSong(rows[i].song)));
          render();
        }
      }
      const names = Object.entries(learned).map(([k, v]) => `「${k}」を「${v}」として探した。`).join("");
      if (demo && !rows.some((r) => r.result && r.result.ranked.length)) {
        msg("デモ版は、見本のセトリしか探せない（Spotifyにはつないでいない）。自分のセトリは「デモ版をやめる」→ Spotifyにログインして探す。", true);
        return;
      }
      msg(`${names}探し終わった。「確認」「無い」の曲を見て、よければ「${demo ? "入る曲を見る" : "プレイリストを作る"}」。`);
    } catch (e) {
      msg(e.message, true);
    } finally {
      searching = false;
      $("findBtn").disabled = false;
      render();
    }
  }

  async function again(i) {
    const row = rows[i];
    row.song.title = document.querySelector(`.title[data-i="${i}"]`).value.trim();
    try {
      msg("探し直している…");
      setRow(row, demoNote(await findSong(row.song)));
      render();
      msg("");
    } catch (e) { msg(e.message, true); }
  }

  async function create() {
    const uris = rows.filter((r) => r.on && r.choice).map((r) => r.choice);
    if (!uris.length) return;
    const name = $("name").value.trim() || S.defaultPlaylistName("", $("artist").value.trim());
    if (demo) { showDemoList(name); return; }
    $("createBtn").disabled = true;
    try {
      msg("プレイリストを作っている…");
      const pl = await api("/me/playlists", { method: "POST", body: { name, public: $("pub").checked, description: "セトリから作成" } });
      for (let k = 0; k < uris.length; k += 100) {
        await api(`/playlists/${pl.id}/items`, { method: "POST", body: { uris: uris.slice(k, k + 100) } });
      }
      const url = (pl.external_urls && pl.external_urls.spotify) || `https://open.spotify.com/playlist/${pl.id}`;
      $("link").href = url;
      $("link").hidden = false;
      msg(`「${name}」を作った（${uris.length}曲）。`);
    } catch (e) {
      msg(e.message, true);
    } finally {
      $("createBtn").disabled = false;
    }
  }

  // ---------------------------------------------------------------- デモ版

  function showDemoList(name) {
    const picked = rows.filter((r) => r.on && r.choice).map((r) => r.result.ranked.find((t) => t.uri === r.choice));
    const ol = $("demoList");
    ol.innerHTML = picked.map((t) => `<li><a href="https://open.spotify.com/track/${esc(t.uri.split(":").pop())}" target="_blank" rel="noopener">${esc(t.name)}</a> — ${esc(t.artists.map((a) => a.name).join(", "))}</li>`).join("");
    $("demoOut").hidden = false;
    const pl = DEMO_PLAYLIST.match(/playlist\/([A-Za-z0-9]+)/);
    $("demoPlaylist").hidden = !pl;
    if (pl) {
      $("demoOutTitle").textContent = `「${name}」に入る${picked.length}曲。下は、このセトリから作者のアカウントで実際に作ったプレイリスト。`;
      $("demoEmbed").src = `https://open.spotify.com/embed/playlist/${pl[1]}`;
      $("demoPlaylistLink").href = `https://open.spotify.com/playlist/${pl[1]}`;
    } else {
      $("demoOutTitle").textContent = `「${name}」に入る${picked.length}曲（デモ版なので、プレイリストは作らずに一覧だけ出す）`;
    }
    $("demoOut").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function setDemo(on) {
    demo = on;
    document.body.classList.toggle("demo", on);
    $("demoBar").hidden = !on;
    $("demoBtn").hidden = on;
    $("loginBox").hidden = on;
    $("pubRow").hidden = on;
    $("createBtn").textContent = on ? "入る曲を見る" : "プレイリストを作る";
    $("demoOut").hidden = true;
    // デモ版は見本のセトリだけ。文字は書きかえられないようにする（録ってある結果の外は探せないため）
    ["artist", "setlist", "name"].forEach((f) => ($(f).readOnly = on));
    rows = [];
    render();
    msg(on ? "見本のセトリで「Spotifyで探す」を押す。" : "");
    if (on) useSample(0);
  }

  function useSample(k) {
    const smp = window.DEMO.samples[k];
    $("artist").value = smp.artist;
    $("setlist").value = smp.text;
    $("name").value = "";
    rows = [];
    $("demoOut").hidden = true;
    parse();
  }

  // ---------------------------------------------------------------- はじめ

  async function loadClientId() {
    // config.local.json はPCだけ（GitHub Pagesには置かない）
    if (LOCAL) try {
      const r = await fetch("config.local.json", { cache: "no-store" });
      if (r.ok) clientId = (await r.json()).client_id || "";
    } catch (e) { /* 無ければ設定欄から */ }
    if (!clientId) clientId = localStorage.getItem("spotify_client_id") || "";
    $("clientId").value = clientId ? "（設定済み）" : "";
  }

  async function init() {
    loadInputs();
    await loadClientId();
    $("parseBtn").onclick = parse;
    $("findBtn").onclick = findAll;
    $("createBtn").onclick = create;
    $("loginBtn").onclick = login;
    $("logoutBtn").onclick = logout;
    $("demoBtn").onclick = () => { $("setlist").value = ""; setDemo(true); };
    $("demoOff").onclick = () => setDemo(false);
    $("samples").hidden = window.DEMO.samples.length < 2;
    $("samples").innerHTML = window.DEMO.samples.map((x, k) => `<button class="small" data-k="${k}">${esc(x.label)}</button>`).join("");
    $("samples").onclick = (e) => { if (e.target.dataset.k != null) useSample(Number(e.target.dataset.k)); };
    $("saveId").onclick = () => {
      const v = $("clientId").value.trim();
      if (!v || v.startsWith("（")) return;
      localStorage.setItem("spotify_client_id", v);
      clientId = v;
      $("clientId").value = "（設定済み）";
      msg("Client IDを覚えた。");
    };
    $("rows").addEventListener("change", (e) => {
      const i = Number(e.target.dataset.i);
      if (e.target.classList.contains("on")) rows[i].on = e.target.checked;
      if (e.target.classList.contains("pick")) { rows[i].choice = e.target.value; rows[i].on = !!e.target.value; }
      render();
    });
    $("rows").addEventListener("click", (e) => {
      if (e.target.classList.contains("again")) again(Number(e.target.dataset.i));
    });
    if (new URLSearchParams(location.search).has("demo")) { $("setlist").value = ""; setDemo(true); }
    try {
      const back = await handleCallback();
      showLogin();
      if (back && sessionStorage.getItem("after_login") === "find") {
        sessionStorage.removeItem("after_login");
        parse();
        await findAll();
      }
    } catch (e) {
      showLogin();
      msg(e.message, true);
    }
  }
  init();
})();
