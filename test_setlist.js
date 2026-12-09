// Spotifyにつながずに、セトリの読み取りと曲の選び方を確かめる。
//   node test_setlist.js
// 曲名・アーティスト名は架空（The Examples など）か、書き方の確認に要る一般的な語だけ。
"use strict";
const S = require("./setlist.js");
let fail = 0, n = 0;
function eq(name, got, want) {
  n++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { fail++; console.log(`NG ${name}\n   got:  ${g}\n   want: ${w}`); }
  else console.log(`OK ${name}`);
}
const titles = (r) => r.songs.map((s) => s.title);

// ---- 読み取り
eq("番号の書き方いろいろ", titles(S.parseSetlist(
`1.朝の歌
2． 夜の歌
03 星の歌
M4 風の歌
⑤ 雨の歌
・雪の歌
- 花の歌`, "X")), ["朝の歌", "夜の歌", "星の歌", "風の歌", "雨の歌", "雪の歌", "花の歌"]);

eq("ニュースサイトの書き方（出た人ごとの区切り・朗読・日英の題）", S.parseSetlist(
`■ セットリスト
□ Example Band
01. First Song
02. 春の歌 / Spring Song
□ 朗読セッション
・山田花子
・佐藤太郎
□ The Examples
01. 夏の歌
02. Second Song
＜アンコール＞
03. Last Song`, "").songs.map((s) => [s.title, s.artist, s.encore]), [
  ["First Song", "Example Band", false], ["春の歌", "Example Band", false],
  ["夏の歌", "The Examples", false], ["Second Song", "The Examples", false], ["Last Song", "The Examples", true]]);

eq("ブログの書き方（日付の行・第一部・番号の後ろの（EN））", (() => { const r = S.parseSetlist(
`2026年10月24日 Example Hall(東京都)
▼第一部
1. 朝の歌
▼第二部
2. 夜の歌
3. （EN）星の歌
4. (EN) 風の歌`, "The Examples"); return [r.header, r.songs.map((s) => [s.title, s.artist, s.encore])]; })(),
  ["2026年10月24日 Example Hall(東京都)", [["朝の歌", "The Examples", false], ["夜の歌", "The Examples", false], ["星の歌", "The Examples", true], ["風の歌", "The Examples", true]]]);

eq("区切りの行があれば、アーティスト欄より区切りの行の人を使う", S.parseSetlist(
`□ Example Band
01. First Song
02. 春の歌 / Spring Song`, "Someone").songs.map((s) => [s.title, s.artist]), [["First Song", "Example Band"], ["春の歌", "Example Band"]]);

{
  const tr = (name, artist) => ({ uri: "spotify:track:" + name, name, artists: [{ name: artist, id: artist }], album: { name: name, album_type: "single" } });
  eq("「/」で2つの題を並べた曲名（順番が逆でも）", ["Lost", "春の歌", "春の歌 / Spring Song"].map((title) =>
    S.judge({ title, artist: "Example Band" }, [tr(title === "Lost" ? "Lost / 失くした" : "Spring Song / 春の歌", "Example")]).status), ["ok", "ok", "ok"]);
}

eq("見出し・SE・MC・ハッシュタグ・URLを飛ばす", (() => {
  const r = S.parseSetlist(
`The Examples「Example Tour 2026」2026.12.5 Zepp
SE
1. 朝の歌
MC
2. 夜の歌
#TheExamples #セトリ
https://example.com/photo`, "The Examples");
  return [r.header, titles(r)];
})(), ["The Examples「Example Tour 2026」2026.12.5 Zepp", ["朝の歌", "夜の歌"]]);

eq("アンコールの印", (() => {
  const r = S.parseSetlist(
`1. 朝の歌
2. 夜の歌
アンコール
EN1. 星の歌
EN2 風の歌`, "X");
  return r.songs.map((s) => [s.title, s.encore]);
})(), [["朝の歌", false], ["夜の歌", false], ["星の歌", true], ["風の歌", true]]);

eq("-encore- の行", S.parseSetlist("1. A曲\n-encore-\n2. B曲", "X").songs.map((s) => s.encore), [false, true]);

eq("終わりの注を外す（曲名の中のかっこは残す）", titles(S.parseSetlist(
`1. 朝の歌（新曲）
2. 夜の歌 ※初披露
3. 星の歌 (Acoustic ver.)
4. Song (Part 2)
5. 風の歌【弾き語り】`, "X")), ["朝の歌", "夜の歌", "星の歌", "Song (Part 2)", "風の歌"]);

eq("フェスの「曲名 / アーティスト」", S.parseSetlist(
`1. 朝の歌 / The Examples
2. 夜の歌／Sample Band`, "").songs.map((s) => [s.title, s.artist]),
  [["朝の歌", "The Examples"], ["夜の歌", "Sample Band"]]);

eq("かぎかっこで囲んだ曲名", titles(S.parseSetlist("1.「朝の歌」\n2. 『夜の歌』", "X")), ["朝の歌", "夜の歌"]);

eq("同じ曲が2回あれば2回とも残す", titles(S.parseSetlist("1. 朝の歌\n2. 夜の歌\nEN 朝の歌", "X")), ["朝の歌", "夜の歌", "朝の歌"]);

eq("全角の数字・空行", titles(S.parseSetlist("\n１．朝の歌\n\n２　夜の歌\n", "X")), ["朝の歌", "夜の歌"]);

eq("番号が無いセトリ", titles(S.parseSetlist("朝の歌\n夜の歌\n星の歌", "X")), ["朝の歌", "夜の歌", "星の歌"]);

eq("数字で始まる曲名を番号と取り違えない（番号つきの行）", titles(S.parseSetlist("1. 1/2\n2. 22", "X")), ["1/2", "22"]);

eq("SE：〜 の行は飛ばす", titles(S.parseSetlist("SE: Intro Song\n1. 朝の歌\n入場SE：Other", "X")), ["朝の歌"]);

// ---- 選び方
const T = (name, artists, album, uri) => ({ name, uri: uri || "spotify:track:" + name + artists.join(), artists: artists.map((a) => ({ name: a })), album: { name: album || name } });
const song = (title, artist) => ({ title, artist });

eq("原曲とライブ版があれば原曲", S.judge(song("朝の歌", "The Examples"), [
  T("朝の歌 - Live", ["The Examples"], "Live at Hall"),
  T("朝の歌", ["The Examples"], "Album"),
]).pick.name, "朝の歌");

eq("ライブ版しか無ければ「確認」", S.judge(song("朝の歌", "The Examples"), [
  T("朝の歌 - Live", ["The Examples"], "Live at Hall"),
]).status, "check");

eq("アーティストが違えば「確認」", S.judge(song("朝の歌", "The Examples"), [
  T("朝の歌", ["Other Band"]),
]).status, "check");

eq("英語の表記（別名）でアーティストが合えば「OK」", S.judge(song("Example Song", "The Examples"), [
  T("Example Song", ["ジ・イグザンプルズ"], "A", "spotify:track:1"),
], { "spotify:track:1": ["The Examples"] }).status, "ok");

eq("全角半角・大文字小文字の違いは同じ", S.judge(song("ＳＵＮＦＬＯＷＥＲ", "the examples"), [
  T("sunflower", ["The Examples"]),
]).status, "ok");

eq("feat. やリマスターは外して比べる", S.judge(song("朝の歌", "The Examples"), [
  T("朝の歌 (feat. Guest) - 2011 Remaster", ["The Examples", "Guest"]),
]).status, "ok");

eq("曲名に Live が入っていても原曲", S.judge(song("Live Forever", "The Examples"), [
  T("Live Forever", ["The Examples"], "First Album"),
]).status, "ok");

eq("Alive・Deliver は Live の版と見なさない", S.judge(song("Alive", "The Examples"), [
  T("Alive", ["The Examples"], "Deliverance"),
]).status, "ok");

eq("カラオケ版より原曲", S.judge(song("夜の歌", "The Examples"), [
  T("夜の歌 (Karaoke)", ["The Examples"]),
  T("夜の歌", ["The Examples"]),
]).pick.name, "夜の歌");

eq("曲名が合わなければ「無い」", S.judge(song("朝の歌", "The Examples"), [
  T("全然違う歌", ["The Examples"]),
]).status, "none");

eq("検索結果が空なら「無い」", S.judge(song("朝の歌", "The Examples"), []).status, "none");

eq("アーティストを書かなければ曲名だけで選ぶ", S.judge(song("朝の歌", ""), [
  T("朝の歌", ["Someone"]),
]).status, "ok");

eq("終わりの（歌った人）を外しても合えば「OK」", S.judge(song("Talk Tonight（Noel）", "The Examples"), [
  T("Talk Tonight", ["The Examples"]),
]).status, "ok");

eq("「曲名 - 英語の副題」も同じ曲（別の人の同名曲より先）", S.judge(song("地球儀", "The Examples"), [
  T("地球儀", ["Other Band"]),
  T("地球儀 - Spinning Globe", ["The Examples"]),
]).pick.name, "地球儀 - Spinning Globe");

eq("副題つきの原曲がインスト版より先", S.judge(song("ピースサイン", "The Examples"), [
  T("ピースサイン - Peace Sign（Instrumental）", ["The Examples"]),
  T("ピースサイン - Peace Sign", ["The Examples"]),
]).pick.name, "ピースサイン - Peace Sign");

eq("寄せ集めのアルバムの同名曲より本人のシングル", S.judge(song("朝の歌", "The Examples"), [
  Object.assign(T("朝の歌", ["The Examples", "Marching Band"], "Hit Parade 2025"), { album: { name: "Hit Parade 2025", album_type: "compilation" } }),
  Object.assign(T("朝の歌", ["The Examples"], "朝の歌"), { album: { name: "朝の歌", album_type: "single" } }),
]).pick.artists.length, 1);

eq("「曲名！- Sayonara」（ハイフンの前に空白なし）も同じ曲。吹奏楽版より先", S.judge(song("さよーならまたいつか！", "The Examples"), [
  T("さよーならまたいつか!", ["The Examples", "Brass Band"], "Brass"),
  T("さよーならまたいつか！- Sayonara", ["The Examples"], "Single"),
]).pick.name, "さよーならまたいつか！- Sayonara");

eq("1字の打ち間違い（ーが抜けた）は「確認」で、正しい曲を候補に出す", (() => {
  const r = S.judge(song("さよならまたいつか", "The Examples"), [
    T("さよならばっか", ["Other Band"]),
    T("さよーならまたいつか！- Sayonara", ["The Examples"]),
  ]);
  return [r.status, r.pick.name];
})(), ["check", "さよーならまたいつか！- Sayonara"]);

eq("短い曲名（3字）は1字違いでも別の曲", S.judge(song("夜の歌", "The Examples"), [
  T("朝の歌", ["The Examples"]),
]).status, "none");

eq("検索の言葉", S.queries(song("朝の歌（新曲）", "The Examples")), ["track:朝の歌 artist:The Examples", "朝の歌 The Examples"]);

eq("プレイリスト名：見出しがあれば見出し", S.defaultPlaylistName("Tour 2026 Zepp", "X"), "Tour 2026 Zepp");
eq("プレイリスト名：無ければアーティスト＋日付", S.defaultPlaylistName("", "The Examples", new Date(2026, 11, 7)), "The Examples セトリ 2026-12-07");

// ---- 探す係（Spotifyの代わりに決まった結果を返す）
(async () => {
  const kata = (name) => ({ name, uri: "spotify:track:" + name, artists: [{ name: "イグザンプルズ", id: "A1" }], album: { name: "X" } });
  const eng = (name) => ({ name, uri: "spotify:track:" + name, artists: [{ name: "The Examples", id: "A1" }], album: { name: "X" } });
  const calls = [];
  const fake = async (q, lang) => {
    calls.push(lang || "ja");
    const name = q.replace(/^track:/, "").replace(/ artist:.*$/, "").replace(/ The Examples$/, "");
    return lang === "en" ? [eng(name)] : [kata(name)];
  };
  const find = S.makeFinder(fake);
  const r1 = await find(song("朝の歌", "The Examples"));
  const n1 = calls.length;
  const r2 = await find(song("夜の歌", "The Examples"));
  eq("カタカナ表示でも英語で探して「OK」", r1.status, "ok");
  eq("2曲目からは英語で探し直さない（日本語1回だけ）", [r2.status, calls.length - n1], ["ok", 1]);
  // 略した名前：入力は略した呼び方（ABC）、Spotifyでは正式な名前（A Band Called）。どちらの表示でも名前が合わない。曲名だけで探して、別々の2曲で出たアーティストを正体として覚える
  {
    const FULL = { id: "full", name: "A Band Called" };
    const tr = (name, a) => ({ name, uri: "spotify:track:" + name + a.id, artists: [a], album: { name, album_type: "album" } });
    const other = (name, i) => tr(name, { id: "o" + name + i, name: "別の人" + i }); // 同じ曲名の別の人（曲ごとに違う人）
    const calls = [];
    const fake = async (q) => {
      calls.push(q);
      if (/ABC/.test(q)) return [];
      const name = q.replace(/^track:/, "").replace(/ artist:.*$/, "").replace(/ A Band Called$/, "");
      if (/A Band Called/.test(q)) return [tr(name, FULL)];
      // 曲名だけ：よくある曲名（曲B）は別の人の曲ばかりで、本物が10件に入らない
      if (name === "曲B") return Array.from({ length: 10 }, (_, i) => other(name, i));
      return [other(name, 1), tr(name, FULL)];
    };
    const find = S.makeFinder(fake);
    const r1 = await find(song("曲A", "ABC"));
    const r2 = await find(song("曲B", "ABC"));
    const r3 = await find(song("曲C", "ABC"));
    const n3 = calls.length;
    const r4 = await find(song("曲D", "ABC"));
    const n4 = calls.length;
    const r2b = await find(song("曲B", "ABC"));
    eq("略した名前：1曲目は「確認」（まだ正体が分からない）", r1.status, "check");
    eq("略した名前：よくある曲名は曲名だけでは見つからない", r2.status, "check");
    eq("略した名前：2曲目で正体が分かって「OK」", [r3.status, r3.pick && r3.pick.artists[0].id], ["ok", "full"]);
    eq("略した名前：覚えたあとは正式な名前で1回で見つかる", [r4.status, n4 - n3], ["ok", 1]);
    eq("略した名前：探し直すと、よくある曲名も見つかる", [r2b.status, r2b.pick && r2b.pick.artists[0].id], ["ok", "full"]);
    eq("略した名前：覚えた正体", find.learned(), { "abc": "A Band Called" });
  }
  eq("「w/ ゲスト」を外す", titles(S.parseSetlist("encore\n13.曲名 w/ ゲスト", "")), ["曲名"]);
  console.log(`\n${n - fail}/${n} OK`);
  process.exit(fail ? 1 : 0);
})();
