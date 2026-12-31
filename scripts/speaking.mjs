import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import sharp from "sharp";

const read = (name) => JSON.parse(readFileSync(".work/" + name + ".json", "utf8"));
const clean = (text) => text.replaceAll("*", "").trim();
const passages = read("readaloud").items;
const situations = read("situations");
const short = read("short");
const describe = read("descriptions");
const qs = [
  ...read("repeat").items.map(({ n, answer }) => ({
    id: "repeat-" + n, kind: "repeat", title: "Repeat sentence " + n,
    audio: answer, answers: [answer], source: "Repeat Sentence · " + n,
  })),
  ...passages.map(({ n, title, text }) => ({
    id: "aloud-" + n, kind: "aloud", title: title || "Read aloud " + n,
    passage: text, answers: [text], source: "Read Aloud · " + n,
  })),
  ...[...short.items, ...short.extra].map(({ n, text, answer, label }) => ({
    id: "short-" + (label || n), kind: "short", title: "Short question " + (label || n),
    audio: text, answers: [answer], source: "Answer Short Question · " + (label || n),
  })),
  ...situations.map(({ n, title, prompt, parts, tone, audience }) => ({
    id: "situation-" + n, kind: "situation", title, prompt, audio: prompt,
    answers: [clean(parts.join(" "))], explanation: "Aim for a " + tone.toLowerCase() + " tone when speaking to " + audience + ".",
    source: "Respond to a Situation · " + n,
  })),
  ...describe.map(({ n, title, parts, tip }) => ({
    id: "describe-" + n, kind: "describe", title, image: "/figures/di" + String(n).padStart(2, "0") + ".webp",
    answers: [clean(parts.join(" "))], explanation: clean(tip), source: "Describe Image · " + n,
  })),
];
writeFileSync("src/data/speaking.json", JSON.stringify(qs, null, 2) + "\n");
mkdirSync("public/figures", {recursive: true});
for (const name of readdirSync(".work/figures").filter(f => /^di\d\d\.(jpg|png)$/i.test(f))) {
  await sharp(".work/figures/" + name).resize({width: 1300, withoutEnlargement: true})
    .webp({ quality: 88 }).toFile("public/figures/" + name.slice(0, 4) + ".webp");
}
console.log(qs.length + " speaking questions");
